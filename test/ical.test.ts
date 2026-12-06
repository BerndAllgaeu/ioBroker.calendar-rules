import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCalendar } from '../src/lib/ical.ts';

const raw = readFileSync('test/fixtures/belegung.ics', 'utf8');
const from = new Date('2026-12-01T00:00:00Z');
const to = new Date('2027-02-01T00:00:00Z');

test('ganztaegige Buchung mit exklusivem Ende', () => {
    const e = parseCalendar(raw, from, to).find(x => x.uid === 'b1@test')!;
    assert.equal(e.allDay, true);
    assert.equal(e.summary, 'Belegung Mustermann');
    assert.deepEqual(e.categories, ['Gast']);
    assert.equal((e.end - e.start) / 86400000, 7);
});

test('Status CANCELLED bleibt sichtbar fuer Filter', () => {
    const e = parseCalendar(raw, from, to).find(x => x.uid === 'b2@test')!;
    assert.equal(e.status, 'CANCELLED');
});

test('Wiederholung: EXDATE entfaellt, RECURRENCE-ID ersetzt', () => {
    const putz = parseCalendar(raw, from, to).filter(x => x.uid === 'putz@test');
    const days = putz.map(x => new Date(x.start).toISOString());
    assert.equal(putz.length, 3, days.join(', '));
    assert.ok(!days.some(d => d.startsWith('2026-12-18')));
    const moved = putz.find(x => x.summary === 'Reinigung (verschoben)')!;
    assert.equal(new Date(moved.start).toISOString(), '2026-12-25T13:00:00.000Z');
    assert.equal(
        putz.every(x => x.recurring),
        true,
    );
});

test('Zeitzone: 10:00 Berlin im Winter = 09:00 UTC', () => {
    const first = parseCalendar(raw, from, to).find(x => x.uid === 'putz@test')!;
    assert.equal(new Date(first.start).toISOString(), '2026-12-11T09:00:00.000Z');
});

test('Zeitraum begrenzt', () => {
    const e = parseCalendar(raw, new Date('2027-01-02T00:00:00Z'), to);
    assert.equal(e.length, 0);
});

test('Nicht-Kalender wirft', () => {
    assert.throws(() => parseCalendar('<html>Login</html>', from, to), /web page/);
    assert.throws(() => parseCalendar('<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"/>', from, to), /\?export/);
    assert.throws(() => parseCalendar('irgendwas', from, to), /^Error: Response is not a calendar$/);
});
