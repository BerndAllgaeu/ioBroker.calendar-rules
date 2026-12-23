import * as utils from '@iobroker/adapter-core';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseCalendar } from './lib/ical.ts';
import { fetchIcs, sendsCredentialsInClear } from './lib/fetcher.ts';
import { isStale, newHealth, recordFailure, recordSuccess, statusOf, worst, type Health } from './lib/health.ts';
import { DAY, iso } from './lib/time.ts';
import type { CacheData, CalEvent } from './lib/types.ts';
import { sourceKey, usableCache } from './lib/cache.ts';
import { dropAdminTab, lookbackDays, migrateUrl, prepareRules, retentionDays, storedUrlReply } from './lib/config.ts';
import { handleCommand } from './lib/messages.ts';
import { configuredNameUpdate, isOutdatedName, names } from './lib/names.ts';
import { evaluateRule, type Rule, type RuleResult, type SourceEvent } from './lib/rules.ts';

/** Ein Kalender je Instanz; weitere Kalender = weitere Instanzen. */
interface CalendarConfig {
    name: string;
    enabled: boolean;
    url: string;
    user: string;
    password: string;
    token: string;
    intervalMin: number;
}

interface Settings {
    calendar: CalendarConfig;
    rules: Rule[];
    failureThreshold: number;
    retentionDays: number;
    horizonDays: number;
    timeoutSec: number;
}

interface Runtime {
    cfg: CalendarConfig;
    health: Health;
    cache: CacheData | null;
    events: CalEvent[];
    timer: ioBroker.Timeout | undefined;
    nextSync: number;
}

class CalendarRules extends utils.Adapter {
    private rt!: Runtime;
    private stopping = false;
    private settings!: Settings;
    private rules: Rule[] = [];
    private evalTimer: ioBroker.Timeout | undefined;
    private readonly skipped = new Set<string>();

    public constructor(options: Partial<utils.AdapterOptions> = {}) {
        super({ ...options, name: 'calendar-rules' });
        this.on('ready', () => void this.onReady().catch(e => this.logError('Start failed', e)));
        this.on('message', msg => void this.onMessage(msg).catch(e => this.logError('Message handling failed', e)));
        this.on('unload', cb => this.onUnload(cb));
    }

    private logError(what: string, e: unknown): void {
        this.log.error(`${what}: ${(e as Error).message}`);
    }

    private async mkParent(id: string, type: 'channel' | 'folder', name: ioBroker.StringOrTranslated): Promise<void> {
        await this.setObjectNotExistsAsync(id, { type, common: { name }, native: {} });
        await this.updateName(id, name);
    }

    /** Kanal, dessen Name aus der Konfiguration kommt; eine Umbenennung durch den Nutzer bleibt erhalten. */
    private async mkConfigured(id: string, name: ioBroker.StringOrTranslated): Promise<void> {
        const obj = await this.getObjectAsync(id);
        const upd = configuredNameUpdate(obj, name);
        if (!obj) {
            await this.setObjectNotExistsAsync(id, { type: 'channel', common: { name }, native: upd?.native ?? {} });
        } else if (upd) {
            await this.extendObjectAsync(id, upd);
        }
    }

    /** Ergänzt fehlende Sprachen bei Objekten, die eine ältere Version angelegt hat. */
    private async updateName(id: string, name: ioBroker.StringOrTranslated): Promise<void> {
        const obj = await this.getObjectAsync(id);
        if (isOutdatedName(obj?.common.name, name)) {
            await this.extendObjectAsync(id, { common: { name } });
        }
    }

