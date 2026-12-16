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
    assert.equal(call('templates').length, 5);
    assert.equal(call('templates')[0].name, 'All events');
    assert.equal(call('templates', { lang: 'de' })[0].name, 'Alle Termine');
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

test('timeline uses unsaved rules, merged windows, phases and minimum gap length', () => {
    const start = Date.parse('2026-12-01T00:00:00Z');
    const events = [0, 180].map((minutes, index) => ({
        summary: `Event ${index}`,
        start: start + minutes * 60000,
        end: start + (minutes + 60) * 60000,
        allDay: false,
        recurring: false,
        categories: [],
        uid: String(index),
        description: '',
        location: '',
        organizer: '',
        status: '',
        transparency: '',
    }));
    const rules = [
        { id: 'a', name: 'A', leadMin: 30 },
        { id: 'gap', name: 'Gap', type: 'gap', source: 'a', minLengthMin: 100 },
    ];
    const run = (at: number, extra: object = {}) =>
        handleCommand(
            'timeline',
            { rules, start: start - 86400000, end: start + 86400000, at, ...extra },
            { ...ctx, events },
        ) as any;
    assert.equal(run(start - 15 * 60000).rules[0].phase, 'lead');
    const gap = run(start + 90 * 60000).rules[1];
    assert.equal(gap.active, false);
    assert.equal(gap.gapLengthMin, 90);
    assert.equal(gap.minLengthMin, 100);
    const merged = run(start + 90 * 60000, { rules: [{ ...rules[0], mergeGapMin: 100 }] }).rules[0];
    assert.equal(merged.active, true);
    assert.equal(merged.phase, 'none');
    assert.equal(merged.current.parts.length, 2);
    assert.equal(merged.current.parts[0].title, '');
    assert.equal(merged.current.parts[0].uid, undefined);
    assert.equal(
        run(start, { rules: [{ ...rules[0], outputTitle: true }] }).rules[0].current.parts[0].title,
        'Event 0',
    );
    assert.equal(run(start + 10 * 60000).rules[1].gapLengthMin, null);
    const outsideRange = run(start + 180 * 60000, {
        end: start - 60000,
        rules: [{ id: 'a', name: 'A', condition: 'title contains "missing"' }],
    });
    assert.equal(outsideRange.rules[0].misses[0].start, start + 180 * 60000);
    const noData = handleCommand(
        'timeline',
        { rules, start, end: start + 86400000, at: start },
        { ...ctx, events, hasData: false },
    ) as any;
    assert.equal(noData.hasData, false);
    assert.equal(noData.rules[1].active, false);
    assert.deepEqual(noData.rules[1].windows, []);
    assert.ok(run(start, { end: start - 86400000 }).error);
});
