import { printCondition, type Lang } from './rulelang.ts';
import { DAY, iso } from './time.ts';
import {
    gapsFor,
    matches,
    windowsFor,
    type Condition,
    type EvalOptions,
    type Rule,
    type SourceEvent,
} from './rules.ts';

export type { Lang };

/** Ergebnis einer (Teil-)Bedingung fuer einen Termin: Grundlage der Begruendung "warum fehlt mein Termin?". */
export interface Diagnosis {
    text: string;
    /** gesamter Ausdruck im Textformat */
    expr: string;
    result: boolean;
    children?: Diagnosis[];
}

export function diagnose(c: Condition, e: SourceEvent, lang: Lang = 'en'): Diagnosis {
    const result = matches(c, e);
    const expr = printCondition(c, lang);
    if ('items' in c) {
        return {
            text: c.op === 'and' ? 'AND' : 'OR',
            expr,
            result,
            children: c.items.map(i => diagnose(i, e, lang)),
        };
    }
    if ('item' in c) {
        return { text: 'NOT', expr, result, children: [diagnose(c.item, e, lang)] };
    }
    return { text: expr, expr, result };
}

/** Flache Liste der nicht erfuellten Blattbedingungen (bei UND-Gruppen); ODER nennt alle Zweige. */
export function failedLeaves(d: Diagnosis, lang: Lang = 'en'): string[] {
    if (d.result) {
        return [];
    }
    if (!d.children) {
        return [d.text];
    }
    if (d.text === 'NOT') {
        return [`${d.children[0].expr} ${lang === 'de' ? 'trifft zu (ausgeschlossen)' : 'matches (excluded)'}`];
    }
    if (d.text === 'OR') {
        return d.children.flatMap(c => failedLeaves(c, lang));
    }
    return d.children.filter(c => !c.result).flatMap(c => failedLeaves(c, lang));
}

export interface PreviewResult {
    count: number;
    hits: {
        title: string;
        start: string;
        end: string;
        eventStart: string;
        eventEnd: string;
        leadMin: number;
        trailMin: number;
        /** laufende Nummer des (ggf. zusammengefassten) Fensters */
        group: number;
        /** Anzahl Termine in diesem Fenster; > 1 = zusammengefasst */
        groupSize: number;
        /** Gesamtfenster der Gruppe */
        groupStart: string;
        groupEnd: string;
    }[];
    misses: { title: string; start: string; reasons: string[] }[];
}

/** Trefferliste der naechsten `days` Tage (Standard 365); schreibt nichts, nutzt dieselbe Maschine wie der Betrieb. */
export function preview(
    rule: Rule,
    events: SourceEvent[],
    now: number,
    days = 365,
    withMisses = true,
    lang: Lang = 'en',
    opts: EvalOptions = {},
): PreviewResult {
    const horizon = now + days * DAY;
    if (rule.type === 'gap') {
        return previewGaps(rule, events, now, horizon, opts);
    }
    const inRange = (e: SourceEvent) => e.end > now && e.start < horizon;
    const scoped = events.filter(inRange);
    // Fenster zaehlen, nicht Termine: ein beendeter Termin mit laufendem Nachlauf (oder ein spaeterer mit Vorlauf) gehoert dazu
    const wins = windowsFor(rule, events).filter(w => w.end > now && w.start < horizon);
    const hits = wins
        .flatMap((w, group) =>
            w.parts.map(p => ({
                ...p,
                group,
                groupSize: w.parts.length,
                groupStart: iso(w.start),
                groupEnd: iso(w.end),
            })),
        )
        .map(p => ({
            title: p.title,
            start: iso(p.start),
            end: iso(p.end),
            eventStart: iso(p.eventStart),
            eventEnd: iso(p.eventEnd),
            leadMin: Math.round((p.eventStart - p.start) / 60000),
            trailMin: Math.round((p.end - p.eventEnd) / 60000),
            group: p.group,
            groupSize: p.groupSize,
            groupStart: p.groupStart,
            groupEnd: p.groupEnd,
        }));
    const misses =
        withMisses && rule.condition
            ? scoped
                  .filter(e => !matches(rule.condition, e))
                  .map(e => ({
                      title: e.summary,
                      start: iso(e.start),
                      reasons: failedLeaves(diagnose(rule.condition!, e, lang), lang),
                  }))
            : [];
    return { count: wins.length, hits, misses };
}

/** Luecken statt Termine: leere Zeiten stehen fuer offene Enden. */
function previewGaps(
    rule: Rule,
    events: SourceEvent[],
    now: number,
    horizon: number,
    opts: EvalOptions,
): PreviewResult {
    const gaps = gapsFor(rule, events, opts).filter(g => (g.end ?? Infinity) > now && (g.start ?? -Infinity) < horizon);
    const hits = gaps.map((g, group) => {
        const start = iso(g.start);
        const end = iso(g.end);
        return {
            title: '',
            start,
            end,
            eventStart: start,
            eventEnd: end,
            leadMin: 0,
            trailMin: 0,
            group,
            groupSize: 1,
            groupStart: start,
            groupEnd: end,
        };
    });
    return { count: gaps.length, hits, misses: [] };
}

