import type { CalEvent } from './types.ts';

const MIN = 60000;
const DAY = 86400000;

/* ---------- Modell ---------- */

export type TextField =
    'summary' | 'description' | 'location' | 'categories' | 'organizer' | 'status' | 'uid' | 'transparency';
export type BoolField = 'allDay' | 'recurring';
export type NumField = 'duration' | 'startWeekday' | 'startTime' | 'startMonth';
export type DateField = 'startDate';

export type TextOp = 'contains' | 'equals' | 'startsWith' | 'endsWith' | 'regex' | 'in' | 'empty' | 'notEmpty';

export type Condition =
    | { op: 'and' | 'or'; items: Condition[] }
    | { op: 'not'; item: Condition }
    | {
          field: TextField;
          operator: TextOp;
          value?: string | string[];
          ignoreCase?: boolean;
      }
    | { field: BoolField; operator: 'is'; value: boolean }
    /** duration: Minuten; startWeekday: 1 (Mo) bis 7 (So); startTime: Minuten seit Mitternacht; startMonth: 1 bis 12 */
    | {
          field: NumField;
          operator: 'gt' | 'lt' | 'between' | 'in';
          value: number | number[];
      }
    /** startDate: ISO-Datum JJJJ-MM-TT (lokal), between inklusive */
    | {
          field: DateField;
          operator: 'gt' | 'lt' | 'between';
          value: string | string[];
      };

export interface Rule {
    id: string;
    name: string;
    enabled?: boolean;
    condition?: Condition;
    leadMin?: number;
    trailMin?: number;
    /** "HH:MM": Uhrzeit, auf die der Beginn ganztaegiger Termine gelegt wird */
    anchorStart?: string;
    anchorEnd?: string;
    /** Fenster mit Luecke <= Wert (Minuten) werden verbunden; Standard 0 = ueberlappend oder nahtlos */
    mergeGapMin?: number;
    outputTitle?: boolean;
}

export type Phase = 'none' | 'lead' | 'event' | 'trail';

export type SourceEvent = CalEvent;

export interface Window {
    /** Fenster inkl. Vor-/Nachlauf */
    start: number;
    end: number;
    /** zugehoeriger Termin ohne Vor-/Nachlauf (nach Anker) */
    eventStart: number;
    eventEnd: number;
    title: string;
    uid: string;
}

export interface MergedWindow extends Window {
    parts: Window[];
}

/* ---------- Validierung ---------- */

const ID_RE = /^[A-Za-z0-9_-]+$/;
const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** Fehler je Regel (gleiche Reihenfolge wie `rules`); eine Regel mit leerer Liste ist verwendbar. */
export function checkRules(rules: Rule[]): string[][] {
    const seen = new Set<string>();
    return rules.map(r => {
        const errors: string[] = [];
        const tag = `Rule "${r.id || r.name || '?'}"`;
        const id = typeof r.id === 'string' ? r.id : '';
        if (!ID_RE.test(id)) {
            errors.push(`${tag}: ID missing or contains invalid characters`);
        } else if (seen.has(id.toLowerCase())) {
            errors.push(`${tag}: duplicate ID (upper/lower case is ignored)`);
        }
        seen.add(id.toLowerCase());
        if (typeof r.name !== 'string' || !r.name.trim()) {
            errors.push(`${tag}: name missing`);
        }
        for (const a of [r.anchorStart, r.anchorEnd]) {
            if (a && !TIME_RE.test(a)) {
                errors.push(`${tag}: anchor "${a}" is not a time (HH:MM)`);
            }
        }
        if (r.condition) {
            validateCondition(r.condition, tag, errors);
        }
        return errors;
    });
}

export function validateRules(rules: Rule[]): string[] {
    return checkRules(rules).flat();
}

const TEXT_FIELDS: string[] = [
    'summary',
    'description',
    'location',
    'categories',
    'organizer',
    'status',
    'uid',
    'transparency',
] satisfies TextField[];
const OTHER_FIELDS: string[] = [
    'allDay',
    'recurring',
    'duration',
    'startWeekday',
    'startTime',
    'startMonth',
    'startDate',
] satisfies (BoolField | NumField | DateField)[];
const TEXT_OPS: string[] = [
    'contains',
    'equals',
    'startsWith',
    'endsWith',
    'regex',
    'in',
    'empty',
    'notEmpty',
] satisfies TextOp[];

