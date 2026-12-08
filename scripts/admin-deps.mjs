// Installiert die Abhaengigkeiten der Oberflaeche, falls sie fehlen: Lint und Typpruefung brauchen deren Typen.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';

if (!existsSync('src-admin/node_modules')) {
    execSync('npm ci', { cwd: 'src-admin', stdio: 'inherit' });
}
