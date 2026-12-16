import { normalizeRule, prepareRules } from './config.ts';
import { describeRule, diagnose, failedLeaves, preview, templates } from './preview.ts';
import { parseCondition, printCondition, RuleSyntaxError } from './rulelang.ts';
import {
    evaluateRule,
    gapsFor,
    matches,
    validateRules,
    windowsFor,
    type Condition,
    type MergedWindow,
    type Rule,
    type SourceEvent,
} from './rules.ts';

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
            return templates(lang);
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
        case 'timeline': {
            const start = Number(m.start);
            const end = Number(m.end);
            const at = Number(m.at);
            if (
                !Number.isFinite(start) ||
                !Number.isFinite(end) ||
                !Number.isFinite(at) ||
                end <= start ||
                end - start > 366 * 86400000
            ) {
                return { error: 'Invalid timeline range or timestamp' };
            }
            const { rules, errors } = Array.isArray(m.rules)
                ? prepareRules(m.rules as Rule[])
                : { rules: ctx.rules, errors: [] };
            const opts = { rules, hasData: ctx.hasData };
            const events = ctx.events.filter(event => event.end > start && event.start < end);
            return {
                errors,
                hasData: ctx.hasData !== false,
                events: events.map(event => ({ start: event.start, end: event.end })),
                rules: rules.map(rule => {
                    const disabled = rule.enabled === false || ctx.hasData === false;
                    const windows = disabled
                        ? []
                        : rule.type === 'gap'
                          ? gapsFor(rule, ctx.events, opts).map(gap => ({ ...gap, parts: [] }))
                          : windowsFor(rule, ctx.events);
                    const result = disabled ? null : evaluateRule(rule, ctx.events, at, opts);
                    const current = windows.find(
                        window => (window.start ?? -Infinity) <= at && (window.end ?? Infinity) > at,
                    );
                    const previous = [...windows].reverse().find(window => (window.end ?? Infinity) <= at);
                    const next = windows.find(window => (window.start ?? -Infinity) > at);
                    const source =
                        rule.type === 'gap' ? rules.find(candidate => candidate.id === rule.source) : undefined;
                    const sourceWindows =
                        !disabled && source && source.enabled !== false ? windowsFor(source, ctx.events) : [];
                    const before = sourceWindows
                        .filter(window => window.end <= at)
                        .sort((left, right) => right.end - left.end)[0];
                    const after = sourceWindows.find(window => window.start > at);
                    const insideSource = sourceWindows.some(window => window.start <= at && window.end > at);
                    const visible = (window: MergedWindow | undefined) =>
                        window && {
                            start: window.start,
                            end: window.end,
                            parts: window.parts.map(part => ({
                                start: part.start,
                                end: part.end,
                                eventStart: part.eventStart,
                                eventEnd: part.eventEnd,
                                title: rule.outputTitle ? part.title : '',
                            })),
                        };
                    const misses =
                        !disabled && rule.type !== 'gap' && rule.condition
                            ? ctx.events
                                  .filter(event => !matches(rule.condition, event))
                                  .sort((left, right) => Math.abs(left.start - at) - Math.abs(right.start - at))
                                  .slice(0, 30)
                                  .map(event => ({
                                      title: rule.outputTitle ? event.summary : '',
                                      start: event.start,
                                      reasons: failedLeaves(diagnose(rule.condition!, event, lang), lang),
                                  }))
                            : [];
                    return {
                        id: rule.id,
                        name: rule.name,
                        type: rule.type ?? 'window',
                        disabled,
                        windows: windows
                            .filter(window => (window.end ?? Infinity) > start && (window.start ?? -Infinity) < end)
                            .map(window => ('title' in window ? visible(window) : window)),
                        active: result?.active ?? false,
                        phase: result?.phase ?? 'none',
                        current: current && 'title' in current ? visible(current) : current,
                        previous: previous && 'title' in previous ? visible(previous) : previous,
                        next: next && 'title' in next ? visible(next) : next,
                        misses,
                        ...(rule.type === 'gap'
                            ? {
                                  source: rule.source,
                                  before: visible(before),
                                  after: visible(after),
                                  minLengthMin: rule.minLengthMin ?? 0,
                                  gapLengthMin:
                                      before && after && !insideSource ? (after.start - before.end) / 60000 : null,
                              }
                            : {}),
                    };
                }),
            };
        }
        default:
            return { error: `Unknown command ${command}` };
    }
}
