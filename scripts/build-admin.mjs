// Baut den Regel-Editor (src-admin, Vite, Module Federation) und legt ihn nach admin/custom/ (customComponents.js, mf-manifest.json, assets/).
import { execSync } from 'node:child_process';
import { cpSync, existsSync, rmSync } from 'node:fs';

const run = cmd => execSync(cmd, { cwd: 'src-admin', stdio: 'inherit' });
if (!existsSync('src-admin/node_modules')) {
    run('npm ci');
}
run('npx vite build');
// Nur der erzeugte Editor wird ersetzt; jsonConfig.json, Uebersetzungen und Icon sind Quelltext
rmSync('admin/custom', { recursive: true, force: true });
// Der Admin braucht den Einstieg, das Manifest (GUI-API-Generation) und die Chunks, die der Einstieg relativ nachlaedt.
// Typen (@mf-types), index.html und mf-stats.json sind nur fuer die Entwicklung.
for (const file of ['customComponents.js', 'mf-manifest.json']) {
    cpSync(`src-admin/build/${file}`, `admin/custom/${file}`);
}
cpSync('src-admin/build/assets', 'admin/custom/assets', { recursive: true });