    private async onReady(): Promise<void> {
        const n = this.config as unknown as Partial<Settings> &
            Partial<CalendarConfig> & { calendarName?: string; icsUrl?: string };
        const migrated = migrateUrl(n, value => this.encrypt(value));
        if (migrated) {
            this.log.info('Moving the calendar address to the encrypted setting; the instance restarts');
            await this.extendForeignObjectAsync(`system.adapter.${this.namespace}`, { native: migrated });
            return; // der Controller startet die Instanz wegen der geänderten Konfiguration neu
        }
        const withoutTab = dropAdminTab(await this.getForeignObjectAsync(`system.adapter.${this.namespace}`));
        if (withoutTab) {
            // Die Aenderung des Instanzobjekts loest einen Neustart durch den Controller aus; bis dahin laeuft der Start normal weiter
            this.log.info(
                'Removing the obsolete admin tab entry (the rule editor is part of the settings now); the instance restarts',
            );
            await this.setForeignObjectAsync(`system.adapter.${this.namespace}`, withoutTab);
        }
        this.settings = {
            calendar: {
                name: String(n.calendarName || ''),
                enabled: n.enabled !== false && !!String(n.icsUrl || '').trim(),
                url: String(n.icsUrl || ''),
                user: String(n.user || ''),
                password: String(n.password || ''),
                token: String(n.token || ''),
                intervalMin: Math.min(10080, Math.max(1, Number(n.intervalMin) || 15)),
            },
            rules: Array.isArray(n.rules) ? n.rules : [],
            failureThreshold: Math.max(1, Number(n.failureThreshold) || 3),
            retentionDays: retentionDays(n.retentionDays),
            horizonDays: Math.min(1100, Math.max(7, Number(n.horizonDays) || 400)),
            timeoutSec: Math.min(120, Math.max(5, Number(n.timeoutSec) || 30)),
        };
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        // Der Adapter ist nicht auf eine Zone festgelegt; ganztägige Termine liegen auf lokalem Mitternacht der Prozess-Zeitzone
        this.log.info(`Process time zone is ${zone}; all-day events are placed on local midnight of this zone`);
        // Dateispeicher braucht ein Meta-Objekt (instanceObjects greift nur bei neu angelegten Instanzen)
        await this.setForeignObjectNotExistsAsync(this.namespace, {
            type: 'meta',
            common: { name: names('Calendar cache'), type: 'meta.user' },
            native: {},
        });
        const root = await this.getForeignObjectAsync(this.namespace);
        if (isOutdatedName(root?.common.name, names('Calendar cache'))) {
            await this.extendForeignObjectAsync(this.namespace, { common: { name: names('Calendar cache') } });
        }
        await this.mkParent('info', 'channel', names('Info'));
        await this.mk('info.connection', names('Calendar reachable'), 'boolean', 'indicator.connected', false);
        await this.mkParent('status', 'channel', names('Status'));
        await this.mk('status.summary', names('Overall status (ok | degraded | error)'), 'string', 'text', 'ok');
        await this.mk('status.lastEvaluation', names('Last evaluation'), 'string', 'date', '');
        await this.mk('status.nextBoundary', names('Next window boundary across all rules'), 'string', 'date', '');

        this.rt = {
            cfg: this.settings.calendar,
            health: newHealth(),
            cache: null,
            events: [],
            timer: undefined,
            nextSync: 0,
        };
        if (this.rt.cfg.enabled && sendsCredentialsInClear(this.rt.cfg)) {
            this.log.warn('Credentials are sent unencrypted over http://: use https:// if the server supports it');
        }
        await this.createCalendarObjects(this.rt);
        await this.loadCache(this.rt);
        await this.setupRules();
        await this.publishAll();
        await this.evaluate();
        if (this.rt.cfg.enabled) {
            void this.sync(this.rt).catch(e => this.logError('Sync failed', e));
        } else {
            this.log.info('No calendar URL configured or calendar disabled');
        }
    }

    private async mk(
        id: string,
        name: ioBroker.StringOrTranslated,
        type: ioBroker.CommonType,
        role: string,
        def: ioBroker.StateValue,
    ): Promise<void> {
        await this.setObjectNotExistsAsync(id, {
            type: 'state',
            common: { name, type, role, read: true, write: false, def },
            native: {},
        });
        await this.updateName(id, name);
    }