/** Selbsterklaerender Satz zur Regel (nur Beschreibung, keine Auswertung). */
export function describeRule(rule: Rule, calendarName = '', lang: Lang = 'en', rules: Rule[] = []): string {
    const L = (de: string, en: string): string => (lang === 'de' ? de : en);
    const cals = calendarName || L('der Instanz', 'of this instance');
    const cond = rule.condition ? `${L(', die zutreffen:', ' matching:')} ${printCondition(rule.condition, lang)}` : '';
    const dur = (m: number): string =>
        Math.abs(m) % 1440 === 0
            ? `${Math.abs(m) / 1440} ${L('Tag(e)', 'day(s)')}`
            : Math.abs(m) % 60 === 0
              ? `${Math.abs(m) / 60} h`
              : `${Math.abs(m)} min`;
    if (rule.type === 'gap') {
        const source = rules.find(r => r.id === rule.source)?.name || rule.source || '?';
        const min = rule.minLengthMin ?? 0;
        const length = min > 0 ? L(` die mindestens ${dur(min)} lang sind`, ` lasting at least ${dur(min)}`) : '';
        return L(
            `Aktiv in den freien Zeiten zwischen den Fenstern der Regel „${source}“${length ? `,${length}` : ''}.`,
            `Active in the free periods between the windows of the rule "${source}"${length}.`,
        );
    }
    const lead = rule.leadMin ?? 0;
    const trail = rule.trailMin ?? 0;
    const startPart =
        (lead === 0
            ? L('am Terminbeginn', 'at the start of the event')
            : `${dur(lead)} ${lead > 0 ? L('vor', 'before') : L('nach', 'after')} ${L('dem Terminbeginn', 'the start of the event')}`) +
        (rule.anchorStart
            ? L(` (ganztägige Termine ab ${rule.anchorStart} Uhr)`, ` (all-day events from ${rule.anchorStart})`)
            : '');
    const endPart =
        (trail === 0
            ? L('am Terminende', 'at the end of the event')
            : `${dur(trail)} ${trail > 0 ? L('nach', 'after') : L('vor', 'before')} ${L('dem Terminende', 'the end of the event')}`) +
        (rule.anchorEnd
            ? L(` (ganztägige Termine ${rule.anchorEnd} Uhr)`, ` (all-day events until ${rule.anchorEnd})`)
            : '');
    const merge =
        (rule.mergeGapMin ?? 0) > 0
            ? L(
                  `Fenster mit Lücke bis ${dur(rule.mergeGapMin!)} werden verbunden.`,
                  `Windows with a gap of up to ${dur(rule.mergeGapMin!)} are merged.`,
              )
            : L('Überlappende und nahtlose Fenster werden verbunden.', 'Overlapping and adjacent windows are merged.');
    return `${L('Gilt für Termine im Kalender', 'Applies to events in the calendar')} ${cals}${cond}. ${L('Das Fenster beginnt', 'The window starts')} ${startPart} ${L('und endet', 'and ends')} ${endPart}. ${merge}`;
}

/** Vorlagen: fertig ausgefuellte Regeln (siehe Konzept 5.3), nichts Magisches. */
export function templates(lang: Lang = 'en'): {
    id: string;
    name: string;
    rule: Partial<Rule>;
}[] {
    const L = (de: string, en: string): string => (lang === 'de' ? de : en);
    return [
        { id: 'all', name: L('Alle Termine', 'All events'), rule: { condition: undefined } },
        {
            id: 'allday',
            name: L('Nur ganztägige Termine', 'All-day events only'),
            rule: { condition: { field: 'allDay', operator: 'is', value: true } },
        },
        {
            id: 'title',
            name: L('Titel enthält …', 'Title contains …'),
            rule: {
                condition: { field: 'summary', operator: 'contains', value: '' },
            },
        },
        {
            id: 'vacancy',
            name: L('Längerer Leerstand', 'Longer vacancy'),
            rule: { type: 'gap', source: '', minLengthMin: 3120 },
        },
        {
            id: 'stay',
            name: L('Belegung mit Anreise-/Abreisezeit', 'Stay with arrival and departure time'),
            rule: {
                condition: {
                    op: 'and',
                    items: [
                        { field: 'allDay', operator: 'is', value: true },
                        {
                            op: 'not',
                            item: { field: 'status', operator: 'equals', value: 'CANCELLED' },
                        },
                    ],
                },
                leadMin: 360,
                anchorStart: '14:00',
                anchorEnd: '10:00',
            },
        },
    ];
}
