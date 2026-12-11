import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookbackDays, prepareRules } from '../src/lib/config.ts';
import { handleCommand } from '../src/lib/messages.ts';
import { evaluateRule, validateRules, type EvalOptions, type Rule, type SourceEvent } from '../src/lib/rules.ts';

const H = 3600000;
const at = (s: string) => new Date(s).getTime();
const event = (start: string, end: string): SourceEvent => ({
    uid: start,
    start: at(start),
    end: at(end),
    allDay: false,
    recurring: false,
    summary: 'Gast',
    description: '',
    location: '',
    categories: [],
    status: '',
    transparency: '',
    organizer: '',
});

const guest: Rule = { id: 'guest', name: 'Gast' };
const vacant: Rule = { id: 'vacant', name: 'Leer', type: 'gap', source: 'guest', minLengthMin: 52 * 60 };
// Luecken: 24 h (zu kurz), dann genau 52 h, danach offen
const events = [
    event('2026-12-01T10:00:00Z', '2026-12-03T10:00:00Z'),
    event('2026-12-04T10:00:00Z', '2026-12-06T10:00:00Z'),
    event('2026-12-08T14:00:00Z', '2026-12-10T10:00:00Z'),
];
const run = (now: string, opts: EvalOptions = {}, rule = vacant, ev = events) =>
    evaluateRule(rule, ev, at(now), { rules: [guest, rule], ...opts });

test('Luecke ab Mindestlaenge aktiv, kuerzere nicht', () => {
    assert.equal(run('2026-12-03T12:00:00Z').active, false);
    const r = run('2026-12-07T00:00:00Z');
    assert.equal(r.active, true);
    assert.equal(r.phase, 'event');
    assert.equal(r.start, at('2026-12-06T10:00:00Z'));
    assert.equal(r.end, at('2026-12-08T14:00:00Z'));
    assert.equal(r.end - r.start, 52 * H);
    assert.equal(r.nextStart, at('2026-12-10T10:00:00Z'));
    assert.equal(r.nextEnd, null);
    assert.equal(r.nextBoundary, at('2026-12-08T14:00:00Z'));
    assert.equal(r.count, 3); // vor dem ersten Fenster, 52 h, nach dem letzten
    assert.equal(r.previousEnd, at('2026-12-01T10:00:00Z'));
});

test('offene Luecken vor dem ersten und nach dem letzten Fenster', () => {
    const before = run('2026-11-30T00:00:00Z');
    assert.equal(before.active, true);
    assert.equal(before.start, null);
    assert.equal(before.end, at('2026-12-01T10:00:00Z'));
    const after = run('2026-12-20T00:00:00Z');
    assert.equal(after.active, true);
    assert.equal(after.end, null);
    assert.equal(after.nextBoundary, null);
    assert.equal(after.list[0].end, '');
});

test('leerer Kalender ist frei, fehlende Daten sind es nicht', () => {
    assert.equal(run('2026-12-07T00:00:00Z', {}, vacant, []).active, true);
    assert.equal(run('2026-12-07T00:00:00Z', { hasData: false }, vacant, []).active, false);
    assert.equal(run('2026-12-07T00:00:00Z', { rules: [vacant] }).active, false);
    assert.equal(run('2026-12-07T00:00:00Z', { rules: [{ ...guest, enabled: false }, vacant] }).active, false);
    assert.equal(run('2026-12-07T00:00:00Z', {}, { ...vacant, enabled: false }).active, false);
});

test('Vor- und Nachlauf der Quelle verkuerzen die Luecke', () => {
    const r = evaluateRule(vacant, events, at('2026-12-07T00:00:00Z'), { rules: [{ ...guest, leadMin: 60 }, vacant] });
    assert.equal(r.active, false);
});

test('Validierung: Quelle fehlt, selbst, Luecken-Regel, ungueltig', () => {
    assert.deepEqual(validateRules([guest, vacant]), []);
    assert.match(validateRules([vacant])[0], /does not exist/);
    assert.match(validateRules([{ ...vacant, source: '' }])[0], /source rule missing/);
    assert.match(validateRules([{ ...vacant, source: 'vacant' }])[0], /itself/);
    assert.match(validateRules([guest, vacant, { ...vacant, id: 'v2', source: 'vacant' }])[0], /is a gap rule/);
    const bad = prepareRules([{ ...guest, anchorStart: 'x' }, vacant]);
    assert.deepEqual(bad.rules, []);
    assert.match(bad.errors[1], /is invalid/);
});

test('Rueckblick deckt Mindestlaenge und Nachlauf ab', () => {
    assert.equal(lookbackDays(0, [guest, vacant]), 4);
    assert.equal(lookbackDays(0, [{ ...guest, trailMin: 1440 }, vacant]), 5);
    assert.equal(lookbackDays(30, [guest, vacant]), 30);
});

test('sendTo: Vorschau und Beschreibung mit ungespeicherter Quelle', () => {
    const ctx = { events, rules: [], calendarName: 'B', now: at('2026-12-02T00:00:00Z') };
    const msg = { rule: vacant, rules: [guest, vacant], lang: 'de' };
    const pv = handleCommand('previewRule', msg, ctx) as any;
    assert.deepEqual(pv.errors, []);
    assert.equal(pv.count, 2);
    assert.equal(pv.hits[1].end, '');
    assert.equal((handleCommand('previewRule', msg, { ...ctx, hasData: false }) as any).count, 0);
    assert.equal(
        (handleCommand('describeRule', msg, ctx) as any).text,
        'Aktiv in den freien Zeiten zwischen den Fenstern der Regel „Gast“, die mindestens 52 h lang sind.',
    );
    assert.match((handleCommand('previewRule', { rule: vacant }, ctx) as any).errors[0], /does not exist/);
});