    private async createCalendarObjects(rt: Runtime): Promise<void> {
        const p = 'calendar';
        await this.mkConfigured(p, rt.cfg.name || names('Calendar'));
        await this.mk(`${p}.status`, names('Status (ok | degraded | error | disabled)'), 'string', 'text', 'disabled');
        await this.mk(`${p}.lastSync`, names('Last fetch attempt'), 'string', 'date', '');
        await this.mk(`${p}.lastSuccess`, names('Last successful fetch'), 'string', 'date', '');
        await this.mk(`${p}.consecutiveFailures`, names('Consecutive failures'), 'number', 'value', 0);
        await this.mk(`${p}.lastError`, names('Last error'), 'string', 'text', '');
        await this.mk(`${p}.nextSync`, names('Next fetch'), 'string', 'date', '');
        await this.mk(`${p}.eventCount`, names('Events in cache'), 'number', 'value', 0);
        await this.mk(`${p}.stale`, names('Cache outdated'), 'boolean', 'indicator', false);
    }

    /**
     * Der Zwischenspeicher liegt im Datenverzeichnis der Instanz, nicht im ioBroker-Dateispeicher: Letzteren liefert
     * der web-Adapter aus (ohne Anmeldung, wenn diese abgeschaltet ist), und er enthaelt den ganzen Kalender.
     */
    private cacheFile(): string {
        return join(utils.getAbsoluteInstanceDataDir(this), 'calendar.json');
    }

    private async writeCache(cache: CacheData): Promise<void> {
        await mkdir(utils.getAbsoluteInstanceDataDir(this), { recursive: true });
        await writeFile(this.cacheFile(), JSON.stringify(cache), { mode: 0o600 });
    }

    /** Bis 0.5.8 lag der Zwischenspeicher im Dateispeicher: uebernehmen und dort loeschen. */
    private async moveOldCache(): Promise<void> {
        const old = 'cache/calendar.json';
        try {
            if (!(await this.fileExistsAsync(this.namespace, old))) {
                return;
            }
            const file = await this.readFileAsync(this.namespace, old);
            await mkdir(utils.getAbsoluteInstanceDataDir(this), { recursive: true });
            await writeFile(this.cacheFile(), String(file.file), { mode: 0o600 });
            await this.delFileAsync(this.namespace, old);
        } catch (e) {
            this.logError('Moving the old calendar cache failed', e);
        }
    }

    private async loadCache(rt: Runtime): Promise<void> {
        await this.moveOldCache();
        try {
            const cache = JSON.parse(await readFile(this.cacheFile(), 'utf8')) as CacheData;
            const usable = usableCache(cache, sourceKey(rt.cfg.url, rt.cfg.user));
            if (usable) {
                rt.cache = usable;
                rt.health = newHealth(usable.fetchedAt);
                this.expand(rt);
            }
        } catch {
            /* noch kein (lesbarer) Zwischenspeicher: wie noch nie abgerufen behandeln */
            rt.cache = null;
        }
    }

    private expand(rt: Runtime): void {
        if (!rt.cache) {
            rt.events = [];
            return;
        }
        const now = Date.now();
        const from = new Date(now - lookbackDays(this.settings.retentionDays, this.settings.rules) * DAY);
        const to = new Date(now + this.settings.horizonDays * DAY);
        rt.events = parseCalendar(rt.cache.raw, from, to, (uid, reason) => {
            // nur einmal je Termin melden, der Kalender wird bei jedem Abruf neu aufgeloest
            if (!this.skipped.has(uid)) {
                this.skipped.add(uid);
                this.log.warn(`Event ${uid} skipped: ${reason}`);
            }
        });
    }

