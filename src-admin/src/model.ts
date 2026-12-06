/** Bedingungsmodell (gleiches JSON wie src/lib/rules.ts im Adapter) und Feldkatalog des Baukastens. */
export type Cond =
    | { op: 'and' | 'or'; items: Cond[] }
    | { op: 'not'; item: Cond }
    | { field: string; operator: string; value?: unknown; ignoreCase?: boolean };

export interface RuleRow {
    enabled: boolean;
    id: string;
    name: string;
    condition: string; // Textsyntax (oder JSON) wie in native.rules
    leadMin: number;
    trailMin: number;
    anchorStart: string;
    anchorEnd: string;
    mergeGapMin: number;
    outputTitle: boolean;
}

export type Kind = 'text' | 'bool' | 'number' | 'date';

export interface FieldDef {
    id: string;
    de: string;
    en: string;
    kind: Kind;
    hint?: string;
}

export const FIELDS: FieldDef[] = [
    { id: 'summary', de: 'Titel', en: 'Title', kind: 'text' },
    { id: 'description', de: 'Beschreibung', en: 'Description', kind: 'text' },
    { id: 'location', de: 'Ort', en: 'Location', kind: 'text' },
    { id: 'categories', de: 'Kategorien', en: 'Categories', kind: 'text' },
    { id: 'organizer', de: 'Organisator', en: 'Organizer', kind: 'text' },
    { id: 'status', de: 'Status', en: 'Status', kind: 'text' },
    { id: 'uid', de: 'UID', en: 'UID', kind: 'text' },
    { id: 'transparency', de: 'Transparenz', en: 'Transparency', kind: 'text' },
    { id: 'allDay', de: 'ganztägig', en: 'all-day', kind: 'bool' },
    { id: 'recurring', de: 'wiederkehrend', en: 'recurring', kind: 'bool' },
    { id: 'duration', de: 'Dauer (min)', en: 'Duration (min)', kind: 'number', hint: 'Minuten' },
    { id: 'startWeekday', de: 'Beginn-Wochentag', en: 'Start weekday', kind: 'number', hint: '1 = Mo … 7 = So' },
    { id: 'startTime', de: 'Beginn-Uhrzeit', en: 'Start time', kind: 'number', hint: 'Minuten seit 00:00' },
    { id: 'startMonth', de: 'Beginn-Monat', en: 'Start month', kind: 'number', hint: '1 … 12; „10 bis 4“ läuft über den Jahreswechsel' },
    { id: 'startDate', de: 'Beginn-Datum', en: 'Start date', kind: 'date', hint: 'JJJJ-MM-TT' },
];

export const TEXT_OPS: [string, string, string][] = [
    ['contains', 'enthält', 'contains'],
    ['equals', 'ist', 'is'],
    ['startsWith', 'beginnt mit', 'starts with'],
    ['endsWith', 'endet mit', 'ends with'],
    ['regex', 'passt auf (Regex)', 'matches (regex)'],
    ['in', 'ist eines von (Komma)', 'is one of (comma)'],
    ['empty', 'ist leer', 'is empty'],
    ['notEmpty', 'ist nicht leer', 'is not empty'],
];
export const NUM_OPS: [string, string, string][] = [
    ['gt', 'größer als', 'greater than'],
    ['lt', 'kleiner als', 'less than'],
    ['between', 'zwischen', 'between'],
    ['in', 'ist eines von (Komma)', 'is one of (comma)'],
];
export const DATE_OPS: [string, string, string][] = [
    ['gt', 'nach', 'after'],
    ['lt', 'vor', 'before'],
    ['between', 'zwischen', 'between'],
];

export const fieldDef = (id: string): FieldDef => FIELDS.find(f => f.id === id) ?? FIELDS[0];

export function newLeaf(field = 'summary'): Cond {
    const k = fieldDef(field).kind;
    if (k === 'bool') {
        return { field, operator: 'is', value: true };
    }
    if (k === 'number') {
        return { field, operator: 'gt', value: 0 };
    }
    if (k === 'date') {
        return { field, operator: 'gt', value: '' };
    }
    return { field, operator: 'contains', value: '' };
}

export function emptyRule(): RuleRow {
    return {
        enabled: true, id: '', name: '', condition: '', leadMin: 0, trailMin: 0,
        anchorStart: '', anchorEnd: '', mergeGapMin: 0, outputTitle: false,
    };
}

/** Vorlagen (spiegeln src/lib/preview.ts templates(); Text statt Baum). */
export const TEMPLATES: { id: string; de: string; en: string; descDe: string; descEn: string; rule: Partial<RuleRow> }[] = [
    { id: 'all', de: 'Alle Termine', en: 'All events', descDe: 'Entfernt die Bedingung', descEn: 'Removes the condition', rule: { condition: '' } },
    { id: 'allday', de: 'Nur ganztägige Termine', en: 'All-day events only', descDe: 'Bedingung: ganztägig', descEn: 'Condition: all-day', rule: { condition: 'ganztägig' } },
    { id: 'title', de: 'Titel enthält …', en: 'Title contains …', descDe: 'Bedingung: Titel enthält "" (Wert eintragen)', descEn: 'Condition: title contains "" (fill in value)', rule: { condition: 'titel enthält ""' } },
    {
        id: 'stay', de: 'Belegung mit Anreise-/Abreisezeit', en: 'Stay with arrival/departure time',
        descDe: 'Ganztägig, nicht storniert; Vorlauf 360 min, Anker 14:00 / 10:00', descEn: 'All-day, not cancelled; lead 360 min, anchors 14:00 / 10:00',
        rule: { condition: 'ganztägig und nicht status ist "CANCELLED"', leadMin: 360, anchorStart: '14:00', anchorEnd: '10:00' },
    },
];
