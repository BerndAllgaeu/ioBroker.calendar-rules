import { normalizeRule } from './config.ts';
import { describeRule, preview, templates } from './preview.ts';
import { parseCondition, printCondition, RuleSyntaxError } from './rulelang.ts';
import { validateRules, type Condition, type Rule, type SourceEvent } from './rules.ts';

export interface CommandContext {
    events: SourceEvent[];
    rules: Rule[];
    calendarName: string;
    now: number;
    /** false = noch keine Kalenderdaten; Standard true */
    hasData?: boolean;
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
            // Luecken-Regeln brauchen ihre Quelle: die mitgeschickten (ungespeicherten) Regeln, sonst die laufenden
            const others = Array.isArray(m.rules) ? (m.rules as Rule[]).map(r => normalizeRule(r, [])) : ctx.rules;
            if (command === 'describeRule') {
                return { text: describeRule(rule, ctx.calendarName, lang, others), errors: errs };
            }
            const source = rule.type === 'gap' ? others.find(r => r.id === rule.source && r.id !== rule.id) : undefined;
            // die Quelle zuerst pruefen: ihre Fehler gehoeren auch zur Vorschau der Luecken-Regel
            const errors = [...errs, ...validateRules(source ? [source, rule] : [rule])];
            return {
                errors,
                ...(errors.length
                    ? {}
                    : preview(rule, ctx.events, ctx.now, Number(m.days) || 365, m.withMisses !== false, lang, {
                          rules: others,
                          hasData: ctx.hasData,
                      })),
            };
        }
        case 'previewAll': {
            const lines = ctx.rules.map(
                r =>
                    `${r.name}: ${preview(r, ctx.events, ctx.now, 365, false, lang, ctx).count} ${lang === 'de' ? 'Fenster in 365 Tagen' : 'windows in 365 days'}. ${describeRule(r, ctx.calendarName, lang, ctx.rules)}`,
            );
            return { result: lines.join('\n') || (lang === 'de' ? 'Keine gültigen Regeln.' : 'No valid rules.') };
        }
        default:
            return { error: `Unknown command ${command}` };
    }
}
