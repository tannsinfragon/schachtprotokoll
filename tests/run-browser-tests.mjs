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
const STRESS = process.argv.includes('--backup-stress');
const TIMEOUT = Number(process.env.TIMEOUT || (STRESS ? 900000 : 180000));
const FAIL_FAST = process.argv.includes('--fail-fast');
const SEITEN = STRESS ? ['tests/backup-stress.html?isolated=1'] : ['tests/test-runner.html', 'tests/db-tests.html', 'tests/ui-tests.html', 'tests/export-tests.html', 'tests/backup-tests.html'];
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
    if (STRESS && request.method === 'POST' && ['/tests/progress', '/tests/benchmark'].includes(request.url)) {
        let body = '';
        request.on('data', chunk => { body += chunk; });
        request.on('end', () => {
            try {
                const value = JSON.parse(body);
                if (request.url === '/tests/progress') console.log('Grössentest:', JSON.stringify(value));
                else {
                    const folder = path.join(ROOT, 'tests', 'results');
                    fs.mkdirSync(folder, { recursive: true });
                    fs.writeFileSync(path.join(folder, 'backup-stress.json'), JSON.stringify(value, null, 2) + '\n');
                }
                response.writeHead(204).end();
            } catch { response.writeHead(400).end(); }
        });
        return;
    }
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
    const logFile = path.join(profile, 'browser-stderr.log');
    let abschliessen;
    const ergebnis = new Promise(resolve => { melden = abschliessen = resolve; });
    const args = chromium
        ? ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking', ...(STRESS ? ['--enable-precise-memory-info', '--js-flags=--expose-gc'] : []), `--user-data-dir=${profile}`, `http://localhost:${PORT}/${seite}`]
        : ['--headless', '-profile', profile, `http://localhost:${PORT}/${seite}`];
    let child;
    let exited = Promise.resolve();
    const logHandle = fs.openSync(logFile, 'w');
    try {
        child = spawn(browser, args, { stdio: ['ignore', 'ignore', logHandle], windowsHide: true });
        exited = new Promise(resolve => {
            child.once('error', error => {
                abschliessen({ startError: `${error.code || error.name}: ${error.message}` });
            });
            child.once('close', (code, signal) => {
                abschliessen({ code, signal });
                resolve();
            });
        });
    } catch (error) {
        abschliessen({ startError: `${error.code || error.name}: ${error.message}` });
    } finally {
        fs.closeSync(logHandle);
    }
    const timer = setTimeout(() => abschliessen(null), TIMEOUT);
    const ausgabe = await ergebnis;
    clearTimeout(timer);
    if (child?.pid && child.exitCode === null && child.signalCode === null) child.kill();
    let cleanupTimer;
    await Promise.race([exited, new Promise(resolve => { cleanupTimer = setTimeout(resolve, 5000); })]);
    clearTimeout(cleanupTimer);
    const diagnostics = fs.readFileSync(logFile, 'utf8').trim().slice(-8000);
    if (path.dirname(path.resolve(profile)) === path.resolve(os.tmpdir()) && path.basename(profile).startsWith('schachtprotokoll-test-')) {
        await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
    }

    console.log(`\n== ${seite}`);
    if (typeof ausgabe !== 'string') {
        if (ausgabe === null) console.error(`Zeitüberschreitung nach ${TIMEOUT} ms – keine Ergebnisse empfangen.`);
        else if (ausgabe.startError) console.error(`Browser konnte nicht gestartet werden: ${ausgabe.startError}`);
        else console.error(`Browser wurde vor dem Testergebnis beendet (Exit-Code: ${ausgabe.code}, Signal: ${ausgabe.signal || 'keines'}).`);
        if (diagnostics) console.error(diagnostics);
        fehler += 1;
        break;
    }
    console.log(ausgabe);
    fehler += ausgabe.split('\n').filter(zeile => zeile.startsWith('FEHLER')).length;
    if (FAIL_FAST && fehler) break;
}

server.close();
console.log(fehler === 0 ? '\nBrowsertests bestanden.' : `\n${fehler} Browsertests fehlgeschlagen.`);
process.exit(fehler === 0 ? 0 : 1);
