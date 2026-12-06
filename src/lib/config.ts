import { parseCondition, RuleSyntaxError } from './rulelang.ts';
import type { Rule } from './rules.ts';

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
                errors.push(`Regel "${r.id}": Bedingung fehlerhaft${pos}: ${(e as Error).message}`);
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
