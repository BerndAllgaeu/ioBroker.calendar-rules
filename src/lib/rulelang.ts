import type { Condition, TextOp } from './rules.ts';

/**
 * Textsyntax fuer Bedingungen, englisch oder deutsch, z. B.
 *   title contains "Eigen" and not all-day
 *   titel enthält "Eigen" und nicht ganztägig
 * Dasselbe JSON-Modell wie der Baukasten: parseCondition(printCondition(c, lang)) ergibt c.
 * Der Parser kennt intern nur die englischen Schluesselwoerter; deutsche werden beim Zerlegen uebersetzt.
 */

export type Lang = 'en' | 'de';

export class RuleSyntaxError extends Error {
    pos: number;
    constructor(message: string, pos: number) {
        super(message);
        this.pos = pos;
    }
}

const TEXT_FIELDS: Record<string, string> = {
    title: 'summary',
    description: 'description',
    location: 'location',
    categories: 'categories',
    organizer: 'organizer',
    status: 'status',
    uid: 'uid',
    transparency: 'transparency',
};
const NUM_FIELDS: Record<string, string> = {
    duration: 'duration',
    'start-weekday': 'startWeekday',
    'start-time': 'startTime',
    'start-month': 'startMonth',
};
const BOOL_FIELDS: Record<string, string> = {
    'all-day': 'allDay',
    recurring: 'recurring',
};
const DATE_FIELD = 'start-date';
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** Deutsche Schluesselwoerter, Index = englische Entsprechung (Ausgabesprache "de"). */
const GERMAN: Record<string, string> = {
    title: 'titel',
    description: 'beschreibung',
    location: 'ort',
    categories: 'kategorien',
    organizer: 'organisator',
    transparency: 'transparenz',
    duration: 'dauer',
    'start-weekday': 'beginn-wochentag',
    'start-time': 'beginn-uhrzeit',
    'start-month': 'beginn-monat',
    'start-date': 'beginn-datum',
    'all-day': 'ganztägig',
    recurring: 'wiederkehrend',
    and: 'und',
    or: 'oder',
    not: 'nicht',
    is: 'ist',
    empty: 'leer',
    contains: 'enthält',
    starts: 'beginnt',
    ends: 'endet',
    matches: 'passt auf',
    with: 'mit',
    between: 'zwischen',
    exact: 'genau',
    mon: 'mo',
    tue: 'di',
    wed: 'mi',
    thu: 'do',
    fri: 'fr',
    sat: 'sa',
    sun: 'so',
};

const ALIASES: Record<string, string> = {
    ...Object.fromEntries(Object.entries(GERMAN).map(([en, de]) => [de.split(' ')[0], en])),
    enthaelt: 'contains',
    ganztaegig: 'all-day',
    allday: 'all-day',
};

type Tok = {
    t: 'word' | 'str' | 'num' | 'time' | 'date' | 'sym';
    v: string;
    /** wie getippt, fuer Fehlermeldungen */
    raw: string;
    pos: number;
};

function tokenize(src: string): Tok[] {
    const out: Tok[] = [];
    let i = 0;
    while (i < src.length) {
        const c = src[i];
        if (/\s/.test(c)) {
            i++;
            continue;
        }
        if (c === '"') {
            let s = '';
            let j = i + 1;
            for (; j < src.length && src[j] !== '"'; j++) {
                if (src[j] === '\\' && j + 1 < src.length) {
                    j++;
                }
                s += src[j];
            }
            if (j >= src.length) {
                throw new RuleSyntaxError('Unterminated quote', i);
            }
            out.push({ t: 'str', v: s, raw: s, pos: i });
            i = j + 1;
            continue;
        }
        if ('(),<>'.includes(c)) {
            out.push({ t: 'sym', v: c, raw: c, pos: i });
            i++;
            continue;
        }
        const m = /^[\p{L}\p{N}_:-]+/u.exec(src.slice(i));
        if (!m) {
            throw new RuleSyntaxError(`Unexpected character "${c}"`, i);
        }
        const w = m[0];
        let t: Tok['t'] = 'word';
        if (/^-?\d+$/.test(w)) {
            t = 'num';
        } else if (/^\d{1,2}:\d{2}$/.test(w)) {
            t = 'time';
        } else if (/^\d{4}-\d{2}-\d{2}$/.test(w)) {
            t = 'date';
        }
        const lower = w.toLowerCase();
        out.push({ t, v: t === 'word' ? (ALIASES[lower] ?? lower) : w, raw: w, pos: i });
        i += w.length;
    }
    return out;
}