/** Weist alles ab, was die Auswertung zum Absturz braechte (Bedingungen koennen als beliebiges JSON kommen). */
function validateCondition(c: Condition, tag: string, errors: string[]): void {
    if (!c || typeof c !== 'object') {
        errors.push(`${tag}: invalid condition`);
    } else if ('items' in c) {
        if ((c.op !== 'and' && c.op !== 'or') || !Array.isArray(c.items)) {
            errors.push(`${tag}: invalid AND/OR group`);
        } else if (!c.items.length) {
            errors.push(`${tag}: empty ${c.op.toUpperCase()} group`);
        } else {
            c.items.forEach(i => validateCondition(i, tag, errors));
        }
    } else if ('item' in c) {
        validateCondition(c.item, tag, errors);
    } else if (TEXT_FIELDS.includes(c.field)) {
        validateText(c as { operator: string; value?: string | string[] }, tag, errors);
    } else if (!OTHER_FIELDS.includes(c.field)) {
        errors.push(`${tag}: unknown field "${String(c.field)}"`);
    }
}

function validateText(c: { operator: string; value?: string | string[] }, tag: string, errors: string[]): void {
    if (!TEXT_OPS.includes(c.operator)) {
        errors.push(`${tag}: unknown operator "${String(c.operator)}"`);
        return;
    }
    if (c.operator === 'empty' || c.operator === 'notEmpty') {
        return;
    }
    if (Array.isArray(c.value) && c.value.some(x => typeof x !== 'string')) {
        errors.push(`${tag}: list values must be text`);
        return;
    }
    if (c.operator === 'regex') {
        for (const x of textList(c.value)) {
            try {
                // gleiche Flags wie bei der Auswertung: mit "u" ist mehr verboten (z. B. "\\-" oder "a{")
                new RegExp(x, 'u');
            } catch (e) {
                errors.push(`${tag}: invalid regular expression "${x}": ${(e as Error).message}`);
            }
        }
    }
}

function textList(value: string | string[] | undefined): string[] {
    return Array.isArray(value) ? value : [String(value ?? '')];
}

/* ---------- Bedingungen ---------- */

function norm(s: string, ic: boolean): string {
    return ic ? s.toLocaleLowerCase('de') : s;
}

