import { test } from 'node:test';
import { dropAdminTab, migrateUrl, storedUrlReply } from '../src/lib/config.ts';
import assert from 'node:assert/strict';
import { fetchIcs, normalizeUrl } from '../src/lib/fetcher.ts';
import { newHealth, recordFailure, recordSuccess, statusOf, isStale, worst } from '../src/lib/health.ts';

const res = (status: number, body = '', headers: Record<string, string> = {}) => ({
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
    text: async () => body,
});
const src = {
    url: 'webcal://x.example/cal.ics',
    user: 'u',
    password: 'p',
    timeoutMs: 1000,
};

test('gespeicherte Adresse geht nur an den Admin', () => {
    assert.deepEqual(storedUrlReply('system.adapter.admin.0', 'https://x.example/a'), { text: 'https://x.example/a' });
    assert.deepEqual(storedUrlReply('system.adapter.javascript.0', 'https://x.example/a'), { text: '' });
});

test('Klartext-Adresse wird verschluesselt uebernommen', () => {
    const enc = (v: string): string => `enc:${v}`;
    assert.deepEqual(migrateUrl({ url: ' https://x.example/a ' }, enc), { url: '', icsUrl: 'enc:https://x.example/a' });
    assert.deepEqual(migrateUrl({ url: 'https://x.example/alt', icsUrl: 'neu' }, enc), { url: '' });
    assert.equal(migrateUrl({ url: '', icsUrl: 'neu' }, enc), null);
    assert.equal(migrateUrl({}, enc), null);
});

test('veralteter Admin-Tab wird aus dem Instanzobjekt entfernt', () => {
    const obj = {
        _id: 'system.adapter.calendar-rules.0',
        common: { name: 'calendar-rules', adminTab: { name: { en: 'x' } } },
    };
    assert.deepEqual(dropAdminTab(obj), { _id: 'system.adapter.calendar-rules.0', common: { name: 'calendar-rules' } });
    assert.ok('adminTab' in obj.common, 'das Original bleibt unveraendert');
    assert.equal(dropAdminTab({ common: { name: 'calendar-rules' } }), null);
    assert.equal(dropAdminTab(null), null);
});

test('webcal wird https', () => assert.equal(normalizeUrl('webcal://a/b'), 'https://a/b'));

test('sendet Basic-Auth und Validatoren, liefert ETag', async () => {
    let seen: any;
    const r = await fetchIcs(src, { etag: '"1"' }, async (u, init) => {
        seen = { u, init };
        return res(200, 'BEGIN:VCALENDAR', { etag: '"2"' });
    });
    assert.equal(seen.u, 'https://x.example/cal.ics');
    assert.equal(seen.init.headers['If-None-Match'], '"1"');
    assert.match(seen.init.headers.Authorization, /^Basic /);
    assert.deepEqual(r, {
        kind: 'ok',
        text: 'BEGIN:VCALENDAR',
        etag: '"2"',
        lastModified: undefined,
    });
});

test('304 = notModified, 500 wirft ohne Zugangsdaten', async () => {
    assert.deepEqual(await fetchIcs(src, {}, async () => res(304)), {
        kind: 'notModified',
    });
    await assert.rejects(
        fetchIcs(src, {}, async () => res(500)),
        (e: Error) => e.message === 'HTTP 500' && !e.message.includes('p'),
    );
});

test('Netzfehler werden gemeldet', async () => {
    await assert.rejects(
        fetchIcs(src, {}, async () => {
            throw new Error('ECONNREFUSED');
        }),
        /Connection failed: ECONNREFUSED/,
    );
});

test('einmaliger Fehler = degraded, erst ab Schwelle error, Erfolg setzt zurueck', () => {
    let h = recordSuccess(1000);
    assert.equal(statusOf(h, 3), 'ok');
    h = recordFailure(h, 'x');
    assert.equal(statusOf(h, 3), 'degraded');
    h = recordFailure(recordFailure(h, 'x'), 'x');
    assert.equal(statusOf(h, 3), 'error');
    h = recordSuccess(2000);
    assert.equal(statusOf(h, 3), 'ok');
    assert.equal(statusOf(h, 3, false), 'disabled');
});

test('stale und worst', () => {
    const h = recordSuccess(0);
    assert.equal(isStale(h, 29 * 60000, 15, 3), false);
    assert.equal(isStale(h, 46 * 60000, 15, 3), true);
    assert.equal(isStale(newHealth(), 0, 15, 3), true);
    assert.equal(worst(['ok', 'disabled', 'degraded']), 'degraded');
    assert.equal(worst(['disabled']), 'ok');
});

test('Adressen mit Zugangsdaten werden abgelehnt und tauchen in keiner Meldung auf', async () => {
    const fail = async () => {
        throw new Error('request to https://host.example/s/geheim123 failed');
    };
    await assert.rejects(fetchIcs({ url: 'https://u:geheim@host.example/c.ics', timeoutMs: 1000 }, {}, fail), e => {
        assert.match((e as Error).message, /must not contain credentials/);
        return !(e as Error).message.includes('geheim');
    });
    await assert.rejects(fetchIcs({ url: 'https://host.example/s/geheim123', timeoutMs: 1000 }, {}, fail), e => {
        return (e as Error).message === 'Connection failed: request to <url> failed';
    });
});
