// Startet die Browsertests (Logik, Datenbank und Oberfläche) in einem headless Browser.
// Aufruf: node tests/run-browser-tests.mjs   (Browser über BROWSER=... überschreibbar)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// Die App kommt aus dem Build (dist/), die Testseiten und die rohen Module aus src/lib/ aus dem Repo.
const DIST = path.join(ROOT, 'dist');
if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    console.error('dist/ fehlt – zuerst «npm run build» ausführen (oder «npm test»).');
    process.exit(2);
}
const PORT = Number(process.env.PORT || 8788);
const TIMEOUT = Number(process.env.TIMEOUT || 180000);
const SEITEN = ['tests/test-runner.html', 'tests/db-tests.html', 'tests/ui-tests.html', 'tests/export-tests.html'];
const TYPES = {
    '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
    '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json'
};
const CANDIDATES = [
    process.env.BROWSER,
    '/Applications/Firefox.app/Contents/MacOS/firefox',
    '/Applications/Firefox Developer Edition.app/Contents/MacOS/firefox',
    '/usr/bin/firefox', '/usr/local/bin/firefox', '/snap/bin/firefox',
    'C:\\Program Files\\Mozilla Firefox\\firefox.exe',
    'C:\\Program Files (x86)\\Mozilla Firefox\\firefox.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'
].filter(Boolean);

const browser = CANDIDATES.find(candidate => fs.existsSync(candidate));
if (!browser) {
    console.error('Kein Firefox oder Chromium-Browser gefunden. BROWSER auf den Browserpfad setzen oder die Seiten manuell öffnen:');
    console.error(`  python3 -m http.server ${PORT}  und dann ${SEITEN.map(seite => `http://localhost:${PORT}/${seite}`).join(' bzw. ')}`);
    process.exit(2);
}

let melden = () => {};
const server = http.createServer((request, response) => {
    if (request.method === 'POST' && request.url === '/tests/result') {
        let body = '';
        request.on('data', chunk => { body += chunk; });
        request.on('end', () => { response.writeHead(204).end(); melden(body); });
        return;
    }
    const url = decodeURIComponent(request.url.split('?')[0]);
    const relative = url === '/' ? 'index.html' : url.replace(/^\/+/, '');
    const file = /^(tests|src)\//.test(relative) ? path.join(ROOT, relative) : path.join(DIST, relative);
    if (!file.startsWith(ROOT)) { response.writeHead(403).end('verboten'); return; }
    fs.readFile(file, (error, data) => {
        if (error) { response.writeHead(404).end('nicht gefunden'); return; }
        response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(data);
    });
});

await new Promise(resolve => server.listen(PORT, resolve));
console.log(`Testserver auf http://localhost:${PORT} – Browser: ${browser}`);
const chromium = /chrome|chromium|msedge|microsoft-edge/i.test(path.basename(browser));

let fehler = 0;
for (const seite of SEITEN) {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'schachtprotokoll-test-'));
    const ergebnis = new Promise(resolve => { melden = resolve; });
    const args = chromium
        ? ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking', `--user-data-dir=${profile}`, `http://localhost:${PORT}/${seite}`]
        : ['--headless', '-profile', profile, `http://localhost:${PORT}/${seite}`];
    const child = spawn(browser, args, { stdio: 'ignore', windowsHide: true });
    const exited = new Promise(resolve => child.once('close', resolve));
    const timer = setTimeout(() => melden(null), TIMEOUT);
    const ausgabe = await ergebnis;
    clearTimeout(timer);
    child.kill();
    let cleanupTimer;
    await Promise.race([exited, new Promise(resolve => { cleanupTimer = setTimeout(resolve, 5000); })]);
    clearTimeout(cleanupTimer);
    if (path.dirname(profile) === os.tmpdir() && path.basename(profile).startsWith('schachtprotokoll-test-')) {
        await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
    }

    console.log(`\n== ${seite}`);
    if (ausgabe === null) {
        console.error(`Zeitüberschreitung nach ${TIMEOUT} ms – keine Ergebnisse empfangen.`);
        fehler += 1;
        continue;
    }
    console.log(ausgabe);
    fehler += ausgabe.split('\n').filter(zeile => zeile.startsWith('FEHLER')).length;
}

server.close();
console.log(fehler === 0 ? '\nBrowsertests bestanden.' : `\n${fehler} Browsertests fehlgeschlagen.`);
process.exit(fehler === 0 ? 0 : 1);
