import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCalendar } from '../src/lib/ical.ts';
import { evaluateRule, matches, validateRules, type Rule, type SourceEvent } from '../src/lib/rules.ts';

const raw = readFileSync('test/fixtures/belegung.ics', 'utf8');
const events: SourceEvent[] = parseCalendar(raw, new Date('2026-12-01T00:00:00Z'), new Date('2027-02-01T00:00:00Z'));
const at = (s: string) => new Date(s).getTime();
const belegung: Rule = {
    id: 'belegung',
    name: 'Belegung',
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
};

test('Anker und Vorlauf: Anreise 14:00, Abreise 10:00, Vorlauf 6 h (lokal Berlin)', () => {
    const r = evaluateRule(belegung, events, at('2026-12-01T12:00:00Z'));
    assert.equal(r.active, false);
    assert.equal(new Date(r.eventStart!).toISOString(), '2026-12-04T13:00:00.000Z');
    assert.equal(new Date(r.start!).toISOString(), '2026-12-04T07:00:00.000Z');
    assert.equal(new Date(r.end!).toISOString(), '2026-12-11T09:00:00.000Z');
    assert.equal(r.count, 1); // storniert und nicht ganztaegig (Reinigung) gefiltert
});

test('Phasen lead, event, trail und Grenzen', () => {
    const rule = { ...belegung, trailMin: 60 };
    assert.equal(evaluateRule(rule, events, at('2026-12-04T08:00:00Z')).phase, 'lead');
    const ev = evaluateRule(rule, events, at('2026-12-06T08:00:00Z'));
    assert.equal(ev.phase, 'event');
    assert.equal(ev.active, true);
    assert.equal(new Date(ev.nextBoundary!).toISOString(), '2026-12-11T09:00:00.000Z');
    assert.equal(evaluateRule(rule, events, at('2026-12-11T09:30:00Z')).phase, 'trail');
    const after = evaluateRule(rule, events, at('2026-12-11T10:00:00Z'));
    assert.equal(after.active, false);
    assert.equal(new Date(after.previousEnd!).toISOString(), '2026-12-11T10:00:00.000Z');
});

test('Zusammenfassen: Wechseltag nahtlos, Luecke bis X', () => {
    const wechsel: SourceEvent[] = [
        {
            ...events[0],
            uid: 'a',
            start: at('2026-12-04T23:00:00Z'),
            end: at('2026-12-10T23:00:00Z'),
        },
        {
            ...events[0],
            uid: 'b',
            start: at('2026-12-10T23:00:00Z'),
            end: at('2026-12-13T23:00:00Z'),
        },
    ];
    const r = evaluateRule(belegung, wechsel, at('2026-12-11T09:00:00Z'));
    assert.equal(r.count, 1); // 10:00 Abreise a < 14:00 Anreise b - 6 h Vorlauf (08:00): ueberlappt
    assert.equal(r.active, true);
    const lang = evaluateRule({ ...belegung, leadMin: 0 }, wechsel, at('2026-12-11T09:30:00Z'));
    assert.equal(lang.count, 2); // Luecke 10:00-14:00 ohne Zusammenfassen
    assert.equal(lang.active, false);
    assert.equal(
        evaluateRule({ ...belegung, leadMin: 0, mergeGapMin: 240 }, wechsel, at('2026-12-11T09:30:00Z')).count,
        1,
    );
});

test('Winterregel per Beginn-Monat, Wochentag, Titel, Kategorie', () => {
    const e = events[0];
    assert.equal(matches({ field: 'startMonth', operator: 'between', value: [10, 12] }, e), true);
    assert.equal(matches({ field: 'startMonth', operator: 'in', value: [5, 6] }, e), false);
    assert.equal(matches({ field: 'startWeekday', operator: 'in', value: [5] }, e), true); // Fr 04.12.
    assert.equal(matches({ field: 'summary', operator: 'contains', value: 'MUSTER' }, e), true);
    assert.equal(
        matches(
            {
                field: 'summary',
                operator: 'contains',
                value: 'MUSTER',
                ignoreCase: false,
            },
            e,
        ),
        false,
    );
    assert.equal(matches({ field: 'categories', operator: 'in', value: ['Gast'] }, e), true);
    assert.equal(matches({ field: 'summary', operator: 'regex', value: '^Belegung\\s\\w+$' }, e), true);
    assert.equal(matches({ field: 'location', operator: 'empty' }, e), true);
    assert.equal(matches({ field: 'duration', operator: 'gt', value: 6 * 1440 }, e), true);
    assert.equal(
        matches(
            {
                field: 'startDate',
                operator: 'between',
                value: ['2026-12-01', '2026-12-04'],
            },
            e,
        ),
        true,
    );
});

test('Titel nur bei outputTitle in der Liste', () => {
    const now = at('2026-12-01T12:00:00Z');
    assert.equal(evaluateRule(belegung, events, now).list[0].title, undefined);
    assert.equal(evaluateRule({ ...belegung, outputTitle: true }, events, now).list[0].title, 'Belegung Mustermann');
});

