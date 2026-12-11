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
    /** 'gap' = Lücken-Regel (freie Zeiten zwischen den Fenstern von `source`) */
    type: 'window' | 'gap';
    source: string;
    minLengthMin: number;
}

export type Kind = 'text' | 'bool' | 'number' | 'date';

export interface FieldDef {
    id: string;
    /** deutscher Text = Übersetzungsschlüssel */
    label: string;
    kind: Kind;
    hint?: string;
}

export const FIELDS: FieldDef[] = [
    { id: 'summary', label: 'Titel', kind: 'text' },
    { id: 'description', label: 'Beschreibung', kind: 'text' },
    { id: 'location', label: 'Ort', kind: 'text' },
    { id: 'categories', label: 'Kategorien', kind: 'text' },
    { id: 'organizer', label: 'Organisator', kind: 'text' },
    { id: 'status', label: 'Status', kind: 'text' },
    { id: 'uid', label: 'UID', kind: 'text' },
    { id: 'transparency', label: 'Transparenz', kind: 'text' },
    { id: 'allDay', label: 'ganztägig', kind: 'bool' },
    { id: 'recurring', label: 'wiederkehrend', kind: 'bool' },
    { id: 'duration', label: 'Dauer (min)', kind: 'number', hint: 'Minuten' },
    { id: 'startWeekday', label: 'Beginn-Wochentag', kind: 'number', hint: '1 = Mo … 7 = So' },
    { id: 'startTime', label: 'Beginn-Uhrzeit', kind: 'number', hint: 'Minuten seit 00:00' },
    {
        id: 'startMonth',
        label: 'Beginn-Monat',
        kind: 'number',
        hint: '1 … 12; „10 bis 4“ läuft über den Jahreswechsel',
    },
    { id: 'startDate', label: 'Beginn-Datum', kind: 'date', hint: 'JJJJ-MM-TT' },
];

export const TEXT_OPS: [string, string][] = [
    ['contains', 'enthält'],
    ['equals', 'ist'],
    ['startsWith', 'beginnt mit'],
    ['endsWith', 'endet mit'],
    ['regex', 'passt auf (Regex)'],
    ['in', 'ist eines von (Komma)'],
    ['empty', 'ist leer'],
    ['notEmpty', 'ist nicht leer'],
];
export const NUM_OPS: [string, string][] = [
    ['gt', 'größer als'],
    ['lt', 'kleiner als'],
    ['between', 'zwischen'],
    ['in', 'ist eines von (Komma)'],
];
export const DATE_OPS: [string, string][] = [
    ['gt', 'nach'],
    ['lt', 'vor'],
    ['between', 'zwischen'],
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
        enabled: true,
        id: '',
        name: '',
        condition: '',
        leadMin: 0,
        trailMin: 0,
        anchorStart: '',
        anchorEnd: '',
        mergeGapMin: 0,
        outputTitle: false,
        type: 'window',
        source: '',
        minLengthMin: 0,
    };
}

/** Vorlagen (spiegeln src/lib/preview.ts templates(); Text statt Baum). */
export const TEMPLATES: { id: string; name: string; desc: string; rule: Partial<RuleRow> }[] = [
    { id: 'all', name: 'Alle Termine', desc: 'Entfernt die Bedingung', rule: { condition: '' } },
    { id: 'allday', name: 'Nur ganztägige Termine', desc: 'Bedingung: ganztägig', rule: { condition: 'all-day' } },
    {
        id: 'title',
        name: 'Titel enthält …',
        desc: 'Bedingung: Titel enthält "" (Wert eintragen)',
        rule: { condition: 'title contains ""' },
    },
    {
        id: 'vacancy',
        name: 'Längerer Leerstand',
        desc: 'Lücken-Regel: freie Zeiten ab 52 h (Quellregel auswählen)',
        rule: { type: 'gap', source: '', minLengthMin: 3120 },
    },
    {
        id: 'stay',
        name: 'Belegung mit Anreise-/Abreisezeit',
        desc: 'Ganztägig, nicht storniert; Vorlauf 360 min, Anker 14:00 / 10:00',
        rule: {
            condition: 'all-day and not status is "CANCELLED"',
            leadMin: 360,
            anchorStart: '14:00',
            anchorEnd: '10:00',
        },
    },
];
