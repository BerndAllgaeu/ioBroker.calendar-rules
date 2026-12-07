import * as utils from '@iobroker/adapter-core';
import { parseCalendar } from './lib/ical.ts';
import { fetchIcs } from './lib/fetcher.ts';
import { isStale, newHealth, recordFailure, recordSuccess, statusOf, worst, type Health } from './lib/health.ts';
import type { CacheData, CalEvent } from './lib/types.ts';
import { normalizeRule } from './lib/config.ts';
import { handleCommand } from './lib/messages.ts';
import { evaluateRule, validateRules, type Rule, type RuleResult, type SourceEvent } from './lib/rules.ts';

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

const DAY = 86400000;

class CalendarRules extends utils.Adapter {
    private rt!: Runtime;
    private stopping = false;
    private settings!: Settings;
    private rules: Rule[] = [];
    private evalTimer: ioBroker.Timeout | undefined;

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
    }

    private async onReady(): Promise<void> {
        const n = this.config as unknown as Partial<Settings> & Partial<CalendarConfig> & { calendarName?: string };
        this.settings = {
            calendar: {
                name: String(n.calendarName || ''),
                enabled: n.enabled !== false && !!String(n.url || '').trim(),
                url: String(n.url || ''),
                user: String(n.user || ''),
                password: String(n.password || ''),
                token: String(n.token || ''),
                intervalMin: Math.min(10080, Math.max(1, Number(n.intervalMin) || 15)),
            },
            rules: Array.isArray(n.rules) ? n.rules : [],
            failureThreshold: Math.max(1, Number(n.failureThreshold) || 3),
            retentionDays: Math.max(0, Number(n.retentionDays) || 30),
            horizonDays: Math.min(1100, Math.max(7, Number(n.horizonDays) || 400)),
            timeoutSec: Math.min(120, Math.max(5, Number(n.timeoutSec) || 30)),
        };
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        // Der Adapter ist nicht auf eine Zone festgelegt; ganztägige Termine liegen auf lokalem Mitternacht der Prozess-Zeitzone
        this.log.info(`Process time zone is ${zone}; all-day events are placed on local midnight of this zone`);
        // Dateispeicher braucht ein Meta-Objekt (instanceObjects greift nur bei neu angelegten Instanzen)
        await this.setForeignObjectNotExistsAsync(this.namespace, {
            type: 'meta',
            common: { name: { en: 'Calendar cache', de: 'Kalender-Zwischenspeicher' }, type: 'meta.user' },
            native: {},
        });
        await this.setObjectNotExistsAsync('info', {
            type: 'channel',
            common: { name: { en: 'Info', de: 'Info' } },
            native: {},
        });
        await this.mk(
            'info.connection',
            { en: 'Calendar reachable', de: 'Kalender erreichbar' },
            'boolean',
            'indicator.connected',
            false,
        );
        await this.mkParent('status', 'channel', { en: 'Status', de: 'Status' });
        await this.mk(
            'status.summary',
            { en: 'Overall status (ok | degraded | error)', de: 'Gesamtstatus (ok | degraded | error)' },
            'string',
            'text',
            'ok',
        );
        await this.mk(
            'status.lastEvaluation',
            { en: 'Last evaluation', de: 'Letzte Auswertung' },
            'string',
            'date',
            '',
        );
        await this.mk(
            'status.nextBoundary',
            { en: 'Next window boundary across all rules', de: 'Nächste Fenstergrenze über alle Regeln' },
            'string',
            'date',
            '',
        );

        this.rt = {
            cfg: this.settings.calendar,
            health: newHealth(),
            cache: null,
            events: [],
            timer: undefined,
            nextSync: 0,
        };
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
    }

    private async createCalendarObjects(rt: Runtime): Promise<void> {
        const p = 'calendar';
        await this.extendObjectAsync(p, {
            type: 'channel',
            common: { name: rt.cfg.name || { en: 'Calendar', de: 'Kalender' } },
            native: {},
        });
        await this.mk(
            `${p}.status`,
            { en: 'Status (ok | degraded | error | disabled)', de: 'Status (ok | degraded | error | disabled)' },
            'string',
            'text',
            'disabled',
        );
        await this.mk(`${p}.lastSync`, { en: 'Last fetch attempt', de: 'Letzter Abrufversuch' }, 'string', 'date', '');
        await this.mk(
            `${p}.lastSuccess`,
            { en: 'Last successful fetch', de: 'Letzter erfolgreicher Abruf' },
            'string',
            'date',
            '',
        );
        await this.mk(
            `${p}.consecutiveFailures`,
            { en: 'Consecutive failures', de: 'Fehler in Folge' },
            'number',
            'value',
            0,
        );
        await this.mk(`${p}.lastError`, { en: 'Last error', de: 'Letzter Fehler' }, 'string', 'text', '');
        await this.mk(`${p}.nextSync`, { en: 'Next fetch', de: 'Nächster Abruf' }, 'string', 'date', '');
        await this.mk(
            `${p}.eventCount`,
            { en: 'Events in cache', de: 'Termine im Zwischenspeicher' },
            'number',
            'value',
            0,
        );
        await this.mk(
            `${p}.stale`,
            { en: 'Cache outdated', de: 'Zwischenspeicher veraltet' },
            'boolean',
            'indicator',
            false,
        );
    }

    private cachePath(): string {
        return 'cache/calendar.json';
    }

    private async loadCache(rt: Runtime): Promise<void> {
        try {
            const file = await this.readFileAsync(this.namespace, this.cachePath());
            const cache = JSON.parse(String(file.file)) as CacheData;
            if (typeof cache.raw === 'string') {
                rt.cache = cache;
                rt.health = newHealth(cache.fetchedAt);
                this.expand(rt);
            }
        } catch {
            /* noch kein Zwischenspeicher */
        }
    }

    private expand(rt: Runtime): void {
        if (!rt.cache) {
            rt.events = [];
            return;
        }
        const now = Date.now();
        const from = new Date(now - this.settings.retentionDays * DAY);
        const to = new Date(now + this.settings.horizonDays * DAY);
        rt.events = parseCalendar(rt.cache.raw, from, to);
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
                };
                const previous = rt.cache;
                rt.cache = cache;
                try {
                    this.expand(rt); // wirft, wenn kein brauchbarer Kalender: dann bleibt der alte Stand
                } catch (e) {
                    rt.cache = previous;
                    throw e;
                }
                await this.writeFileAsync(this.namespace, this.cachePath(), JSON.stringify(cache));
            } else if (rt.cache) {
                rt.cache = { ...rt.cache, fetchedAt: now };
                this.expand(rt);
            }
            rt.health = recordSuccess(rt.health, now);
        } catch (e) {
            rt.health = recordFailure(rt.health, (e as Error).message);
            const threshold = this.settings.failureThreshold;
            const level = rt.health.consecutiveFailures >= threshold ? 'warn' : 'debug';
            this.log[level](`Fetch failed (${rt.health.consecutiveFailures}x): ${rt.health.lastError}`);
        }
        rt.nextSync = Date.now() + cfg.intervalMin * 60000;
        await this.publishCalendar(rt, now);
        await this.publishSummary();
        await this.evaluate();
        if (!this.stopping) {
            rt.timer = this.setTimeout(
                () => void this.sync(rt).catch(e => this.logError('Sync failed', e)),
                cfg.intervalMin * 60000,
            );
        }
    }

    private async publishCalendar(rt: Runtime, lastSync: number): Promise<void> {
        const p = 'calendar';
        const iso = (t: number | null) => (t ? new Date(t).toISOString() : '');
        const now = Date.now();
        const status = statusOf(rt.health, this.settings.failureThreshold, rt.cfg.enabled);
        await this.setStateAsync(`${p}.lastSync`, iso(lastSync), true);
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
        const pre: string[] = [];
        const normalized = this.settings.rules.map(r => normalizeRule(r, pre));
        const errors = [...pre, ...validateRules(normalized)];
        for (const e of errors) {
            this.log.warn(e);
        }
        const bad = new Set(errors.map(e => /^Rule "([^"]*)"/.exec(e)?.[1]));
        const keep = new Set<string>();
        await this.mkParent('rules', 'folder', { en: 'Rules', de: 'Regeln' });
        for (const r of normalized) {
            if (bad.has(r.id) || keep.has(r.id)) {
                continue;
            }
            keep.add(r.id);
            this.rules.push(r);
            const p = `rules.${r.id}`;
            await this.extendObjectAsync(p, { type: 'channel', common: { name: r.name }, native: {} });
            await this.mkParent(`${p}.next`, 'channel', { en: 'Following window', de: 'Folgendes Fenster' });
            await this.mkParent(`${p}.previous`, 'channel', { en: 'Previous window', de: 'Vorheriges Fenster' });
            await this.mk(
                `${p}.active`,
                { en: 'Inside a window', de: 'Innerhalb eines Fensters' },
                'boolean',
                'indicator',
                false,
            );
            await this.mk(
                `${p}.phase`,
                { en: 'Phase (none | lead | event | trail)', de: 'Phase (none | lead | event | trail)' },
                'string',
                'text',
                'none',
            );
            await this.mk(
                `${p}.start`,
                {
                    en: 'Current or next window: start (incl. lead time)',
                    de: 'Aktuelles bzw. nächstes Fenster: Beginn (inkl. Vorlauf)',
                },
                'string',
                'date',
                '',
            );
            await this.mk(
                `${p}.end`,
                {
                    en: 'Current or next window: end (incl. trail time)',
                    de: 'Aktuelles bzw. nächstes Fenster: Ende (inkl. Nachlauf)',
                },
                'string',
                'date',
                '',
            );
            await this.mk(
                `${p}.eventStart`,
                { en: 'Event: start (without lead time)', de: 'Termin: Beginn (ohne Vorlauf)' },
                'string',
                'date',
                '',
            );
            await this.mk(
                `${p}.eventEnd`,
                { en: 'Event: end (without trail time)', de: 'Termin: Ende (ohne Nachlauf)' },
                'string',
                'date',
                '',
            );
            await this.mk(
                `${p}.next.start`,
                { en: 'Window after the current one: start', de: 'Nächstes Fenster danach: Beginn' },
                'string',
                'date',
                '',
            );
            await this.mk(
                `${p}.next.end`,
                { en: 'Window after the current one: end', de: 'Nächstes Fenster danach: Ende' },
                'string',
                'date',
                '',
            );
            await this.mk(
                `${p}.previous.end`,
                { en: 'End of the last window', de: 'Ende des letzten Fensters' },
                'string',
                'date',
                '',
            );
            await this.mk(
                `${p}.count`,
                { en: 'Windows in the evaluation range', de: 'Fenster im Auswertezeitraum' },
                'number',
                'value',
                0,
            );
            await this.mk(
                `${p}.list`,
                { en: 'Windows of the next days (JSON)', de: 'Fenster der nächsten Tage (JSON)' },
                'string',
                'json',
                '[]',
            );
            if (r.outputTitle) {
                await this.mk(`${p}.title`, { en: 'Event title', de: 'Titel des Termins' }, 'string', 'text', '');
            } else {
                await this.removeUnused(`${p}.title`);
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
            }
        }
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
                if (rule.enabled === false) {
                    continue;
                }
                const res = evaluateRule(rule, events, now);
                await this.publishRule(rule, res);
                if (res.nextBoundary !== null && (next === null || res.nextBoundary < next)) {
                    next = res.nextBoundary;
                }
            }
            await this.setStateAsync('status.lastEvaluation', new Date(now).toISOString(), true);
            await this.setStateChangedAsync('status.nextBoundary', next ? new Date(next).toISOString() : '', true);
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
        const iso = (t: number | null) => (t === null ? '' : new Date(t).toISOString());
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
        if (rule.outputTitle) {
            await this.setStateChangedAsync(`${p}.title`, r.title, true);
        }
    }

    /* ---------- sendTo (Vorschau und Pruefung ohne Wirkung auf States) ---------- */

    private async onMessage(obj: ioBroker.Message): Promise<void> {
        if (!obj || !obj.command) {
            return;
        }
        let data: unknown;
        try {
            data = handleCommand(obj.command, obj.message, {
                events: this.allEvents(),
                rules: this.rules,
                calendarName: this.rt.cfg.name,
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
