// macOS legt auf exFAT-Laufwerken (externe SSD) zu jeder Datei eine AppleDouble-Datei «._name» an.
// Astro hielte src/pages/._index.astro für eine Seite und Vite für ein Modul; deshalb vor dev/build entfernen.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKIP = new Set(['node_modules', 'dist']);
let removed = 0;

function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const file = path.join(directory, entry.name);
        if (entry.name.startsWith('._')) { fs.rmSync(file, { force: true }); removed += 1; continue; }
        if (entry.isDirectory() && !SKIP.has(entry.name)) walk(file);
    }
}

walk(ROOT);
if (removed) console.log(`${removed} AppleDouble-Dateien entfernt.`);
