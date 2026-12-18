// Startet die Browsertests (Logik, Datenbank und Oberfläche) in einem headless Browser.
// Aufruf: node tests/run-browser-tests.mjs   (Browser über BROWSER=... überschreibbar)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chromium as playwrightChromium } from 'playwright-core';
import { startTabletPage } from './tablet-emulation.mjs';
import { runTabletFlow } from './tablet-flow.mjs';
import { closeChromium, removeTestProfile } from './browser-profile.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// Die App kommt aus dem Build (dist/), die Testseiten und die rohen Module aus src/lib/ aus dem Repo.
const DIST = path.join(ROOT, 'dist');
if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    console.error('dist/ fehlt – zuerst «npm run build» ausführen (oder «npm test»).');
    process.exit(2);
}
const profileArg = process.argv.find(arg => arg.startsWith('--record-benchmark='));
const recordProfile = profileArg?.split('=')[1];
const tabletFlow = process.argv.includes('--tablet-flow');
if (profileArg && !['desktop', 'tablet', 'device'].includes(recordProfile)) throw new Error('Messprofil desktop, tablet oder device angeben.');
const PORT = Number(process.env.PORT || 0);
const STRESS = process.argv.includes('--backup-stress');
const BLOB_EXPORT = process.argv.includes('--export-stress=blob');
const EXPORT_STRESS = BLOB_EXPORT || process.argv.includes('--export-stress');
if (tabletFlow && (profileArg || STRESS || EXPORT_STRESS || process.argv.includes('--disk-profile') || process.argv.includes('--media-benchmark'))) {
    throw Error('Tablet-Ablauf separat starten.');
}
const TIMEOUT = Number(process.env.TIMEOUT || (STRESS || EXPORT_STRESS || recordProfile ? 900000 : 180000));
const FAIL_FAST = process.argv.includes('--fail-fast');
let SEITEN = ['tests/test-runner.html', 'tests/isolation-tests.html', 'db-test/tests/db-tests.html', 'tests/ui-tests.html', 'tests/export-tests.html', 'tests/backup-tests.html'];
let reportName;
if (tabletFlow) {
    SEITEN = [];
} else if (process.argv.includes('--media-benchmark')) {
    SEITEN = ['tests/export-tests.html?media'];
} else if (recordProfile) {
    SEITEN = ['tests/record-benchmark.html?profile=' + recordProfile];
    reportName = 'record-' + recordProfile + '.json';
} else if (EXPORT_STRESS) {
    SEITEN = ['tests/export-tests.html?stress' + (BLOB_EXPORT ? '&output=blob' : '')];
    if (BLOB_EXPORT) reportName = 'export-blob.json';
} else if (STRESS) {
    SEITEN = ['tests/backup-stress.html'];
    reportName = 'backup-stress.json';
}
const suite = process.argv.find(arg => arg.startsWith('--suite='))?.slice('--suite='.length);
if (suite !== undefined) {
    SEITEN = SEITEN.filter(page => path.basename(page.split('?')[0], '.html') === suite);
    if (!SEITEN.length) throw new Error(`Unbekannte Testsuite: ${suite}`);
}
const TYPES = {
    '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
    '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json'
};
const CANDIDATES = [
    process.env.BROWSER, process.env.CHROMIUM_BROWSER,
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

const isChromium = candidate => /chrome|chromium|msedge|microsoft-edge/i.test(path.basename(candidate));
const browser = CANDIDATES.find(candidate => fs.existsSync(candidate) && ((!tabletFlow && recordProfile !== 'tablet') || isChromium(candidate)));
if (!browser && recordProfile !== 'device') {
    console.error('Kein Firefox oder Chromium-Browser gefunden. BROWSER auf den Browserpfad setzen.');
    process.exit(2);
}

let melden = () => {};
const testRun = randomUUID();
const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    if (request.method === 'GET' && url.pathname === '/tests/session') {
        const valid = url.searchParams.get('run') === testRun;
        response.writeHead(valid ? 200 : 404, { 'cache-control': 'no-store', 'content-type': 'text/plain' }).end(valid ? testRun : '');
        return;
    }
    if (reportName && request.method === 'POST' && ['/tests/progress', '/tests/benchmark'].includes(request.url)) {
        let body = '';
        request.on('data', chunk => { body += chunk; });
        request.on('end', () => {
            try {
                const value = JSON.parse(body);
                if (request.url === '/tests/progress') console.log('Grössentest:', JSON.stringify(value));
                else if (process.argv.includes('--no-save')) console.log('Messbericht ohne Datei:', JSON.stringify(value));
                else {
                    const folder = path.join(ROOT, 'tests', 'results');
                    fs.mkdirSync(folder, { recursive: true });
                    fs.writeFileSync(path.join(folder, reportName), JSON.stringify(value, null, 2) + '\n');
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
    const pathname = decodeURIComponent(url.pathname);
    if (pathname === '/db-test/src/lib/config.js') {
        response.writeHead(200, { 'content-type': TYPES['.js'] }).end(
            'export * from "/src/lib/config.js"; export const DB_NAME = "schachtprotokollNextDatabaseTest";'
        );
        return;
    }
    const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/(?:db-test\/)?/, '');
    const file = /^(tests|src)\//.test(relative) ? path.join(ROOT, relative) : path.join(DIST, relative);
    if (!file.startsWith(ROOT)) { response.writeHead(403).end('verboten'); return; }
    fs.readFile(file, (error, data) => {
        if (error) { response.writeHead(404).end('nicht gefunden'); return; }
        response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(data);
    });
});

await new Promise(resolve => server.listen(PORT, '127.0.0.1', resolve));
const port = server.address().port;
const origin = 'http://localhost:' + port;
console.log('Testserver auf ' + origin);
const chromium = browser && isChromium(browser);

// Eine Chrome-Instanz, pro Suite ein leerer Kontext mit eigener IndexedDB und eigenem Cache.
// Grössenmessungen verwenden weiterhin ein Festplattenprofil für realistische Speicherquoten.
const useContexts = chromium && !STRESS && !EXPORT_STRESS && !recordProfile && !process.argv.includes('--disk-profile');
async function runInContext(instance, url) {
    const context = await instance.newContext();
    let timer;
    try {
        const page = await context.newPage();
        const result = new Promise(resolve => {
            melden = resolve;
            // Die Isolationstests provozieren in Unterfenstern absichtlich gesperrte Starts.
            // Das Testprotokoll prüft dort für jeden Aufruf den erwarteten Sperrgrund.
            if (new URL(url).pathname !== '/tests/isolation-tests.html') {
                page.on('pageerror', error => resolve('FEHLER ' + error.message));
            }
            page.once('crash', () => resolve('FEHLER Browserseite abgestürzt.'));
            timer = setTimeout(() => resolve('FEHLER Zeitüberschreitung ohne vollständiges Ergebnis.'), TIMEOUT);
        });
        await page.goto(url, { waitUntil: 'commit' });
        const report = await result;
        console.log(report);
        const errors = report.split('\n').filter(line => line.startsWith('FEHLER')).length;
        if (!errors && !/^ENDE\s+Durchlauf beendet: [1-9]\d* Prüfungen, 0 Fehler/m.test(report)) {
            throw new Error('Unvollständiges Testprotokoll.');
        }
        return errors;
    } finally {
        clearTimeout(timer);
        await context.close();
    }
}

async function runWithProfile(url) {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'schachtprotokoll-test-'));
    const logFile = path.join(profile, 'browser-stderr.log');
    let abschliessen;
    const ergebnis = new Promise(resolve => { melden = abschliessen = resolve; });
    const tablet = recordProfile === 'tablet';
    const debugPort = tablet || process.platform === 'win32';
    const args = chromium
        ? ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking', ...(STRESS ? ['--enable-precise-memory-info', '--js-flags=--expose-gc'] : []), `--user-data-dir=${profile}`, ...(debugPort ? ['--remote-debugging-port=0'] : []), tablet ? 'about:blank' : url]
        : ['--headless', '-profile', profile, url];
    let child, tabletSession;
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
        if (tablet) tabletSession = await startTabletPage(profile, url, child);
    } catch (error) {
        abschliessen({ startError: `${error.code || error.name}: ${error.message}` });
    } finally {
        fs.closeSync(logHandle);
    }
    const timer = setTimeout(() => abschliessen(null), TIMEOUT);
    const ausgabe = await ergebnis;
    clearTimeout(timer);
    if (typeof ausgabe === 'string') {
        console.log(ausgabe);
    } else {
        if (ausgabe === null) console.error(`Zeitüberschreitung nach ${TIMEOUT} ms – keine Ergebnisse empfangen.`);
        else if (ausgabe.startError) console.error(`Browser konnte nicht gestartet werden: ${ausgabe.startError}`);
        else console.error(`Browser wurde vor dem Testergebnis beendet (Exit-Code: ${ausgabe.code}, Signal: ${ausgabe.signal || 'keines'}).`);
    }
    const closing = performance.now();
    tabletSession?.close();
    if (chromium && debugPort && child?.pid && child.exitCode === null) await closeChromium(profile, exited);
    if (child?.pid && child.exitCode === null && child.signalCode === null) child.kill();
    let cleanupTimer;
    const closed = await Promise.race([exited.then(() => true), new Promise(resolve => { cleanupTimer = setTimeout(() => resolve(false), 5000); })]);
    clearTimeout(cleanupTimer);
    if (typeof ausgabe !== 'string') {
        const diagnostics = fs.readFileSync(logFile, 'utf8').trim().slice(-8000);
        if (diagnostics) console.error(diagnostics);
    }
    const cleanup = performance.now();
    await removeTestProfile(profile);
    console.log(`Browserende ${closed ? Math.round(cleanup - closing) + ' ms' : 'nicht bestätigt'}, Profilbereinigung ${Math.round(performance.now() - cleanup)} ms, Profil ${fs.existsSync(profile) ? 'verblieben' : 'entfernt'}.`);
    if (typeof ausgabe !== 'string') return { aborted: true, errors: 1 };
    return { aborted: false, errors: ausgabe.split('\n').filter(line => line.startsWith('FEHLER')).length };
}

