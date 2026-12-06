import type { Condition, TextOp } from './rules.ts';

/**
 * Textsyntax fuer Bedingungen (siehe docs/konzept.md 5.3), z. B.
 *   titel enthält "Eigen" und nicht ganztägig
 *   (kategorien in ("Gast", "Familie") oder ort ist leer) und beginn-monat zwischen 10 und 4
 * Dasselbe JSON-Modell wie der Baukasten: parseCondition(printCondition(c)) ergibt c.
 */

export class RuleSyntaxError extends Error {
    pos: number;
    constructor(message: string, pos: number) {
        super(message);
        this.pos = pos;
    }
}

const TEXT_FIELDS: Record<string, string> = {
    titel: 'summary',
    beschreibung: 'description',
    ort: 'location',
    kategorien: 'categories',
    organisator: 'organizer',
    status: 'status',
    uid: 'uid',
    transparenz: 'transparency',
};
const NUM_FIELDS: Record<string, string> = {
    dauer: 'duration',
    'beginn-wochentag': 'startWeekday',
    'beginn-uhrzeit': 'startTime',
    'beginn-monat': 'startMonth',
};
const BOOL_FIELDS: Record<string, string> = {
    ganztägig: 'allDay',
    wiederkehrend: 'recurring',
};
const DATE_FIELD = 'beginn-datum';
const WEEKDAYS = ['mo', 'di', 'mi', 'do', 'fr', 'sa', 'so'];

const ALIASES: Record<string, string> = {
    enthaelt: 'enthält',
    ganztaegig: 'ganztägig',
    passt: 'passt',
    gross: 'groß',
};

