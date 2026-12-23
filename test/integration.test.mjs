import path from 'node:path';
import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tests } from '@iobroker/testing';
import { expect } from 'chai';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// Die Termine der Fixture wandern mit: ihr erster Tag (04.12.2026) liegt immer eine Woche nach heute
const DAY = 86400000;
const today = new Date();
const arrival = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7, 14);
const shift = Math.round((Date.UTC(arrival.getFullYear(), arrival.getMonth(), arrival.getDate()) - Date.UTC(2026, 11, 4)) / DAY);
const ics = readFileSync(path.join(root, 'test/fixtures/belegung.ics'), 'utf8').replace(/\b(2026|2027)(\d\d)(\d\d)\b/g, (_, y, m, d) =>
    new Date(Date.UTC(Number(y), Number(m) - 1, Number(d) + shift)).toISOString().slice(0, 10).replaceAll('-', ''),
);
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

// Geprueft wird gegen den verschobenen Anreisetag, nicht gegen active.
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
                            { enabled: true, id: 'frei', name: 'Frei', type: 'gap', source: 'belegung', minLengthMin: 60 },
                            { enabled: false, id: 'aus', name: 'Aus', condition: '' },
                        ],
                    },
                });
                // Zustand aus der Zeit, als die Regel noch aktiv war
                await harness.states.setStateAsync('calendar-rules.0.rules.aus.active', { val: true, ack: true });
                // Vom Nutzer umbenannter Kanal: der Name muss den Start überstehen
                await harness.objects.setObjectAsync('calendar-rules.0.rules.frei', { type: 'channel', common: { name: 'Meine Lücken' }, native: { cfgName: 'Frei' } });
                // Zwischenspeicher alter Versionen im Dateispeicher: muss beim Start umziehen
                await harness.objects.setObjectAsync('calendar-rules.0', { type: 'meta', common: { name: 'cache', type: 'meta.user' }, native: {} });
                await harness.objects.writeFileAsync('calendar-rules.0', 'cache/calendar.json', JSON.stringify({ raw: ics, fetchedAt: 1 }));
                await harness.startAdapterAndWait();
            });
            after(() => server.close());

            it('behält vom Nutzer geänderte Kanalnamen', async function () {
                await waitFor(harness, 'rules.frei.count', v => v !== undefined);
                const frei = await harness.objects.getObjectAsync('calendar-rules.0.rules.frei');
                expect(frei.common.name).to.equal('Meine Lücken');
                const belegung = await harness.objects.getObjectAsync('calendar-rules.0.rules.belegung');
                expect(belegung.common.name).to.equal('Belegung');
                expect(belegung.native.cfgName).to.equal('Belegung');
            });

            it('liest den Kalender, legt Objekte an und rechnet die Regel', async function () {
                this.timeout(40000);
                // Direkt nach dem Start steht der Status schon auf ok (noch kein Fehler), obwohl kein Abruf stattfand;
                // verlaesslich ist erst lastSuccess
                expect(await waitFor(harness, 'calendar.lastSuccess', v => !!v)).to.be.a('string');
                expect(await waitFor(harness, 'calendar.status', v => v === 'ok')).to.equal('ok');
                expect(await stateVal(harness, 'calendar.eventCount')).to.be.greaterThan(2);
                const start = await waitFor(harness, 'rules.belegung.eventStart', v => !!v);
                expect(start).to.equal(arrival.toISOString());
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

            it('setzt eine deaktivierte Regel auf inaktiv', async () => {
                expect(await waitFor(harness, 'rules.aus.active', v => v === false)).to.equal(false);
                expect(await stateVal(harness, 'rules.aus.phase')).to.equal('none');
                expect(await stateVal(harness, 'rules.aus.count')).to.equal(0);
            });

            it('rechnet die Luecken-Regel aus den Fenstern der Quelle', async () => {
                // ein Fenster in der Quelle: davor und danach je eine offene Luecke
                expect(await waitFor(harness, 'rules.frei.count', v => v === 2)).to.equal(2);
                expect(await stateVal(harness, 'rules.frei.active')).to.be.a('boolean');
                expect(await stateVal(harness, 'rules.frei.title')).to.equal(undefined);
            });

            it('liefert eine Timeline fuer ungespeicherte Regeln ueber sendTo', async () => {
                await waitFor(harness, 'calendar.lastSuccess', value => !!value);
                const at = arrival.getTime() - 60 * 60000;
                const response = await new Promise(resolve => harness.sendTo('calendar-rules.0', 'timeline', {
                    start: at - DAY, end: at + 14 * DAY, at,
                    rules: [
                        { id: 'test', name: 'Test', condition: 'ganztägig und nicht status ist "CANCELLED"', leadMin: 120, anchorStart: '14:00', anchorEnd: '10:00' },
                        { id: 'frei', name: 'Frei', type: 'gap', source: 'test', minLengthMin: 60 },
                    ],
                }, resolve));
                expect(response.errors).to.deep.equal([]);
                expect(response.rules[0].active).to.equal(true);
                expect(response.rules[0].phase).to.equal('lead');
                expect(response.rules[0].current.parts[0].title).to.equal('');
                expect(response.rules[1].active).to.equal(false);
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
