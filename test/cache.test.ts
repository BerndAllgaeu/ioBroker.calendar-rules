import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sourceKey, usableCache } from '../src/lib/cache.ts';

const cache = { raw: 'BEGIN:VCALENDAR', etag: '"1"', lastModified: 'x', fetchedAt: 5 };
const key = sourceKey('https://x.example/a.ics', 'u');

test('Zwischenspeicher gilt nur für dieselbe Adresse und denselben Benutzer', () => {
    assert.deepEqual(usableCache({ ...cache, source: key }, key), { ...cache, source: key });
    assert.equal(usableCache({ ...cache, source: key }, sourceKey('https://x.example/b.ics', 'u')), null);
    assert.equal(usableCache({ ...cache, source: key }, sourceKey('https://x.example/a.ics', 'v')), null);
});

test('Stand ohne Kennung bleibt nutzbar, aber ohne Validatoren', () => {
    assert.deepEqual(usableCache(cache, key), { raw: cache.raw, fetchedAt: 5 });
});
