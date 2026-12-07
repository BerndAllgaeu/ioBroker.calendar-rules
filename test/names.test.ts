import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOutdatedName, names, NAMES, type NameKey } from '../src/lib/names.ts';

const LANGS = ['de', 'en', 'es', 'fr', 'it', 'nl', 'pl', 'pt', 'ru', 'uk', 'zh-cn'];

test('Objektnamen liegen in allen ioBroker-Sprachen vor', () => {
    for (const [en, n] of Object.entries(NAMES)) {
        assert.deepEqual(Object.keys(n).sort(), LANGS, en);
        assert.equal(n.en, en);
    }
});

test('Nur alte Standardnamen werden ergänzt', () => {
    const wanted = names('Rules' satisfies NameKey);
    assert.equal(isOutdatedName({ en: 'Rules', de: 'Regeln' }, wanted), true);
    assert.equal(isOutdatedName(wanted, wanted), false);
    assert.equal(isOutdatedName('Meine Regeln', wanted), false);
    assert.equal(isOutdatedName({ en: 'My rules', de: 'Meine Regeln' }, wanted), false);
});