function localDate(ms: number): string {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function textValues(e: SourceEvent, f: TextField): string[] {
    switch (f) {
        case 'categories':
            return e.categories;
        default:
            return [e[f]];
    }
}

function matchText(vals: string[], op: TextOp, value: string | string[] | undefined, ignoreCase: boolean): boolean {
    if (op === 'empty') {
        return vals.every(v => v === '');
    }
    if (op === 'notEmpty') {
        return vals.some(v => v !== '');
    }
    const list = textList(value);
    const probe = (v: string): boolean => {
        const s = norm(v, ignoreCase);
        switch (op) {
            case 'contains':
                return list.some(x => s.includes(norm(x, ignoreCase)));
            case 'equals':
            case 'in':
                return list.some(x => s === norm(x, ignoreCase));
            case 'startsWith':
                return list.some(x => s.startsWith(norm(x, ignoreCase)));
            case 'endsWith':
                return list.some(x => s.endsWith(norm(x, ignoreCase)));
            case 'regex':
                return list.some(x => new RegExp(x, ignoreCase ? 'iu' : 'u').test(v));
            default:
                return false;
        }
    };
    return vals.some(probe);
}

/** `cyclic`: zwischen a und b mit a > b laeuft ueber den Jahres-/Wochen-/Tagesumbruch (z. B. Monat 10 bis 4). */
function matchNumber(n: number, op: 'gt' | 'lt' | 'between' | 'in', value: number | number[], cyclic = false): boolean {
    const arr = Array.isArray(value) ? value : [value];
    switch (op) {
        case 'gt':
            return n > arr[0];
        case 'lt':
            return n < arr[0];
        case 'in':
            return arr.includes(n);
        case 'between': {
            const a = arr[0];
            const b = arr[1] ?? arr[0];
            if (a <= b) {
                return n >= a && n <= b;
            }
            return cyclic ? n >= a || n <= b : n >= b && n <= a;
        }
    }
}

/** Zahlenfeld des Termins in lokaler Zeit (Prozess-Zeitzone). */
function numericField(e: SourceEvent, f: NumField): number {
    const d = new Date(e.start);
    switch (f) {
        case 'duration':
            return Math.round((e.end - e.start) / MIN);
        case 'startWeekday':
            return d.getDay() === 0 ? 7 : d.getDay();
        case 'startTime':
            return d.getHours() * 60 + d.getMinutes();
        case 'startMonth':
            return d.getMonth() + 1;
    }
}

export function matches(c: Condition | undefined, e: SourceEvent): boolean {
    if (!c) {
        return true;
    }
    if ('items' in c) {
        return c.op === 'and' ? c.items.every(i => matches(i, e)) : c.items.some(i => matches(i, e));
    }
    if ('item' in c) {
        return !matches(c.item, e);
    }
    switch (c.field) {
        case 'allDay':
            return e.allDay === c.value;
        case 'recurring':
            return e.recurring === c.value;
        case 'duration':
        case 'startWeekday':
        case 'startTime':
        case 'startMonth':
            return matchNumber(numericField(e, c.field), c.operator, c.value, c.field !== 'duration');
        case 'startDate': {
            const d = localDate(e.start);
            const v = Array.isArray(c.value) ? c.value : [c.value];
            if (c.operator === 'gt') {
                return d > v[0];
            }
            if (c.operator === 'lt') {
                return d < v[0];
            }
            return d >= v[0] && d <= (v[1] ?? v[0]);
        }
        default:
            return matchText(
                textValues(e, c.field),
                c.operator,
                c.value,
                (c as { ignoreCase?: boolean }).ignoreCase !== false,
            );
    }
}

/* ---------- Fenster ---------- */

/** Lokaler Mitternacht des Tages von `ms` plus `hhmm`. DST-sicher ueber Kalenderfelder. */
function atLocalTime(ms: number, hhmm: string): number {
    const m = TIME_RE.exec(hhmm);
    if (!m) {
        return ms;
    }
    const d = new Date(ms);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), Number(m[1]), Number(m[2])).getTime();
}

export function windowOf(rule: Rule, e: SourceEvent): Window | null {
    const evStart = e.allDay && rule.anchorStart ? atLocalTime(e.start, rule.anchorStart) : e.start;
    const evEnd = e.allDay && rule.anchorEnd ? atLocalTime(e.end, rule.anchorEnd) : e.end;
    const start = evStart - (rule.leadMin ?? 0) * MIN;
    const end = evEnd + (rule.trailMin ?? 0) * MIN;
    if (!(end > start)) {
        return null;
    }
    return {
        start,
        end,
        eventStart: evStart,
        eventEnd: Math.max(evEnd, evStart),
        title: e.summary,
        uid: e.uid,
    };
}

export function mergeWindows(list: Window[], gapMin: number): MergedWindow[] {
    const sorted = [...list].sort((a, b) => a.start - b.start || a.end - b.end);
    const out: MergedWindow[] = [];
    for (const w of sorted) {
        const last = out[out.length - 1];
        if (last && w.start - last.end <= gapMin * MIN) {
            last.parts.push(w);
            if (w.end > last.end) {
                last.end = w.end;
            }
        } else {
            out.push({ ...w, parts: [w] });
        }
    }
    return out;
}

export function phaseAt(w: Window, t: number): Phase {
    if (t < w.start || t >= w.end) {
        return 'none';
    }
    if (t < w.eventStart) {
        return 'lead';
    }
    if (t < w.eventEnd) {
        return 'event';
    }
    return 'trail';
}

const PRIORITY: Phase[] = ['event', 'lead', 'trail'];

/** Phase eines zusammengefassten Fensters: Termin vor Vorlauf vor Nachlauf; liefert den bestimmenden Teil. */
function phaseOfMerged(m: MergedWindow, t: number): { phase: Phase; part: Window } {
    let best: { phase: Phase; part: Window } | null = null;
    for (const p of m.parts) {
        const ph = phaseAt(p, t);
        if (ph === 'none') {
            continue;
        }
        if (!best || PRIORITY.indexOf(ph) < PRIORITY.indexOf(best.phase)) {
            best = { phase: ph, part: p };
        }
    }
    return best ?? { phase: 'none', part: m.parts[0] };
}

