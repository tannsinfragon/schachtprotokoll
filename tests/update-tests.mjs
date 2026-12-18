import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

// Eigenes Browserprofil und eigener Webserver: Die produktive IndexedDB bleibt unberührt.
const root = path.resolve(fileURLToPath(new URL('../dist/', import.meta.url)));
if (!fs.existsSync(path.join(root, 'index.html'))) throw Error('dist/ fehlt; zuerst npm run build ausführen.');
const chrome = [
    process.env.CHROMIUM_BROWSER,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'
].filter(Boolean).find(candidate => fs.existsSync(candidate));
if (!chrome) throw Error('Chromium-Browser fehlt. Pfad über CHROMIUM_BROWSER setzen.');
const mime = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.svg':'image/svg+xml', '.png':'image/png', '.woff2':'font/woff2', '.ttf':'font/ttf' };
let version = 'one';
const legacy = process.argv.includes('legacy');
const withoutDisplays = process.argv.includes('optional');
const displayIds = ['storage-status', 'project-context', 'overview-summary', 'form-location', 'review-meta', 'trash-retention', 'move-summary', 'confirm-dialog-message', 'damage-level-note', 'form-title', 'form-back-label', 'step-counter', 'save-status', 'trash-count', 'filter-count', 'selection-count', 'progress-track', 'step-position', 'photo-viewer-count', 'export-scope', 'toast', 'insecure-banner', 'backup-hint', 'project-form-errors', 'review-hints', 'review-content', 'nummer-hint', 'project-dialog-title', 'line-dialog-title'];
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const file = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (error, bytes) => {
        if (error) { res.writeHead(404).end(); return; }
        if (url.pathname === '/' || url.pathname === '/index.html') {
            let html = bytes.toString().replace('<html ', `<html data-check-build="${version}" `);
            if (withoutDisplays) {
                const pattern = new RegExp(`<([\\w-]+)\\b(?=[^>]*\\bid="(?:${displayIds.join('|')})")[^>]*>[\\s\\S]*?<\\/\\1>`, 'g');
                html = html.replace(pattern, '');
            }
            bytes = Buffer.from(html);
        }
        if (url.pathname === '/service-worker.js') {
            let source = bytes.toString().replace(/const VERSION = '[^']+'/, `const VERSION = 'test-${version}'`);
            if (legacy && version === 'one') source = source.replace('missing, supportsManualUpdates: true', 'missing');
            if (!legacy && version === 'two') source = source.replace('event.waitUntil(self.skipWaiting()); return;', 'event.waitUntil(new Promise(resolve => setTimeout(resolve, 1200)).then(() => self.skipWaiting())); return;');
            bytes = Buffer.from(source);
        }
        res.writeHead(200, { 'content-type':mime[path.extname(file)] || 'application/octet-stream', 'cache-control':'no-cache', vary:'Origin' });
        res.end(bytes);
    });
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://localhost:${server.address().port}`;
let browser;
try {
    browser = await chromium.launch({ executablePath: chrome, headless: true });
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    context.on('page', tab => tab.on('pageerror', error => errors.push(error.message)));
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    const evaluate = expression => page.evaluate(expression);
    const waitFor = async (expression, label) => {
        const end = Date.now() + 30000;
        while (Date.now() < end) {
            try { if (await evaluate(expression)) return; } catch { /* Dokument wechselt beim Update. */ }
            await new Promise(resolve => setTimeout(resolve, 150));
        }
        const state = await evaluate(`({
            build: document.documentElement.dataset.checkBuild,
            phase: document.documentElement.dataset.appStage,
            route: location.hash,
            error: document.querySelector('#error-banner')?.hidden ? '' : document.querySelector('#error-message')?.textContent,
            dialog: document.querySelector('dialog[open]')?.id,
            updateDisabled: document.querySelector('#app-update')?.disabled
        })`).catch(() => null);
        throw Error(`Zeitüberschreitung bei «${label}» ${JSON.stringify(state)}`);
    };
    await waitFor("document.documentElement.dataset.appReady==='true' && document.documentElement.dataset.offlineReady==='true' && navigator.serviceWorker.controller",'Erstinstallation');
    if (withoutDisplays) {
        const remaining = await evaluate(`${JSON.stringify(displayIds)}.filter(id => document.getElementById(id))`);
        if (remaining.length) throw Error('Testanzeigen wurden nicht entfernt: ' + remaining.join(', '));
        console.log(`${displayIds.length} Anzeigen entfernt; App gestartet`);
    }
    if (await evaluate("!document.querySelector('#app-update').hidden")) throw Error('Updateknopf erscheint ohne Update');
    await evaluate("caches.keys().then(k=>caches.open(k.find(x=>x.startsWith('schachtprotokoll-next-')))).then(c=>c.put('/datei-aus-vorversion.js',new Response('Vorversion'))).then(()=>true)");
    console.log('Erstinstallation und Offline-Cache bereit');
    version='two';
    await evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update()).then(()=>true)");
    await waitFor("!document.querySelector('#app-update').hidden",'Updateknopf erscheint');
    if (await evaluate("document.documentElement.dataset.checkBuild") !== 'one') throw Error('Update wurde ohne Aktion geladen');
    const waiting = await evaluate("navigator.serviceWorker.getRegistration().then(r=>!!r.waiting)");
    if (!legacy && !waiting) throw Error('Neuer Worker wartet nicht');
    if (legacy && waiting) throw Error('Umstieg von älterem Worker blockiert');
    console.log(legacy ? 'Umstieg von älterer Version bereit' : 'Neue Version erkannt und wartet auf Bestätigung');
    await evaluate("document.querySelector('[data-action=new-project]').click()");
    await waitFor("document.querySelector('#project-dialog').open",'Projektdialog');
    await evaluate("document.querySelector('#app-update').click()");
    await new Promise(r=>setTimeout(r,300));
    if (await evaluate("document.documentElement.dataset.checkBuild") !== 'one') throw Error('Update trotz offenem Dialog');
    if (withoutDisplays) {
        await evaluate("document.querySelector('#project-name').value='Updateprüfung';document.querySelector('#project-startdatum').value='2026-12-31';document.querySelector('#project-enddatum').value='2026-01-01';document.querySelector('#project-form').requestSubmit()");
        await waitFor("!document.querySelector('#error-banner').hidden && document.querySelector('#project-dialog').open",'Validierung ohne Hinweiscontainer');
        await evaluate("document.querySelector('[data-action=dismiss-error]').click();document.querySelector('#project-startdatum').value='';document.querySelector('#project-enddatum').value=''");
    }
    await evaluate("document.querySelector('#project-name').value='Updateprüfung';document.querySelector('#project-form').requestSubmit()");
    await waitFor("!!document.querySelector('.project-card')",'Projekt erstellt');
    await evaluate("document.querySelector('[data-open=project]').click()");
    await waitFor("!document.querySelector('#overview-view').hidden",'Projekt geöffnet');
    await evaluate("document.querySelector('#records-empty [data-action=new-record]').click()");
    await waitFor("!document.querySelector('#form-view').hidden",'Schacht geöffnet');
    if (withoutDisplays) {
        if (!await evaluate("document.querySelector('#form-view').getAttribute('aria-label')")) throw Error('Formular ohne Überschrift hat keinen zugänglichen Namen');
        await evaluate("document.querySelector('[data-go-step=\\\"8\\\"]').click()");
        await waitFor("!document.querySelector('[data-step=\\\"8\\\"]').hidden",'Kontrolle ohne Zusatztext');
        await evaluate("document.querySelector('[data-go-step=\\\"1\\\"]').click()");
        await waitFor("!document.querySelector('[data-step=\\\"1\\\"]').hidden",'Formular nach Kontrolle');
        await evaluate("document.querySelector('#form-view [data-action=show-overview]').click()");
        await waitFor("!document.querySelector('#overview-view').hidden",'Übersicht ohne Zusatztexte');
        await evaluate("document.querySelector('#export-open').click()");
        await waitFor("document.querySelector('#export-dialog').open",'Exportdialog ohne Zusatztext');
        await evaluate("document.querySelector('[data-action=close-export]').click()");
        await waitFor("!document.querySelector('#export-dialog').open",'Exportdialog geschlossen');
        await evaluate("document.querySelector('[data-open=record] [data-open-trigger]').click()");
        await waitFor("!document.querySelector('#form-view').hidden",'Schacht erneut geöffnet');
        await evaluate("document.querySelector('[data-sketch-action=clear]').click()");
        await waitFor("document.querySelector('#confirm-dialog').open",'Bestätigung ohne separaten Text');
        if (!await evaluate("document.querySelector('#confirm-dialog-title').textContent.includes('Die aktuelle Skizze')")) throw Error('Bestätigungstext fehlt');
        await evaluate("document.querySelector('[data-action=confirm-cancel]').click()");
        await waitFor("!document.querySelector('#confirm-dialog').open",'Bestätigung geschlossen');
    }
    await evaluate("(()=>{window.__originalTransaction=IDBDatabase.prototype.transaction;IDBDatabase.prototype.transaction=function(stores,mode,...rest){if(mode==='readwrite')throw new DOMException('Test','QuotaExceededError');return window.__originalTransaction.call(this,stores,mode,...rest)};const e=document.querySelector('[data-field=\\\"allgemein.gemeinde\\\"]');e.value='Updateprüfung Gemeinde';e.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#app-update').click()})()");
    await waitFor("(document.querySelector('#save-status')?.textContent==='Nicht gespeichert' || (!document.querySelector('#save-status') && !document.querySelector('#error-banner').hidden)) && !document.querySelector('#app-update').disabled",'Fehlgeschlagenes Speichern');
    if (await evaluate("document.documentElement.dataset.checkBuild") !== 'one') throw Error('Update trotz fehlgeschlagenem Speichern');
    await evaluate("IDBDatabase.prototype.transaction=window.__originalTransaction;document.querySelector('#app-update').click()");
    if (!legacy) {
        await waitFor("(!document.querySelector('#save-status') || document.querySelector('#save-status').textContent.startsWith('Gespeichert')) && document.querySelector('#app-update').disabled",'Update wartet auf Aktivierung');
        await evaluate("document.querySelector('#project-dialog').showModal()");
        await waitFor("document.querySelector('#project-dialog').open && !document.querySelector('#app-update').disabled",'Offener Dialog verhindert Neustart');
        if (await evaluate("document.documentElement.dataset.checkBuild") !== 'one') throw Error('Neustart trotz nachträglich geöffnetem Dialog');
        await evaluate("document.querySelector('#project-dialog').close();document.querySelector('#app-update').click()");
    }
    await waitFor("document.documentElement.dataset.checkBuild==='two' && document.documentElement.dataset.appReady==='true' && !document.querySelector('#form-view').hidden",'Update installiert');
    if (await evaluate("document.querySelector('[data-field=\\\"allgemein.gemeinde\\\"]').value") !== 'Updateprüfung Gemeinde') throw Error('Änderung wurde nicht gespeichert');
    if (await evaluate("fetch('/datei-aus-vorversion.js').then(r=>r.text())") !== 'Vorversion') throw Error('Datei für einen älteren Tab fehlt');
    console.log('Update installiert; offene Eingabe nach Neustart erhalten');

    await waitFor("document.documentElement.dataset.offlineReady==='true'", 'Offline-Dateien der neuen Version');
    if (!withoutDisplays && !legacy) {
        const other = await context.newPage();
        await other.goto(page.url());
        await other.locator('html[data-app-ready=true]').waitFor();
        const street = '[data-field="allgemein.strasse"]';
        await other.locator(street).fill('Stand aus Tab B');
        await other.locator('#form-view [data-action=show-overview]').click();
        await other.locator('#overview-view').waitFor();
        await page.locator(street).fill('Lokaler Entwurf');
        await page.locator('#record-compare').click();
        await page.locator('#conflict-load').waitFor();
        const text = await page.locator('#conflict-rows').textContent();
        assert.match(text, /Lokaler Entwurf/);
        assert.match(text, /Stand aus Tab B/);
        await page.locator('#conflict-load').click();
        await page.locator('#confirm-dialog-submit').click();
        await page.locator('#conflict-dialog').waitFor({ state: 'hidden' });
        assert.equal(await page.locator(street).inputValue(), 'Stand aus Tab B');
        await other.close();
        console.log('Zwei Tabs im selben Kontext erkennen und lösen den Speicherkonflikt');
    }
    await context.setOffline(true);
    await new Promise(resolve => server.close(resolve));
    await page.reload();
    await waitFor("document.documentElement.dataset.checkBuild==='two' && document.documentElement.dataset.appReady==='true' && !document.querySelector('#form-view').hidden",'Offline-Neustart');
    assert.equal(await page.locator('[data-field="allgemein.gemeinde"]').inputValue(), 'Updateprüfung Gemeinde');
    console.log('Offline-Neustart nach Update bestanden');
    assert.equal(await page.evaluate(() => Boolean(window.jspdf || window.XLSX)), false, 'Exportbibliotheken beim Start geladen');
    await page.locator('#form-view [data-action=show-overview]').click();
    for (const [mode, signature] of [['pdf-combined', '%PDF-'], ['xlsx', 'PK']]) {
        await page.locator('#export-open').click();
        const [download] = await Promise.all([
            page.waitForEvent('download'),
            page.locator('[data-export="' + mode + '"]').click()
        ]);
        const bytes = fs.readFileSync(await download.path());
        assert.equal(bytes.subarray(0, signature.length).toString(), signature);
        if (mode === 'pdf-combined') assert.equal(await page.evaluate(() => Boolean(window.XLSX)), false);
    }
    assert.deepEqual(errors, []);
    console.log('Erster PDF- und Excel-Export ohne Netzverbindung bestanden');
    await context.close();
} finally {
    if (server.listening) server.close();
    await browser?.close();
}