class Parser {
    private p = 0;
    private toks: Tok[];
    private len: number;
    constructor(toks: Tok[], len: number) {
        this.toks = toks;
        this.len = len;
    }

    private peek(): Tok | undefined {
        return this.toks[this.p];
    }
    private pos(): number {
        return this.peek()?.pos ?? this.len;
    }
    private isWord(v: string): boolean {
        const t = this.peek();
        return !!t && t.t === 'word' && t.v === v;
    }
    private isSym(v: string): boolean {
        const t = this.peek();
        return !!t && t.t === 'sym' && t.v === v;
    }
    private fail(msg: string): never {
        throw new RuleSyntaxError(msg, this.pos());
    }
    private eatWord(v: string): void {
        if (!this.isWord(v)) {
            this.fail(`"${v}" expected`);
        }
        this.p++;
    }
    private eatSym(v: string): void {
        if (!this.isSym(v)) {
            this.fail(`"${v}" expected`);
        }
        this.p++;
    }

    parse(): Condition {
        const c = this.or();
        if (this.peek()) {
            this.fail(`Unexpected "${this.peek()!.raw}"`);
        }
        return c;
    }

    private or(): Condition {
        const items = [this.and()];
        while (this.isWord('or')) {
            this.p++;
            items.push(this.and());
        }
        return items.length === 1 ? items[0] : { op: 'or', items };
    }

    private and(): Condition {
        const items = [this.not()];
        while (this.isWord('and')) {
            this.p++;
            items.push(this.not());
        }
        return items.length === 1 ? items[0] : { op: 'and', items };
    }

    private not(): Condition {
        if (this.isWord('not')) {
            this.p++;
            return { op: 'not', item: this.not() };
        }
        return this.atom();
    }

    private atom(): Condition {
        if (this.isSym('(')) {
            this.p++;
            const c = this.or();
            this.eatSym(')');
            return c;
        }
        const t = this.peek();
        if (!t) {
            this.fail('Condition expected');
        }
        if (t.t !== 'word') {
            this.fail(`Field name expected, found "${t.raw}"`);
        }
        if (t.v in BOOL_FIELDS) {
            this.p++;
            return {
                field: BOOL_FIELDS[t.v],
                operator: 'is',
                value: true,
            } as Condition;
        }
        if (t.v in TEXT_FIELDS) {
            return this.text();
        }
        if (t.v in NUM_FIELDS) {
            return this.num();
        }
        if (t.v === DATE_FIELD) {
            return this.date();
        }
        this.fail(`Unknown field "${t.raw}"`);
    }

    private str(): string {
        const t = this.peek();
        if (!t || t.t !== 'str') {
            this.fail('Quoted text expected');
        }
        this.p++;
        return t.v;
    }

    private strList(): string[] {
        this.eatSym('(');
        const l = [this.str()];
        while (this.isSym(',')) {
            this.p++;
            l.push(this.str());
        }
        this.eatSym(')');
        return l;
    }