type Tok = {
    t: 'word' | 'str' | 'num' | 'time' | 'date' | 'sym';
    v: string;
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
                throw new RuleSyntaxError('Anführungszeichen nicht geschlossen', i);
            }
            out.push({ t: 'str', v: s, pos: i });
            i = j + 1;
            continue;
        }
        if ('(),<>'.includes(c)) {
            out.push({ t: 'sym', v: c, pos: i });
            i++;
            continue;
        }
        const m = /^[\p{L}\p{N}_:-]+/u.exec(src.slice(i));
        if (!m) {
            throw new RuleSyntaxError(`Unerwartetes Zeichen "${c}"`, i);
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
        out.push({ t, v: t === 'word' ? (ALIASES[lower] ?? lower) : w, pos: i });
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
            this.fail(`"${v}" erwartet`);
        }
        this.p++;
    }
    private eatSym(v: string): void {
        if (!this.isSym(v)) {
            this.fail(`"${v}" erwartet`);
        }
        this.p++;
    }

    parse(): Condition {
        const c = this.or();
        if (this.peek()) {
            this.fail(`Unerwartet "${this.peek()!.v}"`);
        }
        return c;
    }

    private or(): Condition {
        const items = [this.and()];
        while (this.isWord('oder')) {
            this.p++;
            items.push(this.and());
        }
        return items.length === 1 ? items[0] : { op: 'or', items };
    }

    private and(): Condition {
        const items = [this.not()];
        while (this.isWord('und')) {
            this.p++;
            items.push(this.not());
        }
        return items.length === 1 ? items[0] : { op: 'and', items };
    }

    private not(): Condition {
        if (this.isWord('nicht')) {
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
            this.fail('Bedingung erwartet');
        }
        if (t.t !== 'word') {
            this.fail(`Feldname erwartet, gefunden "${t.v}"`);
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
        this.fail(`Unbekanntes Feld "${t.v}"`);
    }

    private str(): string {
        const t = this.peek();
        if (!t || t.t !== 'str') {
            this.fail('Text in Anführungszeichen erwartet');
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
        if (this.isWord('ist')) {
            this.p++;
            if (this.isWord('nicht')) {
                this.p++;
                this.eatWord('leer');
                return { field, operator: 'notEmpty' } as Condition;
            }
            if (this.isWord('leer')) {
                this.p++;
                return { field, operator: 'empty' } as Condition;
            }
            operator = 'equals';
            value = this.str();
        } else if (this.isWord('enthält')) {
            this.p++;
            operator = 'contains';
            value = this.str();
        } else if (this.isWord('beginnt')) {
            this.p++;
            this.eatWord('mit');
            operator = 'startsWith';
            value = this.str();
        } else if (this.isWord('endet')) {
            this.p++;
            this.eatWord('mit');
            operator = 'endsWith';
            value = this.str();
        } else if (this.isWord('passt')) {
            this.p++;
            this.eatWord('auf');
            operator = 'regex';
            value = this.str();
            try {
                new RegExp(value, 'u');
            } catch (e) {
                this.fail(`Ungültiger regulärer Ausdruck: ${(e as Error).message}`);
            }
        } else if (this.isWord('in')) {
            this.p++;
            operator = 'in';
            value = this.strList();
        } else {
            this.fail('Operator erwartet (ist, enthält, beginnt mit, endet mit, passt auf, in)');
        }
        const cond = { field, operator, value } as {
            ignoreCase?: boolean;
        } & Condition;
        if (this.isWord('genau')) {
            this.p++;
            cond.ignoreCase = false;
        }
        return cond;
    }

    private numberValue(field: string): number {
        const t = this.peek();
        if (!t) {
            this.fail('Wert erwartet');
        }
        if (field === 'startTime') {
            if (t.t !== 'time') {
                this.fail('Uhrzeit HH:MM erwartet');
            }
            this.p++;
            const [h, m] = t.v.split(':').map(Number);
            if (h > 23 || m > 59) {
                throw new RuleSyntaxError(`Ungültige Uhrzeit "${t.v}"`, t.pos);
            }
            return h * 60 + m;
        }
        if (field === 'startWeekday') {
            if (t.t === 'word' && WEEKDAYS.includes(t.v)) {
                this.p++;
                return WEEKDAYS.indexOf(t.v) + 1;
            }
            this.fail('Wochentag erwartet (mo, di, mi, do, fr, sa, so)');
        }
        if (t.t !== 'num') {
            this.fail('Zahl erwartet');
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
            throw new RuleSyntaxError('Monat muss 1 bis 12 sein', t.pos);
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
        if (this.isWord('zwischen')) {
            this.p++;
            const a = this.numberValue(field);
            this.eatWord('und');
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
        if (this.isWord('ist')) {
            this.p++;
            return {
                field,
                operator: 'in',
                value: [this.numberValue(field)],
            } as Condition;
        }
        return this.fail('Operator erwartet (>, <, zwischen … und …, in, ist)');
    }

    private dateValue(): string {
        const t = this.peek();
        if (!t || t.t !== 'date') {
            this.fail('Datum JJJJ-MM-TT erwartet');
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
        if (this.isWord('zwischen')) {
            this.p++;
            const a = this.dateValue();
            this.eatWord('und');
            return {
                field: 'startDate',
                operator: 'between',
                value: [a, this.dateValue()],
            };
        }
        return this.fail('Operator erwartet (>, <, zwischen … und …)');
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

function numText(field: string, n: number): string {
    if (field === 'startTime') {
        return hhmm(n);
    }
    if (field === 'startWeekday') {
        return WEEKDAYS[n - 1] ?? String(n);
    }
    return String(n);
}

export function printCondition(c: Condition | undefined, parent: 'or' | 'and' | 'not' | null = null): string {
    if (!c) {
        return '';
    }
    if ('items' in c) {
        const s = c.items.map(i => printCondition(i, c.op)).join(c.op === 'and' ? ' und ' : ' oder ');
        return (parent === 'and' && c.op === 'or') || parent === 'not' ? `(${s})` : s;
    }
    if ('item' in c) {
        return `nicht ${printCondition(c.item, 'not')}`;
    }
    const f = c.field as string;
    if (f in BOOL_REV) {
        return (c as { value: boolean }).value ? BOOL_REV[f] : `nicht ${BOOL_REV[f]}`;
    }
    if (f === 'startDate') {
        const v = c.value as string | string[];
        if (c.operator === 'between') {
            return `${DATE_FIELD} zwischen ${(v as string[])[0]} und ${(v as string[])[1] ?? (v as string[])[0]}`;
        }
        return `${DATE_FIELD} ${c.operator === 'gt' ? '>' : '<'} ${Array.isArray(v) ? v[0] : v}`;
    }
    if (f in NUM_REV) {
        const name = NUM_REV[f];
        const v = Array.isArray(c.value) ? (c.value as number[]) : [c.value as number];
        if (c.operator === 'gt') {
            return `${name} > ${numText(f, v[0])}`;
        }
        if (c.operator === 'lt') {
            return `${name} < ${numText(f, v[0])}`;
        }
        if (c.operator === 'between') {
            return `${name} zwischen ${numText(f, v[0])} und ${numText(f, v[1] ?? v[0])}`;
        }
        return `${name} in (${v.map(x => numText(f, x)).join(', ')})`;
    }
    const name = TEXT_REV[f];
    const op = c.operator as TextOp;
    const val = (c as { value?: string | string[] }).value;
    const genau = (c as { ignoreCase?: boolean }).ignoreCase === false ? ' genau' : '';
    const one = Array.isArray(val) ? val[0] : (val ?? '');
    switch (op) {
        case 'empty':
            return `${name} ist leer`;
        case 'notEmpty':
            return `${name} ist nicht leer`;
        case 'equals':
            return `${name} ist ${q(one)}${genau}`;
        case 'contains':
            return `${name} enthält ${q(one)}${genau}`;
        case 'startsWith':
            return `${name} beginnt mit ${q(one)}${genau}`;
        case 'endsWith':
            return `${name} endet mit ${q(one)}${genau}`;
        case 'regex':
            return `${name} passt auf ${q(one)}${genau}`;
        case 'in':
            return `${name} in (${(Array.isArray(val) ? val : [one]).map(q).join(', ')})${genau}`;
    }
}
