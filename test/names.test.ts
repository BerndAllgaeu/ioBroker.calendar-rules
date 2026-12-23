import { test } from 'node:test';
import assert from 'node:assert/strict';
import { configuredNameUpdate, isOutdatedName, names, NAMES, type NameKey } from '../src/lib/names.ts';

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

test('Kanalnamen aus der Konfiguration überschreiben keine Umbenennung', () => {
    const neu = configuredNameUpdate(null, 'Belegung');
    assert.deepEqual(neu, { common: { name: 'Belegung' }, native: { cfgName: 'Belegung' } });
    // Vom Nutzer umbenannt, Konfiguration unverändert: nichts tun.
    assert.equal(
        configuredNameUpdate({ common: { name: 'Mein Name' }, native: { cfgName: 'Belegung' } }, 'Belegung'),
        null,
    );
    // Konfiguration geändert: Name folgt.
    assert.deepEqual(
        configuredNameUpdate({ common: { name: 'Mein Name' }, native: { cfgName: 'Belegung' } }, 'Gäste'),
        {
            common: { name: 'Gäste' },
            native: { cfgName: 'Gäste' },
        },
    );
    // Objekt einer älteren Version: Name bleibt, nur merken.
    assert.deepEqual(configuredNameUpdate({ common: { name: 'Belegung' }, native: {} }, 'Belegung'), {
        native: { cfgName: 'Belegung' },
    });
    // Übersetzte Standardnamen werden inhaltlich verglichen.
    assert.equal(configuredNameUpdate({ native: { cfgName: names('Calendar') } }, names('Calendar')), null);
});
