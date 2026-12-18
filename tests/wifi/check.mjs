import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright-core';
import { Uint8ArrayReader, Uint8ArrayWriter, ZipReader } from '@zip.js/zip.js';
import { DB_NAME } from '../../src/lib/config.js';
import { buildMeasurement } from './build.mjs';
import { loadReports, validReport } from './reports.mjs';
import { startMeasurement } from './server.mjs';

const useWebKit = process.argv.includes('--webkit');
async function packagedFiles() {
    const zip = new ZipReader(new Uint8ArrayReader(await readFile('schacht-geraetetest.zip')), { useWebWorkers: false });
    const files = new Map();
    try {
        for (const entry of await zip.getEntries()) {
            if (entry.filename === 'Anleitung.txt') continue;
            assert.ok(entry.filename.startsWith('schacht-test/') && !entry.filename.includes('..'));
            files.set(entry.filename.slice('schacht-test/'.length), await entry.getData(new Uint8ArrayWriter(), { checkSignature: true }));
        }
    } finally { await zip.close(); }
    return { base: '/intern/schacht-test/', files };
}

const downloadOnly = process.argv.includes('--package');
const bundle = downloadOnly ? await packagedFiles() : await buildMeasurement();
const directory = await mkdtemp(join(tmpdir(), 'schacht-wlan-'));
let server, browser;
try {
    server = await startMeasurement({ host: '127.0.0.1', directory, ...bundle });
    const tablet = {
        isMobile: true, hasTouch: true, viewport: { width: 1024, height: 768 },
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'
    };
    // WebKit braucht für grosse IndexedDB-Blobs ein Profil mit Festplattenspeicher.
    browser = useWebKit ? await webkit.launchPersistentContext(join(directory, 'webkit'), tablet)
        : await chromium.launch(process.env.CHROMIUM_BROWSER ? { executablePath: process.env.CHROMIUM_BROWSER } : { channel: 'chrome' });
    const page = useWebKit ? browser.pages()[0] : await browser.newPage(tablet);
    page.on('pageerror', error => console.error(error.message));
    page.on('response', response => {
        if (response.status() >= 400) console.error('HTTP', response.status(), new URL(response.url()).pathname);
    });
    // WebKit unter Windows kann selbst die Rückschleife über den Systemproxy
    // aufrufen. Alle Antworten direkt von den beiden lokalen Testservern holen.
    if (useWebKit) {
        const local = [server.dashboard, new URL(server.url).origin];
        await page.route('**/*', async route => {
            if (!local.includes(new URL(route.request().url()).origin)) return route.abort();
            await route.fulfill({ response: await route.fetch({ maxRedirects: 0 }) });
        });
    }
    await page.addInitScript(() => {
        // Auf einer HTTP-Adresse im WLAN sind diese APIs nicht verfügbar.
        delete Crypto.prototype.randomUUID;
        delete Navigator.prototype.userAgentData;
        Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
    });
    const dashboard = await page.goto(server.dashboard);
    assert.equal(dashboard.status(), 200);
    assert.equal(await page.locator('svg').count(), 1);
    assert.equal(await page.locator('a').getAttribute('href'), server.url);
    await page.goto(server.url);
    await page.waitForSelector('form button:enabled', { timeout: 8000 });
    assert.equal(await page.inputValue('#device'), 'iPad');
    // Eine vorhandene Arbeitsdatenbank darf weder geöffnet noch gelöscht werden.
    await page.evaluate(name => new Promise((resolve, reject) => {
        const request = indexedDB.open(name, 1);
        request.onupgradeneeded = () => request.result.createObjectStore('geschützt');
        request.onsuccess = () => { request.result.close(); resolve(); };
        request.onerror = () => reject(request.error);
    }), DB_NAME);
    const uploads = [];
    page.on('request', request => { if (request.method() === 'POST') uploads.push(request.url()); });
    // Die erste Bestätigung geht nach der Speicherung verloren.
    if (!downloadOnly) await page.route('**/report', async route => {
        const saved = await route.fetch();
        assert.equal(saved.status(), 204);
        await route.abort();
    }, { times: 1 });
    await page.fill('#device', useWebKit ? 'WebKit Test' : 'Chrome Test');
    await page.locator('form button').click();
    await page.waitForFunction(() => !document.querySelector('#download').hidden ||
        document.querySelector('#status').textContent.startsWith('Abgebrochen'), null, { timeout: 120000 });
    assert.ok(await page.isVisible('#download'), await page.textContent('#status'));
    const received = page.waitForEvent('download');
    await page.click('#download');
    const file = await received;
    const saved = JSON.parse(await readFile(await file.path(), 'utf8'));
    assert.ok(validReport(saved));
    assert.equal(file.suggestedFilename(), saved.runId + '.json');
    if (downloadOnly) {
        assert.deepEqual(uploads, []);
        assert.ok(await page.isHidden('#retry'));
        assert.deepEqual(await loadReports(directory), []);
    } else {
        await page.click('#retry');
        await page.waitForSelector('text=15 Messungen auf dem PC gespeichert.');
        assert.deepEqual(await loadReports(directory), [saved]);
    }
    assert.equal(await page.locator('tbody tr').count(), 3);
    assert.deepEqual(await page.evaluate(async () => (await indexedDB.databases()).map(db => [db.name, db.version])), [[DB_NAME, 1]]);
    await page.goto(server.dashboard);
    assert.equal(await page.locator('tbody tr').count(), downloadOnly ? 0 : 3);
    console.log(downloadOnly ? 'Testpaket bestanden. 15 Messungen als Datei, kein Upload.'
        : 'Gerätetest bestanden. Getrennte Datenbank, 15 Messungen, Download, erneute Übertragung und PC-Vergleich geprüft.');
} finally {
    await browser?.close();
    server?.close();
    await rm(directory, { recursive: true, force: true });
}
