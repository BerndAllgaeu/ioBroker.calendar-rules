import { parseCondition, RuleSyntaxError } from './rulelang.ts';
import { checkRules, type Rule } from './rules.ts';

/**
 * Bis 0.5.7 stand die Kalender-Adresse im Klartext in `url`. Sie kann ein Zugangsschluessel sein (Google, Outlook,
 * iCloud) und wandert daher verschluesselt nach `icsUrl`. Neues Feld, weil `url` in `encryptedNative` vorhandene
 * Klartextwerte beim Entschluesseln zerstoeren wuerde. Liefert die zu speichernden Werte oder null.
 */
export function migrateUrl(
    native: { url?: string; icsUrl?: string },
    encrypt: (value: string) => string,
): { url: string; icsUrl?: string } | null {
    const old = (native.url || '').trim();
    if (!old) {
        return null;
    }
    return native.icsUrl ? { url: '' } : { url: '', icsUrl: encrypt(old) };
}

/**
 * Bis 0.6.2 hatte der Adapter einen eigenen Admin-Tab (`common.adminTab`); der Regel-Editor sitzt jetzt im
 * Einstellungsdialog. Ein Upgrade ueberschreibt `common` nur, es entfernt den alten Eintrag nicht: Die Seitenleiste
 * des Admins zeigte sonst einen Tab ohne Seite. Liefert das bereinigte Instanzobjekt oder null.
 */
export function dropAdminTab<T extends object>(obj: T | null | undefined): T | null {
    const common = (obj as { common?: Record<string, unknown> } | null | undefined)?.common;
    if (!obj || !common || !('adminTab' in common)) {
        return null;
    }
    const { adminTab: _removed, ...rest } = common;
    return { ...obj, common: rest };
}

/**
 * Antwort auf `showUrl`: Der Admin zeigt gespeicherte Passwortfelder nie an, die Adresse soll aber nachsehbar sein.
 * Nur der Admin bekommt sie; Skripte und andere Adapter erhalten einen leeren Text.
 */
export function storedUrlReply(from: string, url: string): { text: string } {
    return { text: from.startsWith('system.adapter.admin.') ? url : '' };
}

/**
 * Konfigurationszeile (Bedingung als Text oder JSON) in eine Regel wandeln.
 * Fehler werden in `errors` gesammelt; die Regel behaelt dann keine Bedingung und wird vom Aufrufer verworfen.
 */
export function normalizeRule(raw: Rule, errors: string[]): Rule {
    const r = { ...raw } as unknown as { id: string; condition?: unknown };
    if ((r as { type?: unknown }).type === '') {
        delete (r as { type?: unknown }).type;
    }
    if ((r as { type?: unknown }).type === 'gap') {
        delete r.condition;
    }
    if (typeof r.condition === 'string') {
        const t = r.condition.trim();
        delete r.condition;
        if (t) {
            try {
                r.condition = t.startsWith('{') ? JSON.parse(t) : parseCondition(t);
            } catch (e) {
                const pos = e instanceof RuleSyntaxError ? ` (Position ${e.pos + 1})` : '';
                errors.push(`Rule "${r.id}": invalid condition${pos}: ${(e as Error).message}`);
            }
        }
    }
    for (const k of ['leadMin', 'trailMin', 'mergeGapMin', 'minLengthMin'] as const) {
        const v = (r as Record<string, unknown>)[k];
        if (v !== undefined) {
            (r as Record<string, unknown>)[k] = Number(v) || 0;
        }
    }
    return r as unknown as Rule;
}

/** Konfigurierte Regeln umwandeln und pruefen; fehlerhafte werden verworfen und in `errors` genannt. */
export function prepareRules(raw: Rule[]): { rules: Rule[]; errors: string[] } {
    const parsed = raw.map(r => {
        const errors: string[] = [];
        return { rule: normalizeRule(r, errors), errors };
    });
    const checked = checkRules(parsed.map(p => p.rule));
    const all = parsed.map((p, i) => [...p.errors, ...checked[i]]);
    // eine Luecken-Regel ist ohne verwendbare Quelle ebenfalls unbrauchbar
    parsed.forEach(({ rule }, i) => {
        if (rule.type !== 'gap' || all[i].length) {
            return;
        }
        const source = parsed.findIndex(p => p.rule.id === rule.source);
        if (all[source].length) {
            all[i].push(`Rule "${rule.id}": source rule "${rule.source}" is invalid`);
        }
    });
    return { rules: parsed.filter((_, i) => !all[i].length).map(p => p.rule), errors: all.flat() };
}

/** Tage, die vergangene Termine behalten werden: 0 bis 3650, ohne Angabe 30. */
export function retentionDays(value: unknown): number {
    const n = value === undefined || value === null || value === '' ? NaN : Number(value);
    return Number.isNaN(n) ? 30 : Math.min(3650, Math.max(0, n));
}

/**
 * Wie weit zurueck Termine aufgeloest werden: mindestens so weit, dass Nachlauf und End-Anker (ein Tag Reserve)
 * noch wirken, auch wenn vergangene Termine kuerzer behalten werden sollen. Luecken-Regeln brauchen zusaetzlich
 * ihre Mindestlaenge: ein davor beendetes Fenster darf nicht fehlen, sonst gaelte eine kurze Luecke als offen.
 */
export function lookbackDays(retention: number, rules: Rule[]): number {
    const trail = Math.max(0, ...rules.map(r => Number(r?.trailMin) || 0));
    const gap = Math.max(0, ...rules.map(r => (r?.type === 'gap' ? Number(r.minLengthMin) || 0 : 0)));
    return Math.max(retention, Math.min(3650, Math.ceil((trail + gap) / 1440) + 1));
}
