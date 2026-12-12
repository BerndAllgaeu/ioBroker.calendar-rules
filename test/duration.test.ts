import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDuration, parseDuration } from '../src-admin/src/duration.ts';

test('Zahl ohne Einheit sind Minuten', () => {
    assert.equal(parseDuration('90'), 90);
    assert.equal(parseDuration('  45 '), 45);
    assert.equal(parseDuration('0'), 0);
});

test('Einheiten und Kombinationen werden addiert', () => {
    assert.equal(parseDuration('1h 30m'), 90);
    assert.equal(parseDuration('1h30m'), 90);
    assert.equal(parseDuration('2d'), 2880);
    assert.equal(parseDuration('1d 2h 30m'), 1590);
    assert.equal(parseDuration('1h90m'), 150);
    assert.equal(parseDuration('45min'), 45);
    assert.equal(parseDuration('2 Std'), 120);
    assert.equal(parseDuration('1 Tag 1 Stunde'), 1500);
    assert.equal(parseDuration('3 days'), 4320);
    assert.equal(parseDuration('1H 5M'), 65);
});

test('Dezimalkomma und Dezimalpunkt', () => {
    assert.equal(parseDuration('1,5h'), 90);
    assert.equal(parseDuration('1.5h'), 90);
    assert.equal(parseDuration('0,5d'), 720);
    assert.equal(parseDuration('1,5'), 2);
});

test('Leere Eingabe ist 0', () => {
    assert.equal(parseDuration(''), 0);
    assert.equal(parseDuration('   '), 0);
});

test('Ungültige Eingaben liefern null', () => {
    for (const bad of [
        'abc',
        '-5',
        '-',
        '- ',
        '1h x',
        'h',
        '1x',
        '1h,',
        '1..5h',
        '1h -5m',
        '1e3',
        `${'9'.repeat(30)}d`,
    ]) {
        assert.equal(parseDuration(bad), null, bad);
    }
});

test('Formatierung in der besten Einheit', () => {
    assert.equal(formatDuration(0), '0m');
    assert.equal(formatDuration(45), '45m');
    assert.equal(formatDuration(60), '1h');
    assert.equal(formatDuration(90), '1h 30m');
    assert.equal(formatDuration(1440), '1d');
    assert.equal(formatDuration(1500), '1d 1h');
    assert.equal(formatDuration(1501), '1d 1h 1m');
    assert.equal(formatDuration(Number.NaN), '0m');
});

test('Formatieren und wieder Lesen ergibt denselben Wert', () => {
    for (const minutes of [0, 1, 59, 60, 61, 90, 1439, 1440, 1441, 10080, 123456]) {
        assert.equal(parseDuration(formatDuration(minutes)), minutes);
    }
});

test('Negative Werte nur auf Wunsch (Vorlauf/Nachlauf verkürzen)', () => {
    assert.equal(parseDuration('-30m', true), -30);
    assert.equal(parseDuration('-1h 30m', true), -90);
    assert.equal(parseDuration('- 2', true), -2);
    assert.equal(parseDuration('-0', true), 0);
    assert.equal(parseDuration('-', true), null);
    assert.equal(parseDuration('-30m'), null);
    assert.equal(parseDuration('1h -5m', true), null);
    assert.equal(formatDuration(-30), '-30m');
    assert.equal(formatDuration(-90), '-1h 30m');
    assert.equal(parseDuration(formatDuration(-1500), true), -1500);
});
