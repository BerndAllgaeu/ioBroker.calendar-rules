import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCalendar } from '../src/lib/ical.ts';
import { handleCommand } from '../src/lib/messages.ts';

const events = parseCalendar(
    readFileSync('test/fixtures/belegung.ics', 'utf8'),
    new Date('2026-12-01T00:00:00Z'),
    new Date('2027-02-01T00:00:00Z'),
);
const ctx = {
    events,
    rules: [],
    calendarName: 'Buchungen',
    now: new Date('2026-12-01T12:00:00Z').getTime(),
};
const call = (c: string, m?: unknown) => handleCommand(c, m, ctx) as any;

test('parseRule / printRule', () => {
    const p = call('parseRule', {
        text: 'titel enthält "x" und nicht ganztägig',
    });
    assert.equal(p.condition.op, 'and');
    assert.equal(
        call('printRule', { condition: p.condition, lang: 'de' }).text,
        'titel enthält "x" und nicht ganztägig',
    );
    const bad = call('parseRule', { text: 'titel enthält' });
    assert.match(bad.error, /Quoted text/);
    assert.equal(typeof bad.pos, 'number');
    assert.equal(call('parseRule', { text: '' }).condition, null);
});

test('previewRule liefert Treffer, meldet Fehler statt zu werfen', () => {
    const pv = call('previewRule', {
        rule: {
            id: 'p',
            name: 'P',
            condition: 'ganztägig',
            anchorStart: '14:00',
            anchorEnd: '10:00',
            leadMin: 360,
        },
        days: 400,
    });
    assert.deepEqual(pv.errors, []);
    assert.equal(pv.count, 2);
    const bad = call('previewRule', {
        rule: { id: 'p', name: 'P', condition: 'titel ist' },
    });
    assert.equal(bad.errors.length, 1);
    assert.equal(bad.count, undefined);
});

test('validateRules, describeRule, templates, previewAll, unbekannt', () => {
    assert.ok(call('validateRules', { rules: [{ id: 'a', name: '', condition: '(' }] }).errors.length >= 2);
    assert.match(
        call('describeRule', { rule: { id: 'a', name: 'A', leadMin: 60 }, lang: 'de' }).text,
        /Kalender Buchungen.*1 h vor/,
    );
    assert.equal(call('templates').length, 4);
    assert.equal(call('previewAll', { lang: 'de' }).result, 'Keine gültigen Regeln.');
    assert.equal(call('previewAll').result, 'No valid rules.');
    const withRule = handleCommand(
        'previewAll',
        {},
        { ...ctx, rules: [{ id: 'a', name: 'A', condition: undefined }] },
    ) as any;
    assert.match(withRule.result, /^A: \d+ windows/);
    assert.match(call('gibtsnicht').error, /Unknown command/);
});