let fehler = 0;
let instance;
try {
    if (useContexts) instance = await playwrightChromium.launch({ executablePath: browser, headless: true });
    if (tabletFlow) await runTabletFlow(instance, origin);
    for (const seite of SEITEN) {
        const testUrl = new URL(seite, origin);
        testUrl.searchParams.set('testRun', testRun);
        console.log(`\n== ${seite}`);
        if (instance) {
            fehler += await runInContext(instance, testUrl.href);
            if (FAIL_FAST && fehler) break;
            continue;
        }
        if (recordProfile === 'device') {
            const result = new Promise(resolve => { melden = resolve; });
            console.log(`USB-Portweiterleitung mit adb reverse tcp:${port} tcp:${port}\nAuf dem Gerät öffnen: ${testUrl.href}`);
            const timer = setTimeout(() => melden('FEHLER Zeitüberschreitung bei der Gerätemessung.'), TIMEOUT);
            const report = await result;
            clearTimeout(timer);
            console.log(report);
            if (!report.startsWith('OK ')) fehler++;
            break;
        }
        const result = await runWithProfile(testUrl.href);
        fehler += result.errors;
        if (result.aborted || (FAIL_FAST && fehler)) break;
    }
} finally {
    server.close();
    await instance?.close();
}
console.log(fehler === 0 ? '\nBrowsertests bestanden.' : `\n${fehler} Browsertests fehlgeschlagen.`);
process.exit(fehler === 0 ? 0 : 1);