/* ---------- Auswertung ---------- */

export interface ListEntry {
    title?: string;
    start: string;
    end: string;
    eventStart: string;
    eventEnd: string;
    phase: Phase;
}

export interface RuleResult {
    id: string;
    name: string;
    active: boolean;
    phase: Phase;
    /** aktuelles bzw. naechstes Fenster; null wenn keines */
    start: number | null;
    end: number | null;
    eventStart: number | null;
    eventEnd: number | null;
    title: string;
    nextStart: number | null;
    nextEnd: number | null;
    previousEnd: number | null;
    count: number;
    list: ListEntry[];
    /** naechste Grenze (Fenster- oder Phasenwechsel) nach `now`, null wenn keine */
    nextBoundary: number | null;
}

export interface EvalOptions {
    /** Fenster, die in [now, now + listDays] liegen, kommen in `list` (Standard 14) */
    listDays?: number;
}

export function windowsFor(rule: Rule, events: SourceEvent[]): MergedWindow[] {
    const wins: Window[] = [];
    for (const e of events) {
        if (!matches(rule.condition, e)) {
            continue;
        }
        const w = windowOf(rule, e);
        if (w) {
            wins.push(w);
        }
    }
    return mergeWindows(wins, rule.mergeGapMin ?? 0);
}

export function evaluateRule(rule: Rule, events: SourceEvent[], now: number, opts: EvalOptions = {}): RuleResult {
    const wins = windowsFor(rule, events);
    const iso = (t: number) => new Date(t).toISOString();
    const current = wins.find(w => now >= w.start && now < w.end);
    const upcoming = wins.filter(w => w.start > now);
    const past = wins.filter(w => w.end <= now);
    const res: RuleResult = {
        id: rule.id,
        name: rule.name,
        active: false,
        phase: 'none',
        start: null,
        end: null,
        eventStart: null,
        eventEnd: null,
        title: '',
        nextStart: null,
        nextEnd: null,
        previousEnd: null,
        count: wins.length,
        list: [],
        nextBoundary: null,
    };
    let shown: MergedWindow | undefined;
    let next: MergedWindow | undefined = upcoming[0];
    if (current) {
        const { phase, part } = phaseOfMerged(current, now);
        res.active = true;
        res.phase = phase;
        shown = current;
        res.eventStart = part.eventStart;
        res.eventEnd = part.eventEnd;
        res.title = part.title;
    } else if (next) {
        shown = next;
        next = upcoming[1];
        res.eventStart = shown.parts[0].eventStart;
        res.eventEnd = shown.parts[0].eventEnd;
        res.title = shown.parts[0].title;
    }
    if (shown) {
        res.start = shown.start;
        res.end = shown.end;
    }
    if (next) {
        res.nextStart = next.start;
        res.nextEnd = next.end;
    }
    if (past.length) {
        res.previousEnd = Math.max(...past.map(w => w.end));
    }

    const bounds: number[] = [];
    for (const w of wins) {
        for (const t of [w.start, w.end, ...w.parts.flatMap(p => [p.start, p.eventStart, p.eventEnd, p.end])]) {
            if (t > now) {
                bounds.push(t);
            }
        }
    }
    res.nextBoundary = bounds.length ? Math.min(...bounds) : null;

    const horizon = now + (opts.listDays ?? 14) * DAY;
    for (const w of wins) {
        if (w.end <= now || w.start > horizon) {
            continue;
        }
        const first = w.parts[0];
        res.list.push({
            ...(rule.outputTitle ? { title: first.title } : {}),
            start: iso(w.start),
            end: iso(w.end),
            eventStart: iso(first.eventStart),
            eventEnd: iso(Math.max(...w.parts.map(p => p.eventEnd))),
            phase: phaseOfMerged(w, now).phase,
        });
    }
    return res;
}

export function evaluateAll(rules: Rule[], events: SourceEvent[], now: number, opts: EvalOptions = {}): RuleResult[] {
    return rules.filter(r => r.enabled !== false).map(r => evaluateRule(r, events, now, opts));
}
