import path from 'node:path';
import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tests } from '@iobroker/testing';
import { expect } from 'chai';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ics = readFileSync(path.join(root, 'test/fixtures/belegung.ics'), 'utf8');
let mode = 'ok';
const server = http.createServer((req, res) => {
    if (mode !== 'ok') { res.writeHead(500).end(); return; }
    res.writeHead(200, { 'content-type': 'text/calendar' }).end(ics);
});

const wait = (ms) => new Promise(r => setTimeout(r, ms));
async function stateVal(harness, id) {
    return new Promise((resolve, reject) => harness.states.getState(`calendar-rules.0.${id}`, (e, s) => (e ? reject(e) : resolve(s ? s.val : undefined))));
}
async function waitFor(harness, id, pred, ms = 20000) {
    const end = Date.now() + ms;
    for (;;) {
        const v = await stateVal(harness, id);
        if (pred(v)) return v;
        if (Date.now() > end) throw new Error(`Zeitueberschreitung: ${id} = ${v}`);
        await wait(250);
    }
}

// "jetzt" liegt fuer die Fixture bei 2026-12-06; die Regel wird daher gegen feste Termine geprueft, nicht gegen active.
tests.integration(root, {
    allowedExitCodes: [11],
    defineAdditionalTests({ suite }) {
        suite('Kalender und Regeln in einer echten Instanz', getHarness => {
            let harness;
            before(async function () {
                this.timeout(60000);
                await new Promise(r => server.listen(0, '127.0.0.1', r));
                harness = getHarness();
                await harness.changeAdapterConfig('calendar-rules', {
                    native: {
                        enabled: true, calendarName: 'Test', icsUrl: `http://127.0.0.1:${server.address().port}/cal.ics`,
                        intervalMin: 1, failureThreshold: 2,
                        rules: [
                            { enabled: true, id: 'belegung', name: 'Belegung', condition: 'ganztägig und nicht status ist "CANCELLED"', leadMin: 360, anchorStart: '14:00', anchorEnd: '10:00' },
                            { enabled: true, id: 'kaputt', name: 'Kaputt', condition: 'titel ist' },
                        ],
                    },
                });
                // Zwischenspeicher alter Versionen im Dateispeicher: muss beim Start umziehen
                await harness.objects.setObjectAsync('calendar-rules.0', { type: 'meta', common: { name: 'cache', type: 'meta.user' }, native: {} });
                await harness.objects.writeFileAsync('calendar-rules.0', 'cache/calendar.json', JSON.stringify({ raw: ics, fetchedAt: 1 }));
                await harness.startAdapterAndWait();
            });
            after(() => server.close());

            it('liest den Kalender, legt Objekte an und rechnet die Regel', async function () {
                this.timeout(40000);
                // Direkt nach dem Start steht der Status schon auf ok (noch kein Fehler), obwohl kein Abruf stattfand;
                // verlaesslich ist erst lastSuccess
                expect(await waitFor(harness, 'calendar.lastSuccess', v => !!v)).to.be.a('string');
                expect(await waitFor(harness, 'calendar.status', v => v === 'ok')).to.equal('ok');
                expect(await stateVal(harness, 'calendar.eventCount')).to.be.greaterThan(2);
                const start = await waitFor(harness, 'rules.belegung.eventStart', v => !!v);
                expect(start).to.match(/^2026-12-04T13:00:00/);
                expect(await stateVal(harness, 'rules.belegung.count')).to.equal(1);
                expect(await stateVal(harness, 'status.summary')).to.equal('ok');
            });

            it('haelt den Zwischenspeicher ausserhalb des Dateispeichers', async () => {
                expect(await harness.objects.fileExists('calendar-rules.0', 'cache/calendar.json')).to.equal(false);
                expect(existsSync(path.join(harness.testDir, 'iobroker-data', 'calendar-rules.0', 'calendar.json'))).to.equal(true);
            });

            it('liefert keinen Titel ohne outputTitle und verwirft fehlerhafte Regeln', async () => {
                expect(await stateVal(harness, 'rules.belegung.title')).to.equal(undefined);
                expect(await stateVal(harness, 'rules.kaputt.active')).to.equal(undefined);
            });

            it('Ausfall der Quelle: degraded, dann error, Regeln bleiben', async function () {
                this.timeout(200000);
                mode = 'fail';
                // Intervall 1 min: zwei Fehler brauchen mehr Zeit; Ablauf wird im Podman-Lauf geprueft, hier nur der erste Fehler.
                await waitFor(harness, 'calendar.status', v => v === 'degraded' || v === 'error', 150000);
                expect(await stateVal(harness, 'rules.belegung.count')).to.equal(1);
                expect(await stateVal(harness, 'calendar.eventCount')).to.be.greaterThan(2);
            });
        });
    },
});
