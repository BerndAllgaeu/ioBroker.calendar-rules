// Kleiner ICS-Server fuer die Testinstanz: node scripts/testserver.mjs [port]
// Steuerung: GET /_mode/<ok|404|500|hang|html> schaltet das Verhalten um; Basic-Auth user:pass.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const file = fileURLToPath(new URL('../test/fixtures/belegung.ics', import.meta.url));
const port = Number(process.argv[2]) || 8099;
let mode = 'ok';
createServer((req, res) => {
    if (req.url?.startsWith('/_mode/')) { mode = req.url.slice(7); res.end(`mode=${mode}\n`); return; }
    const auth = req.headers.authorization;
    if (auth !== `Basic ${Buffer.from('user:pass').toString('base64')}`) { res.writeHead(401).end(); return; }
    if (mode === '404') { res.writeHead(404).end(); return; }
    if (mode === '500') { res.writeHead(500).end(); return; }
    if (mode === 'hang') return;
    if (mode === 'html') { res.writeHead(200, { 'content-type': 'text/html' }).end('<html>Login</html>'); return; }
    res.writeHead(200, { 'content-type': 'text/calendar' }).end(readFileSync(file));
}).listen(port, () => console.log(`ICS-Server auf ${port}`));