    private async sync(rt: Runtime): Promise<void> {
        const { cfg } = rt;
        const now = Date.now();
        try {
            const res = await fetchIcs(
                {
                    url: cfg.url,
                    user: cfg.user,
                    password: cfg.password,
                    token: cfg.token,
                    timeoutMs: this.settings.timeoutSec * 1000,
                },
                { etag: rt.cache?.etag, lastModified: rt.cache?.lastModified },
            );
            if (res.kind === 'ok') {
                const cache: CacheData = {
                    raw: res.text,
                    etag: res.etag,
                    lastModified: res.lastModified,
                    fetchedAt: now,
                    source: sourceKey(cfg.url, cfg.user),
                };
                const previous = rt.cache;
                rt.cache = cache;
                try {
                    this.expand(rt); // wirft, wenn kein brauchbarer Kalender: dann bleibt der alte Stand
                } catch (e) {
                    rt.cache = previous;
                    throw e;
                }
                await this.writeCache(cache);
            } else if (rt.cache) {
                rt.cache = { ...rt.cache, fetchedAt: now };
                this.expand(rt);
            }
            rt.health = recordSuccess(now);
        } catch (e) {
            rt.health = recordFailure(rt.health, (e as Error).message);
            const threshold = this.settings.failureThreshold;
            const level = rt.health.consecutiveFailures >= threshold ? 'warn' : 'debug';
            this.log[level](`Fetch failed (${rt.health.consecutiveFailures}x): ${rt.health.lastError}`);
        }
        rt.nextSync = Date.now() + cfg.intervalMin * 60000;
        try {
            await this.publishCalendar(rt, now);
            await this.publishSummary();
            await this.evaluate();
        } finally {
            // auch wenn das Veroeffentlichen scheitert, muss weiter abgerufen werden
            if (!this.stopping) {
                rt.timer = this.setTimeout(
                    () => void this.sync(rt).catch(e => this.logError('Sync failed', e)),
                    cfg.intervalMin * 60000,
                );
            }
        }
    }

    private async publishCalendar(rt: Runtime, lastSync: number): Promise<void> {
        const p = 'calendar';
        const now = Date.now();
        const status = statusOf(rt.health, this.settings.failureThreshold, rt.cfg.enabled);
        await this.setStateAsync(`${p}.lastSync`, iso(lastSync || null), true);
        await this.setStateAsync(`${p}.lastSuccess`, iso(rt.health.lastSuccess), true);
        await this.setStateChangedAsync(`${p}.consecutiveFailures`, rt.health.consecutiveFailures, true);
        await this.setStateChangedAsync(`${p}.lastError`, rt.health.lastError, true);
        await this.setStateAsync(`${p}.nextSync`, iso(rt.cfg.enabled ? rt.nextSync : null), true);
        await this.setStateChangedAsync(`${p}.eventCount`, rt.events.length, true);
        await this.setStateChangedAsync(
            `${p}.stale`,
            rt.cfg.enabled && isStale(rt.health, now, rt.cfg.intervalMin, this.settings.failureThreshold),
            true,
        );
        // Status zuletzt: wer auf einen Statuswechsel wartet, sieht danach konsistente Details
        await this.setStateChangedAsync(`${p}.status`, status, true);
    }

    private async publishSummary(): Promise<void> {
        const summary = worst([statusOf(this.rt.health, this.settings.failureThreshold, this.rt.cfg.enabled)]);
        await this.setStateChangedAsync('status.summary', summary, true);
        await this.setStateChangedAsync('info.connection', summary !== 'error', true);
    }

    private async publishAll(): Promise<void> {
        if (!this.rt.cfg.enabled) {
            this.rt.health = newHealth();
        }
        await this.publishCalendar(this.rt, 0);
        await this.publishSummary();
    }

    /* ---------- Regeln ---------- */