    private text(): Condition {
        const field = TEXT_FIELDS[this.peek()!.v];
        this.p++;
        let operator: TextOp;
        let value: string | string[] | undefined;
        if (this.isWord('is')) {
            this.p++;
            if (this.isWord('not')) {
                this.p++;
                this.eatWord('empty');
                return { field, operator: 'notEmpty' } as Condition;
            }
            if (this.isWord('empty')) {
                this.p++;
                return { field, operator: 'empty' } as Condition;
            }
            operator = 'equals';
            value = this.str();
        } else if (this.isWord('contains')) {
            this.p++;
            operator = 'contains';
            value = this.str();
        } else if (this.isWord('starts')) {
            this.p++;
            this.eatWord('with');
            operator = 'startsWith';
            value = this.str();
        } else if (this.isWord('ends')) {
            this.p++;
            this.eatWord('with');
            operator = 'endsWith';
            value = this.str();
        } else if (this.isWord('matches')) {
            this.p++;
            if (this.isWord('auf')) {
                this.p++; // deutsch: "passt auf"
            }
            operator = 'regex';
            value = this.str();
            try {
                new RegExp(value, 'u');
            } catch (e) {
                this.fail(`Invalid regular expression: ${(e as Error).message}`);
            }
        } else if (this.isWord('in')) {
            this.p++;
            operator = 'in';
            value = this.strList();
        } else {
            this.fail('Operator expected (is, contains, starts with, ends with, matches, in)');
        }
        const cond = { field, operator, value } as {
            ignoreCase?: boolean;
        } & Condition;
        if (this.isWord('exact')) {
            this.p++;
            cond.ignoreCase = false;
        }
        return cond;
    }

    private numberValue(field: string): number {
        const t = this.peek();
        if (!t) {
            this.fail('Value expected');
        }
        if (field === 'startTime') {
            if (t.t !== 'time') {
                this.fail('Time HH:MM expected');
            }
            this.p++;
            const [h, m] = t.v.split(':').map(Number);
            if (h > 23 || m > 59) {
                throw new RuleSyntaxError(`Invalid time "${t.v}"`, t.pos);
            }
            return h * 60 + m;
        }
        if (field === 'startWeekday') {
            if (t.t === 'word' && WEEKDAYS.includes(t.v)) {
                this.p++;
                return WEEKDAYS.indexOf(t.v) + 1;
            }
            this.fail('Weekday expected (mon, tue, wed, thu, fri, sat, sun)');
        }
        if (t.t !== 'num') {
            this.fail('Number expected');
        }
        this.p++;
        let n = Number(t.v);
        if (field === 'duration') {
            const u = this.peek();
            if (u && u.t === 'word' && ['min', 'h', 'd'].includes(u.v)) {
                this.p++;
                n *= u.v === 'h' ? 60 : u.v === 'd' ? 1440 : 1;
            }
        }
        if (field === 'startMonth' && (n < 1 || n > 12)) {
            throw new RuleSyntaxError('Month must be 1 to 12', t.pos);
        }
        return n;
    }

    private num(): Condition {
        const field = NUM_FIELDS[this.peek()!.v];
        this.p++;
        if (this.isSym('>') || this.isSym('<')) {
            const operator = this.peek()!.v === '>' ? 'gt' : 'lt';
            this.p++;
            return { field, operator, value: this.numberValue(field) } as Condition;
        }
        if (this.isWord('between')) {
            this.p++;
            const a = this.numberValue(field);
            this.eatWord('and');
            return {
                field,
                operator: 'between',
                value: [a, this.numberValue(field)],
            } as Condition;
        }
        if (this.isWord('in')) {
            this.p++;
            this.eatSym('(');
            const l = [this.numberValue(field)];
            while (this.isSym(',')) {
                this.p++;
                l.push(this.numberValue(field));
            }
            this.eatSym(')');
            return { field, operator: 'in', value: l } as Condition;
        }
        if (this.isWord('is')) {
            this.p++;
            return {
                field,
                operator: 'in',
                value: [this.numberValue(field)],
            } as Condition;
        }
        return this.fail('Operator expected (>, <, between … and …, in, is)');
    }

    private dateValue(): string {
        const t = this.peek();
        if (!t || t.t !== 'date') {
            this.fail('Date YYYY-MM-DD expected');
        }
        this.p++;
        return t.v;
    }

    private date(): Condition {
        this.p++;
        if (this.isSym('>') || this.isSym('<')) {
            const operator = this.peek()!.v === '>' ? 'gt' : 'lt';
            this.p++;
            return { field: 'startDate', operator, value: this.dateValue() };
        }
        if (this.isWord('between')) {
            this.p++;
            const a = this.dateValue();
            this.eatWord('and');
            return {
                field: 'startDate',
                operator: 'between',
                value: [a, this.dateValue()],
            };
        }
        return this.fail('Operator expected (>, <, between … and …)');
    }
}

