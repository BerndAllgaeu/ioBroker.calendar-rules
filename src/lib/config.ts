import { parseCondition, RuleSyntaxError } from './rulelang.ts';
import type { Rule } from './rules.ts';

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
    for (const k of ['leadMin', 'trailMin', 'mergeGapMin'] as const) {
        const v = (r as Record<string, unknown>)[k];
        if (v !== undefined) {
            (r as Record<string, unknown>)[k] = Number(v) || 0;
        }
    }
    return r as unknown as Rule;
}
