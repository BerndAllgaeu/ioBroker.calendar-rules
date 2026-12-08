import { normalizeRule } from './config.ts';
import { describeRule, preview, templates } from './preview.ts';
import { parseCondition, printCondition, RuleSyntaxError } from './rulelang.ts';
import { validateRules, type Condition, type Rule, type SourceEvent } from './rules.ts';

export interface CommandContext {
    events: SourceEvent[];
    rules: Rule[];
    calendarName: string;
    now: number;
}

/** sendTo-Befehle von Admin und Skripten: reine Funktion, schreibt keine States. */
export function handleCommand(command: string, message: unknown, ctx: CommandContext): unknown {
    const m = (message ?? {}) as Record<string, unknown>;
    const lang = m.lang === 'de' ? 'de' : 'en';
    switch (command) {
        case 'parseRule':
            try {
                return { condition: parseCondition(typeof m.text === 'string' ? m.text : '') ?? null };
            } catch (e) {
                return {
                    error: (e as Error).message,
                    pos: e instanceof RuleSyntaxError ? e.pos : 0,
                };
            }
        case 'printRule':
            return { text: printCondition(m.condition as Condition | undefined, lang) };
        case 'templates':
            return templates();
        case 'validateRules': {
            const errs: string[] = [];
            const rules = (Array.isArray(m.rules) ? (m.rules as Rule[]) : []).map(r => normalizeRule(r, errs));
            return { errors: [...errs, ...validateRules(rules)] };
        }
        case 'describeRule':
        case 'previewRule': {
            const errs: string[] = [];
            const rule = normalizeRule(m.rule as Rule, errs);
            if (command === 'describeRule') {
                return { text: describeRule(rule, ctx.calendarName, lang), errors: errs };
            }
            const errors = [...errs, ...validateRules([rule])];
            return {
                errors,
                ...(errors.length
                    ? {}
                    : preview(rule, ctx.events, ctx.now, Number(m.days) || 365, m.withMisses !== false, lang)),
            };
        }
        case 'previewAll': {
            const lines = ctx.rules.map(
                r =>
                    `${r.name}: ${preview(r, ctx.events, ctx.now, 365, false).count} ${lang === 'de' ? 'Fenster in 365 Tagen' : 'windows in 365 days'}. ${describeRule(r, ctx.calendarName, lang)}`,
            );
            return { result: lines.join('\n') || (lang === 'de' ? 'Keine gültigen Regeln.' : 'No valid rules.') };
        }
        default:
            return { error: `Unknown command ${command}` };
    }
}
