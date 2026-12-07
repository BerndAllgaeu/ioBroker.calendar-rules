import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCalendar } from '../src/lib/ical.ts';
import type { RuleSyntaxError } from '../src/lib/rulelang.ts';
import { parseCondition, printCondition } from '../src/lib/rulelang.ts';
import { matches, type Rule, type SourceEvent } from '../src/lib/rules.ts';
import { describeRule, diagnose, failedLeaves, preview, templates } from '../src/lib/preview.ts';
import { normalizeRule } from '../src/lib/config.ts';

const events: SourceEvent[] = parseCalendar(
    readFileSync('test/fixtures/belegung.ics', 'utf8'),
    new Date('2026-12-01T00:00:00Z'),
    new Date('2027-02-01T00:00:00Z'),
);
const now = new Date('2026-12-01T12:00:00Z').getTime();

test('Text -> Modell -> Text ist stabil', () => {
    const samples = [
        'titel enthält "Eigen" und nicht ganztägig',
        '(kategorien in ("Gast", "Familie") oder ort ist leer) und beginn-monat zwischen 10 und 4',
        'nicht (titel beginnt mit "A" oder titel endet mit "Z")',
        'dauer > 90 und beginn-wochentag in (sa, so) und beginn-uhrzeit zwischen 10:00 und 12:30',
        'beschreibung passt auf "^x\\"y" genau',
        'beginn-datum zwischen 2026-12-01 und 2026-12-31 und ort ist nicht leer und wiederkehrend',
    ];
    for (const s of samples) {
        const c = parseCondition(s);
        assert.equal(printCondition(c, 'de'), s);
        assert.deepEqual(parseCondition(printCondition(c, 'de')), c);
    }
});

test('Dauer mit Einheit, Umlaut-Umschrift, Gross-/Kleinschreibung der Schluesselwoerter', () => {
    assert.deepEqual(parseCondition('Dauer > 2 h'), {
        field: 'duration',
        operator: 'gt',
        value: 120,
    });
    assert.deepEqual(
        parseCondition('titel ENTHAELT "x" UND ganztaegig'),
        parseCondition('titel enthält "x" und ganztägig'),
    );
});

test('Fehler mit Position und Klartext', () => {
    const err = (t: string) => {
        try {
            parseCondition(t);
        } catch (e) {
            return e as RuleSyntaxError;
        }
        throw new Error('kein Fehler');
    };
    assert.match(err('titel enthält').message, /Quoted text/);
    assert.equal(err('titel enthält "x" und foo').pos, 22);
    assert.match(err('titel passt auf "("').message, /regular expression/);
    assert.match(err('beginn-monat in (13)').message, /Month/);
    assert.match(err('(titel ist "a"').message, /"\)" expected/);
    assert.match(err('titel ist "offen').message, /Unterminated/);
});

test('Winterregel Oktober bis April laeuft ueber den Jahreswechsel', () => {
    const c = parseCondition('beginn-monat zwischen 10 und 4')!;
    const ev = (iso: string) => ({
        ...events[0],
        start: new Date(iso).getTime(),
    });
    assert.equal(matches(c, ev('2026-12-04T10:00:00Z')), true);
    assert.equal(matches(c, ev('2027-03-04T10:00:00Z')), true);
    assert.equal(matches(c, ev('2027-07-04T10:00:00Z')), false);
});

test('Diagnose nennt die nicht erfuellten Bedingungen', () => {
    const c = parseCondition('titel enthält "Eigen" und ganztägig und nicht status ist "CANCELLED"')!;
    const storniert = events.find(e => e.uid === 'b2@test')!;
    assert.deepEqual(failedLeaves(diagnose(c, storniert, 'de'), 'de'), [
        'titel enthält "Eigen"',
        'status ist "CANCELLED" trifft zu (ausgeschlossen)',
    ]);
});

test('Vorschau: Treffer, Nichttreffer mit Begruendung, ohne Gastdaten-Zwang', () => {
    const rule: Rule = {
        id: 'b',
        name: 'B',
        condition: parseCondition('ganztägig und nicht status ist "CANCELLED"'),
        leadMin: 360,
        anchorStart: '14:00',
        anchorEnd: '10:00',
    };
    const p = preview(rule, events, now, 90, true, 'de');
    assert.equal(p.count, 1);
    assert.equal(p.hits[0].leadMin, 360);
    assert.equal(p.hits[0].eventStart, '2026-12-04T13:00:00.000Z');
    const miss = p.misses.find(m => m.title === 'Storniert')!;
    assert.deepEqual(miss.reasons, ['status ist "CANCELLED" trifft zu (ausgeschlossen)']);
});

test('Klartext-Satz und Vorlagen', () => {
    const stay = templates().find(t => t.id === 'stay')!.rule as Rule;
    assert.match(describeRule({ ...stay, id: 'b', name: 'B' }), /6 h before the start of the event/);
    const text = describeRule({ ...stay, id: 'b', name: 'B' }, 'Buchungen', 'de');
    assert.match(text, /Kalender Buchungen/);
    assert.match(text, /6 h vor dem Terminbeginn \(ganztägige Termine ab 14:00 Uhr\)/);
    assert.match(text, /Terminende \(ganztägige Termine 10:00 Uhr\)/);
});

test('Konfigurationszeile: Text, JSON, Kalenderliste, Zahlen, Fehler', () => {
    const errs: string[] = [];
    const r = normalizeRule(
        {
            id: 'a',
            name: 'A',
            condition: 'titel ist "x"' as any,
            leadMin: '60' as any,
        },
        errs,
    );
    assert.equal(r.leadMin, 60);
    assert.deepEqual(r.condition, {
        field: 'summary',
        operator: 'equals',
        value: 'x',
    });
    const j = normalizeRule(
        {
            id: 'a',
            name: 'A',
            condition: '{"field":"allDay","operator":"is","value":true}' as any,
        },
        errs,
    );
    assert.deepEqual(j.condition, {
        field: 'allDay',
        operator: 'is',
        value: true,
    });
    normalizeRule({ id: 'x', name: 'X', condition: 'titel ist' as any }, errs);
    assert.match(errs[0], /Rule "x": invalid condition \(Position \d+\)/);
});

test('Englische und deutsche Schreibweise ergeben dasselbe Modell und lassen sich ausgeben', () => {
    const pairs: [string, string][] = [
        ['title contains "x" and not all-day', 'titel enthält "x" und nicht ganztägig'],
        [
            '(categories in ("a", "b") or location is empty) and start-month between 10 and 4',
            '(kategorien in ("a", "b") oder ort ist leer) und beginn-monat zwischen 10 und 4',
        ],
        [
            'duration > 120 and start-weekday in (sat, sun) and start-time < 12:00',
            'dauer > 120 und beginn-wochentag in (sa, so) und beginn-uhrzeit < 12:00',
        ],
        [
            'title starts with "a" exact and title ends with "b" and title matches "c" and location is not empty',
            'titel beginnt mit "a" genau und titel endet mit "b" und titel passt auf "c" und ort ist nicht leer',
        ],
        ['start-date between 2026-01-01 and 2026-02-01', 'beginn-datum zwischen 2026-01-01 und 2026-02-01'],
    ];
    for (const [en, de] of pairs) {
        const c = parseCondition(en)!;
        assert.deepEqual(parseCondition(de), c);
        assert.equal(printCondition(c), en);
        assert.equal(printCondition(c, 'de'), de);
    }
});
