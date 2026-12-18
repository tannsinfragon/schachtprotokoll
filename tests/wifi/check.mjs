import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright-core';
import { DB_NAME } from '../../src/lib/config.js';
import { buildMeasurement } from './build.mjs';
import { loadReports } from './reports.mjs';
import { startMeasurement } from './server.mjs';

const useWebKit = process.argv.includes('--webkit');
const bundle = await buildMeasurement();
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
    page.on('console', message => {
        if (message.type() === 'error') console.error(message.text());
    });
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
        const tx = IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction = function (...args) {
            const result = tx.apply(this, args);
            result.addEventListener('abort', () => console.error('Abbruch ' + args + ' ' + result.error?.message));
            return result;
        };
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
    // Die erste Bestätigung geht nach der Speicherung verloren.
    await page.route('**/report', async route => {
        const saved = await route.fetch();
        assert.equal(saved.status(), 204);
        await route.abort();
    }, { times: 1 });
    await page.fill('#device', useWebKit ? 'WebKit Test' : 'Chrome Test');
    await page.locator('form button').click();
    await page.waitForFunction(() => !document.querySelector('#retry').hidden ||
        document.querySelector('#status').textContent.startsWith('Abgebrochen'), null, { timeout: 120000 });
    assert.ok(await page.isVisible('#retry'), await page.textContent('#status'));
    await page.click('#retry');
    await page.waitForSelector('text=15 Messungen auf dem PC gespeichert.');
    assert.equal(await page.locator('tbody tr').count(), 3);
    const reports = await loadReports(directory);
    assert.equal(reports.length, 1);
    assert.equal(reports[0].samples.length, 15);
    assert.deepEqual(await page.evaluate(async () => (await indexedDB.databases()).map(db => [db.name, db.version])), [[DB_NAME, 1]]);
    await page.goto(server.dashboard);
    assert.equal(await page.locator('tbody tr').count(), 3);
    console.log('Gerätetest bestanden. Getrennte Datenbank, 15 Messungen, erneute Übertragung und PC-Vergleich geprüft.');
} finally {
    await browser?.close();
    server?.close();
    await rm(directory, { recursive: true, force: true });
}
