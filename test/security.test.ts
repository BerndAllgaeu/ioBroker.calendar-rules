import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookbackDays, prepareRules, retentionDays } from '../src/lib/config.ts';
import { fetchIcs, MAX_BYTES, sendsCredentialsInClear } from '../src/lib/fetcher.ts';
import { parseCalendar } from '../src/lib/ical.ts';
import { validateRules, type Rule } from '../src/lib/rules.ts';

const rule = (condition: unknown): Rule => ({ id: 'x', name: 'x', condition }) as Rule;

test('Bedingungen, die die Auswertung abbrechen wuerden, werden abgelehnt', () => {
    for (const c of [
        { field: 'summary', operator: 'regex', value: '\\-' },
        { field: 'summary', operator: 'regex', value: 'a{' },
        { field: 'summary', operator: 'regex', value: ['(', ')'] },
        { field: 'summary', operator: 'contains', value: [5] },
        { field: 'nope', operator: 'contains', value: 'a' },
        { op: 'and', items: null },
        { op: 'not', item: null },
        5,
    ]) {
        assert.ok(validateRules([rule(c)]).length > 0, JSON.stringify(c));
    }
    assert.deepEqual(validateRules([rule({ field: 'summary', operator: 'contains', value: 5 })]), []);
});

test('fehlerhafte Regeln werden verworfen, die anderen bleiben', () => {
    const bad = [{ id: '', name: 'ohne ID' }, { id: 'a".b', name: 'x' }, { name: '' }, null];
    const good = { id: 'ok', name: 'ok' };
    const r = prepareRules([...bad, good] as unknown as Rule[]);
    assert.deepEqual(
        r.rules.map(x => x.id),
        ['ok'],
    );
    assert.ok(r.errors.length >= bad.length);
});

test('Aufbewahrung: 0 gilt, Obergrenze 3650, Nachlauf bleibt abgedeckt', () => {
    assert.equal(retentionDays(0), 0);
    assert.equal(retentionDays(undefined), 30);
    assert.equal(retentionDays('abc'), 30);
    assert.equal(retentionDays(1e9), 3650);
    assert.equal(lookbackDays(0, []), 1);
    assert.equal(lookbackDays(0, [{ trailMin: 2880 } as Rule]), 3);
    assert.equal(lookbackDays(30, []), 30);
});

const response = (body: AsyncIterable<Uint8Array>) => ({
    status: 200,
    ok: true,
    headers: { get: () => null },
    text: async () => '',
    body,
});
const src = { url: 'https://x.example/a.ics', timeoutMs: 1000 };

test('zu grosse Antwort wird abgebrochen, normale vollstaendig gelesen', async () => {
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    await assert.rejects(
        fetchIcs(src, {}, async () =>
            response(
                (async function* () {
                    for (;;) {
                        sent += chunk.length;
                        yield chunk;
                    }
                })(),
            ),
        ),
        /larger than/,
    );
    assert.ok(sent <= MAX_BYTES + chunk.length);
    const bytes = Buffer.from('Gäste');
    const r = await fetchIcs(src, {}, async () =>
        response(
            (async function* () {
                // Umlaut ueber die Stueckgrenze hinweg
                yield bytes.subarray(0, 2);
                yield bytes.subarray(2);
            })(),
        ),
    );
    assert.equal(r.kind === 'ok' && r.text, 'Gäste');
});

test('nur http(s); Zugangsdaten ueber http werden erkannt', async () => {
    await assert.rejects(fetchIcs({ url: 'file:///etc/passwd', timeoutMs: 1 }, {}), /must start with/);
    assert.equal(sendsCredentialsInClear({ url: 'http://a/b', user: 'u' }), true);
    assert.equal(sendsCredentialsInClear({ url: 'http://a/b' }), false);
    assert.equal(sendsCredentialsInClear({ url: 'webcal://a/b', token: 't' }), false);
});

test('ein nicht aufloesbarer Termin blockiert den Kalender nicht', () => {
    const ev = (uid: string, extra: string) =>
        `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART:20261101T000000Z\r\nDTEND:20261101T010000Z\r\n${extra}END:VEVENT\r\n`;
    const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${ev('bad', 'RRULE:FREQ=MINUTELY\r\n')}${ev('good', '')}END:VCALENDAR\r\n`;
    const skipped: string[] = [];
    const events = parseCalendar(ics, new Date('2026-10-01'), new Date('2027-10-01'), uid => skipped.push(uid));
    assert.deepEqual(
        events.map(e => e.uid),
        ['good'],
    );
    assert.deepEqual(skipped, ['bad']);
});

test('Regex-Fehler wird nur einmal benannt', () => {
    const messages = [
        ...prepareRules([rule('title matches "a{"')]).errors,
        ...validateRules([rule({ field: 'summary', operator: 'regex', value: 'a{' })]),
    ];
    assert.equal(messages.length, 2);
    for (const m of messages) {
        assert.equal(m.match(/invalid regular expression/gi)?.length, 1, m);
    }
});