test('negativer Vorlauf verkuerzt, leeres Fenster entfaellt', () => {
    const kurz = evaluateRule({ ...belegung, leadMin: -60 }, events, at('2026-12-04T13:30:00Z'));
    assert.equal(kurz.phase, 'none');
    assert.equal(evaluateRule({ ...belegung, leadMin: -10 * 1440 }, events, at('2026-12-01T00:00:00Z')).count, 0);
});

test('Validierung meldet Fehler im Klartext', () => {
    const errs = validateRules([
        {
            id: 'a',
            name: 'A',
            condition: { field: 'summary', operator: 'regex', value: '(' },
        },
        { id: 'a', name: '', anchorStart: '25:00' },
    ]);
    assert.equal(errs.length, 4, errs.join('\n'));
});

/* Ferienhaus-Szenario: Sommer-/Winterregel, Wechseltag, Eigennutzung, Storno (synthetische Fixture) */
const saison: SourceEvent[] = parseCalendar(
    readFileSync('test/fixtures/saison.ics', 'utf8'),
    new Date('2027-01-01T00:00:00Z'),
    new Date('2027-12-31T00:00:00Z'),
);
const gastRegel = (extra: Partial<Rule>): Rule => ({
    id: 'g',
    name: 'Belegung',
    anchorStart: '14:00',
    anchorEnd: '10:00',
    condition: {
        op: 'and',
        items: [
            { field: 'allDay', operator: 'is', value: true },
            {
                op: 'not',
                item: { field: 'status', operator: 'equals', value: 'CANCELLED' },
            },
            {
                op: 'not',
                item: { field: 'categories', operator: 'in', value: ['Eigen'] },
            },
        ],
    },
    ...extra,
});
const winter = (): Rule =>
    gastRegel({
        id: 'winter',
        name: 'Belegung Winter',
        leadMin: 720,
        condition: {
            op: 'and',
            items: [gastRegel({}).condition!, { field: 'startMonth', operator: 'between', value: [10, 4] }],
        },
    });
const sommer = (): Rule =>
    gastRegel({
        id: 'sommer',
        name: 'Belegung Sommer',
        leadMin: 360,
        condition: {
            op: 'and',
            items: [gastRegel({}).condition!, { field: 'startMonth', operator: 'between', value: [5, 9] }],
        },
    });

test('Ferienhaus: Winterregel 12 h, Sommerregel 6 h, Wechseltag nahtlos, Eigennutzung und Storno ausgeschlossen', () => {
    const w = evaluateRule(winter(), saison, at('2027-03-01T00:00:00Z'));
    assert.equal(w.count, 1); // Gast A und B nahtlos zu einem Fenster (Wechseltag 19.03.)
    assert.equal(new Date(w.start!).toISOString(), '2027-03-12T01:00:00.000Z'); // 14:00 CET - 12 h = 02:00 lokal = 01:00 UTC
    assert.equal(new Date(w.end!).toISOString(), '2027-03-22T09:00:00.000Z'); // 10:00 CET (Sommerzeit beginnt erst 28.03.)
    const s = evaluateRule(sommer(), saison, at('2027-06-01T00:00:00Z'));
    assert.equal(s.count, 1); // Eigennutzung und das stornierte Oktober-Fenster fehlen
    assert.equal(new Date(s.start!).toISOString(), '2027-07-05T06:00:00.000Z'); // 14:00 CEST - 6 h = 08:00 lokal
    assert.equal(
        evaluateRule(winter(), saison, at('2027-03-01T00:00:00Z')).count +
            evaluateRule(sommer(), saison, at('2027-03-01T00:00:00Z')).count,
        2,
    );
});

test('Ferienhaus: Wechseltag - durchgehend aktiv, auch zwischen Abreise 10:00 und Anreise 14:00', () => {
    const r = evaluateRule(winter(), saison, at('2027-03-19T10:30:00Z'));
    assert.equal(r.active, true);
});

test('Vorschau: beendeter Termin mit laufendem Nachlauf bleibt sichtbar', async () => {
    const { preview } = await import('../src/lib/preview.ts');
    const now = Date.parse('2026-12-06T12:00:00Z');
    const ev = {
        uid: 'a',
        start: now - 3 * 864e5,
        end: now - 864e5,
        allDay: false,
        recurring: false,
        summary: 'Gast',
        description: '',
        location: '',
        categories: [],
        status: '',
        transparency: '',
        organizer: '',
    };
    const r = preview({ id: 'r', name: 'r', trailMin: 2880 }, [ev], now);
    assert.equal(r.count, 1);
});

test('Regel-IDs sind ohne Groß-/Kleinschreibung eindeutig', () => {
    const errs = validateRules([
        { id: 'Guests', name: 'A' },
        { id: 'guests', name: 'B' },
    ]);
    assert.deepEqual(errs, ['Rule "guests": duplicate ID (upper/lower case is ignored)']);
});
