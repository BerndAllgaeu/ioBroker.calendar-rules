import { printCondition } from './rulelang.ts';
import { matches, windowsFor, type Condition, type Rule, type SourceEvent } from './rules.ts';

/** Ergebnis einer (Teil-)Bedingung fuer einen Termin: Grundlage der Begruendung "warum fehlt mein Termin?". */
export interface Diagnosis {
    text: string;
    /** gesamter Ausdruck im Textformat */
    expr: string;
    result: boolean;
    children?: Diagnosis[];
}

export function diagnose(c: Condition, e: SourceEvent): Diagnosis {
    const result = matches(c, e);
    const expr = printCondition(c);
    if ('items' in c) {
        return {
            text: c.op === 'and' ? 'UND' : 'ODER',
            expr,
            result,
            children: c.items.map(i => diagnose(i, e)),
        };
    }
    if ('item' in c) {
        return { text: 'NICHT', expr, result, children: [diagnose(c.item, e)] };
    }
    return { text: expr, expr, result };
}

/** Flache Liste der nicht erfuellten Blattbedingungen (bei UND-Gruppen); ODER nennt alle Zweige. */
export function failedLeaves(d: Diagnosis): string[] {
    if (d.result) {
        return [];
    }
    if (!d.children) {
        return [d.text];
    }
    if (d.text === 'NICHT') {
        return [`${d.children[0].expr} trifft zu (ausgeschlossen)`];
    }
    if (d.text === 'ODER') {
        return d.children.flatMap(failedLeaves);
    }
    return d.children.filter(c => !c.result).flatMap(failedLeaves);
}

const DAY = 86400000;
const iso = (t: number) => new Date(t).toISOString();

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
export function preview(rule: Rule, events: SourceEvent[], now: number, days = 365, withMisses = true): PreviewResult {
    const horizon = now + days * DAY;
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
                      reasons: failedLeaves(diagnose(rule.condition!, e)),
                  }))
            : [];
    return { count: wins.length, hits, misses };
}

/** Selbsterklaerender Satz zur Regel (nur Beschreibung, keine Auswertung). */
export function describeRule(rule: Rule, calendarName = ''): string {
    const cals = calendarName || 'der Instanz';
    const cond = rule.condition ? `, die zutreffen: ${printCondition(rule.condition)}` : '';
    const dur = (m: number) =>
        Math.abs(m) % 1440 === 0
            ? `${Math.abs(m) / 1440} Tag(e)`
            : Math.abs(m) % 60 === 0
              ? `${Math.abs(m) / 60} h`
              : `${Math.abs(m)} min`;
    const lead = rule.leadMin ?? 0;
    const trail = rule.trailMin ?? 0;
    const startPart = `${lead === 0 ? 'am Terminbeginn' : `${dur(lead)} ${lead > 0 ? 'vor' : 'nach'} dem Terminbeginn`}${rule.anchorStart ? ` (ganztägige Termine ab ${rule.anchorStart} Uhr)` : ''}`;
    const endPart = `${trail === 0 ? 'am Terminende' : `${dur(trail)} ${trail > 0 ? 'nach' : 'vor'} dem Terminende`}${rule.anchorEnd ? ` (ganztägige Termine ${rule.anchorEnd} Uhr)` : ''}`;
    const merge =
        (rule.mergeGapMin ?? 0) > 0
            ? ` Fenster mit Lücke bis ${dur(rule.mergeGapMin!)} werden verbunden.`
            : ' Überlappende und nahtlose Fenster werden verbunden.';
    return `Gilt für Termine im Kalender ${cals}${cond}. Das Fenster beginnt ${startPart} und endet ${endPart}.${merge}`;
}

/** Vorlagen: fertig ausgefuellte Regeln (siehe Konzept 5.3), nichts Magisches. */
export function templates(): {
    id: string;
    name: string;
    rule: Partial<Rule>;
}[] {
    return [
        { id: 'all', name: 'Alle Termine', rule: { condition: undefined } },
        {
            id: 'allday',
            name: 'Nur ganztägige Termine',
            rule: { condition: { field: 'allDay', operator: 'is', value: true } },
        },
        {
            id: 'title',
            name: 'Titel enthält …',
            rule: {
                condition: { field: 'summary', operator: 'contains', value: '' },
            },
        },
        {
            id: 'stay',
            name: 'Belegung mit Anreise-/Abreisezeit',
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