    private async setupRules(): Promise<void> {
        const { rules, errors } = prepareRules(this.settings.rules);
        for (const e of errors) {
            this.log.warn(e);
        }
        const keep = new Set<string>();
        await this.mkParent('rules', 'folder', names('Rules'));
        for (const r of rules) {
            keep.add(r.id);
            this.rules.push(r);
            const p = `rules.${r.id}`;
            await this.mkConfigured(p, r.name);
            await this.mkParent(`${p}.next`, 'channel', names('Following window'));
            await this.mkParent(`${p}.previous`, 'channel', names('Previous window'));
            await this.mk(`${p}.active`, names('Inside a window'), 'boolean', 'indicator', false);
            await this.mk(`${p}.phase`, names('Phase (none | lead | event | trail)'), 'string', 'text', 'none');
            await this.mk(`${p}.start`, names('Current or next window: start (incl. lead time)'), 'string', 'date', '');
            await this.mk(`${p}.end`, names('Current or next window: end (incl. trail time)'), 'string', 'date', '');
            await this.mk(`${p}.eventStart`, names('Event: start (without lead time)'), 'string', 'date', '');
            await this.mk(`${p}.eventEnd`, names('Event: end (without trail time)'), 'string', 'date', '');
            await this.mk(`${p}.next.start`, names('Window after the current one: start'), 'string', 'date', '');
            await this.mk(`${p}.next.end`, names('Window after the current one: end'), 'string', 'date', '');
            await this.mk(`${p}.previous.end`, names('End of the last window'), 'string', 'date', '');
            await this.mk(`${p}.count`, names('Windows in the evaluation range'), 'number', 'value', 0);
            await this.mk(`${p}.list`, names('Windows of the next days (JSON)'), 'string', 'json', '[]');
            if (r.outputTitle && r.type !== 'gap') {
                await this.mk(`${p}.title`, names('Event title'), 'string', 'text', '');
            } else {
                await this.removeUnused(`${p}.title`);
                // bleibt das Objekt (History usw.), darf kein alter Titel stehen bleiben
                if (await this.getObjectAsync(`${p}.title`)) {
                    await this.setStateChangedAsync(`${p}.title`, '', true);
                }
            }
        }
        const rows = await this.getObjectViewAsync('system', 'channel', {
            startkey: `${this.namespace}.rules.`,
            endkey: `${this.namespace}.rules.\u9999`,
        });
        for (const row of rows.rows) {
            const parts = row.id.slice(this.namespace.length + 1).split('.');
            if (parts.length === 2 && !keep.has(parts[1])) {
                await this.removeUnused(parts.join('.'));
                await this.resetRule(parts[1]);
            }
        }
    }

    /**
     * Verworfene oder gelöschte Regeln, deren Objekte bleiben (History usw.), werden nicht mehr ausgewertet:
     * sie dürfen nicht mit den letzten Werten stehen bleiben.
     */
    private async resetRule(id: string): Promise<void> {
        const p = `rules.${id}`;
        if (!(await this.getObjectAsync(`${p}.active`))) {
            return;
        }
        const rule: Rule = { id, name: id, outputTitle: !!(await this.getObjectAsync(`${p}.title`)) };
        await this.publishRule(rule, evaluateRule(rule, [], Date.now()));
    }

    /** Nicht mehr benötigte Objekte löschen, aber nie solche mit Einstellungen anderer Adapter (History usw.). */
    private async removeUnused(id: string): Promise<void> {
        const full = `${this.namespace}.${id}`;
        const objects = await this.getForeignObjectsAsync(`${full}.*`);
        const self = await this.getForeignObjectAsync(full);
        if (!self) {
            return;
        }
        const custom = [self, ...Object.values(objects)].some(
            o => Object.keys((o?.common as { custom?: object } | undefined)?.custom ?? {}).length > 0,
        );
        if (custom) {
            this.log.warn(
                `Keeping unused object ${full}: it has custom settings (history, logging). Delete it manually.`,
            );
            return;
        }
        await this.delObjectAsync(id, { recursive: true });
    }

    /** Kalender aktiv und mindestens einmal erfolgreich abgerufen */
    private hasData(): boolean {
        return this.rt.cfg.enabled && this.rt.cache !== null;
    }

    private allEvents(): SourceEvent[] {
        return this.rt.cfg.enabled ? this.rt.events : [];
    }

