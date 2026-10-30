// Holt den Build des BKW-Designsystems Fuse (https://fuse.bkw.com) nach public/vendor/fuse/. Ein npm-Paket
// gibt es nicht öffentlich; die App braucht die Dateien ohnehin lokal, damit sie offline läuft.
// Ausgehend vom Loader und dem CSS folgt das Skript allen relativen Verweisen (Chunks, Schriften).
// Aufruf: node scripts/fuse-holen.mjs – danach Änderungen prüfen, testen und committen.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'https://fuse.bkw.com/design-system/';
const OUT = fileURLToPath(new URL('../public/vendor/fuse/', import.meta.url));
const START = ['design-system.esm.js', 'design-system.css'];
// Nur WOFF2: alle Zielbrowser können es, die WOFF-Fallbacks würden den Offline-Cache verdoppeln.
const SKIP = file => file.endsWith('.woff');

const seen = new Set();
const queue = [...START];
const files = new Map();
while (queue.length) {
    const file = path.posix.normalize(queue.shift());
    if (seen.has(file) || file.startsWith('..') || SKIP(file)) continue;
    seen.add(file);
    const response = await fetch(new URL(file.split('/').map(encodeURIComponent).join('/'), BASE));
    if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
    const data = Buffer.from(await response.arrayBuffer());
    files.set(file, data);
    if (!/\.(js|css)$/.test(file)) continue;
    const text = data.toString('utf8');
    const directory = path.posix.dirname(file);
    const refs = [
        ...text.matchAll(/["'](\.{1,2}\/[^"'\s?#]+\.(?:js|css|woff2?|svg|json|png))["']/g),
        ...text.matchAll(/url\(["']?([^"')]+)["']?\)/g)
    ].map(match => match[1]).filter(ref => !/^(data:|https?:|#|\/)/.test(ref));
    // Der Stencil-Loader nennt die Komponenten-Chunks nur beim Namen («p-1234abcd»), ohne Pfad.
    for (const match of text.matchAll(/\["(p-[0-9a-f]{8})",\[\[/g)) refs.push(`./${match[1]}.entry.js`);
    for (const ref of refs) queue.push(path.posix.join(directory, ref));
}

fs.rmSync(OUT, { recursive: true, force: true });
for (const [file, data] of files) {
    fs.mkdirSync(path.join(OUT, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(OUT, file), data);
}
fs.writeFileSync(path.join(OUT, 'QUELLE.txt'), `${BASE}\nGeholt am ${new Date().toISOString().slice(0, 10)} mit scripts/fuse-holen.mjs\n`);
console.log(`${files.size} Dateien nach public/vendor/fuse/ geschrieben.`);