export function parseCondition(text: string): Condition | undefined {
    if (!text.trim()) {
        return undefined;
    }
    return new Parser(tokenize(text), text.length).parse();
}

/* ---------- Ausgabe ---------- */

const rev = (m: Record<string, string>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [v, k]));
const TEXT_REV = rev(TEXT_FIELDS);
const NUM_REV = rev(NUM_FIELDS);
const BOOL_REV = rev(BOOL_FIELDS);

const q = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const hhmm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

export function printCondition(
    c: Condition | undefined,
    lang: Lang = 'en',
    parent: 'or' | 'and' | 'not' | null = null,
): string {
    if (!c) {
        return '';
    }
    const w = (en: string): string => (lang === 'de' ? (GERMAN[en] ?? en) : en);
    if ('items' in c) {
        const s = c.items.map(i => printCondition(i, lang, c.op)).join(` ${w(c.op)} `);
        return (parent === 'and' && c.op === 'or') || parent === 'not' ? `(${s})` : s;
    }
    if ('item' in c) {
        return `${w('not')} ${printCondition(c.item, lang, 'not')}`;
    }
    const f = c.field as string;
    if (f in BOOL_REV) {
        const name = w(BOOL_REV[f]);
        return (c as { value: boolean }).value ? name : `${w('not')} ${name}`;
    }
    const between = (name: string, a: string, b: string): string => `${name} ${w('between')} ${a} ${w('and')} ${b}`;
    if (f === 'startDate') {
        const v = c.value as string | string[];
        if (c.operator === 'between') {
            return between(w(DATE_FIELD), (v as string[])[0], (v as string[])[1] ?? (v as string[])[0]);
        }
        return `${w(DATE_FIELD)} ${c.operator === 'gt' ? '>' : '<'} ${Array.isArray(v) ? v[0] : v}`;
    }
    if (f in NUM_REV) {
        const name = w(NUM_REV[f]);
        const v = Array.isArray(c.value) ? (c.value as number[]) : [c.value as number];
        const num = (n: number): string => {
            if (f === 'startTime') {
                return hhmm(n);
            }
            return f === 'startWeekday' && WEEKDAYS[n - 1] ? w(WEEKDAYS[n - 1]) : String(n);
        };
        if (c.operator === 'gt') {
            return `${name} > ${num(v[0])}`;
        }
        if (c.operator === 'lt') {
            return `${name} < ${num(v[0])}`;
        }
        if (c.operator === 'between') {
            return between(name, num(v[0]), num(v[1] ?? v[0]));
        }
        return `${name} in (${v.map(num).join(', ')})`;
    }
    const name = w(TEXT_REV[f]);
    const op = c.operator as TextOp;
    const val = (c as { value?: string | string[] }).value;
    const exact = (c as { ignoreCase?: boolean }).ignoreCase === false ? ` ${w('exact')}` : '';
    const one = Array.isArray(val) ? val[0] : (val ?? '');
    switch (op) {
        case 'empty':
            return `${name} ${w('is')} ${w('empty')}`;
        case 'notEmpty':
            return `${name} ${w('is')} ${w('not')} ${w('empty')}`;
        case 'equals':
            return `${name} ${w('is')} ${q(one)}${exact}`;
        case 'contains':
            return `${name} ${w('contains')} ${q(one)}${exact}`;
        case 'startsWith':
            return `${name} ${w('starts')} ${w('with')} ${q(one)}${exact}`;
        case 'endsWith':
            return `${name} ${w('ends')} ${w('with')} ${q(one)}${exact}`;
        case 'regex':
            return `${name} ${w('matches')} ${q(one)}${exact}`;
        case 'in':
            return `${name} in (${(Array.isArray(val) ? val : [one]).map(q).join(', ')})${exact}`;
    }
}