    /**
     * Wertet alle Regeln aus dem Zwischenspeicher aus (auch bei veralteten Daten: der zuletzt bekannte Stand bleibt massgeblich;
     * Verbraucher pruefen `calendars.<id>.stale`). Plant den naechsten Lauf auf die naechste Fenstergrenze, hoechstens 60 s spaeter.
     */
    private async evaluate(): Promise<void> {
        if (this.evalTimer) {
            this.clearTimeout(this.evalTimer);
        }
        const now = Date.now();
        let next: number | null = null;
        try {
            const events = this.allEvents();
            for (const rule of this.rules) {
                // je Regel abfangen: ein Fehler darf die anderen Regeln nicht anhalten
                try {
                    // deaktiviert: ohne Termine auswerten, damit alle States den inaktiven Stand zeigen
                    const res = evaluateRule(rule, rule.enabled === false ? [] : events, now, {
                        rules: this.rules,
                        hasData: this.hasData(),
                    });
                    await this.publishRule(rule, res);
                    if (res.nextBoundary !== null && (next === null || res.nextBoundary < next)) {
                        next = res.nextBoundary;
                    }
                } catch (e) {
                    this.logError(`Evaluation of rule "${rule.id}" failed`, e);
                }
            }
            await this.setStateAsync('status.lastEvaluation', iso(now), true);
            await this.setStateChangedAsync('status.nextBoundary', iso(next), true);
        } catch (e) {
            this.log.error(`Evaluation failed: ${(e as Error).message}`);
        }
        const delayMs = Math.min(60000, Math.max(1000, (next ?? Infinity) - Date.now() + 50));
        if (!this.stopping) {
            this.evalTimer = this.setTimeout(
                () => void this.evaluate().catch(e => this.logError('Evaluation failed', e)),
                delayMs,
            );
        }
    }

    private async publishRule(rule: Rule, r: RuleResult): Promise<void> {
        const p = `rules.${rule.id}`;
        await this.setStateChangedAsync(`${p}.active`, r.active, true);
        await this.setStateChangedAsync(`${p}.phase`, r.phase, true);
        await this.setStateChangedAsync(`${p}.start`, iso(r.start), true);
        await this.setStateChangedAsync(`${p}.end`, iso(r.end), true);
        await this.setStateChangedAsync(`${p}.eventStart`, iso(r.eventStart), true);
        await this.setStateChangedAsync(`${p}.eventEnd`, iso(r.eventEnd), true);
        await this.setStateChangedAsync(`${p}.next.start`, iso(r.nextStart), true);
        await this.setStateChangedAsync(`${p}.next.end`, iso(r.nextEnd), true);
        await this.setStateChangedAsync(`${p}.previous.end`, iso(r.previousEnd), true);
        await this.setStateChangedAsync(`${p}.count`, r.count, true);
        await this.setStateChangedAsync(`${p}.list`, JSON.stringify(r.list), true);
        if (rule.outputTitle && rule.type !== 'gap') {
            await this.setStateChangedAsync(`${p}.title`, r.title, true);
        }
    }

    /* ---------- sendTo (Vorschau und Pruefung ohne Wirkung auf States) ---------- */

    private async onMessage(obj: ioBroker.Message): Promise<void> {
        if (!obj || !obj.command) {
            return;
        }
        if (obj.command === 'showUrl') {
            if (obj.callback) {
                this.sendTo(obj.from, obj.command, storedUrlReply(obj.from, this.rt.cfg.url), obj.callback);
            }
            return;
        }
        let data: unknown;
        try {
            data = handleCommand(obj.command, obj.message, {
                events: this.allEvents(),
                rules: this.rules,
                calendarName: this.rt.cfg.name,
                hasData: this.hasData(),
                now: Date.now(),
            });
        } catch (e) {
            data = { error: (e as Error).message };
        }
        if (obj.callback) {
            this.sendTo(obj.from, obj.command, data, obj.callback);
        }
    }

    private onUnload(callback: () => void): void {
        this.stopping = true;
        try {
            if (this.evalTimer) {
                this.clearTimeout(this.evalTimer);
            }
            if (this.rt?.timer) {
                this.clearTimeout(this.rt.timer);
            }
        } finally {
            callback();
        }
    }
}

if (require.main !== module) {
    module.exports = (options: Partial<utils.AdapterOptions> | undefined) => new CalendarRules(options);
} else {
    new CalendarRules();
}
