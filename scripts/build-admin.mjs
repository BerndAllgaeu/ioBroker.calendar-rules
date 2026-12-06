// Baut die React-Oberflaeche (src-admin, Vite) und legt sie nach admin/ (tab_m.html, assets/).
import { execSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const run = cmd => execSync(cmd, { cwd: 'src-admin', stdio: 'inherit' });
if (!existsSync('src-admin/node_modules')) {
    run('npm ci');
}
run('npx vite build');
rmSync('admin/assets', { recursive: true, force: true });
cpSync('src-admin/build/assets', 'admin/assets', { recursive: true });
// socket.io-Lader des Admins statt des Vite-Dev-Ladeskripts
const loader = /<script>\s*(?:var|const|let)\s+script\s*=\s*document\.createElement\(["']script["']\)[\s\S]*?<\/script>/;
const html = readFileSync('src-admin/build/tab_m.html', 'utf8').replace(loader, '<script type="text/javascript" src="./../../lib/js/socket.io.js"></script>');
writeFileSync('admin/tab_m.html', html);
