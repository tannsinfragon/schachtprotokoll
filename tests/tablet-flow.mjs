import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { DB_NAME } from '../src/lib/config.js';

// Nur das vom Runner erzeugte lokale Testprojekt in zwei frischen Browserkontexten verwenden.
async function startTablet(browser, origin, errors) {
    const context = await browser.newContext({
        isMobile: true, hasTouch: true, deviceScaleFactor: 2,
        viewport: { width: 960, height: 600 },
        userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-T575) AppleWebKit/537.36 Chrome/' + browser.version() + ' Mobile Safari/537.36'
    });
    // Android verwendet den Download statt des nativen Desktop-Dateidialogs.
    await context.addInitScript(() => { delete window.showSaveFilePicker; });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    await page.waitForSelector('html[data-app-ready=true][data-offline-ready=true]');
    await context.setOffline(true);
    return page;
}

async function readRecord(page) {
    return page.evaluate(async dbName => {
        const result = request => new Promise((resolve, reject) => {
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        const db = await result(indexedDB.open(dbName));
        try {
            const records = await result(db.transaction('records').objectStore('records').getAll());
            if (records.length !== 1) throw new Error('Genau ein Testschacht erwartet.');
            const [record] = records;
            const digest = async blob => {
                const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
                return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
            };
            return {
                id: record.id, projectId: record.projectId, note: record.allgemein.notiz,
                strokes: record.skizze.strokes, sketch: await digest(record.skizze.image),
                photos: await Promise.all(record.fotos.map(async photo => ({
                    id: photo.id, order: photo.order, name: photo.name, digest: await digest(photo.blob)
                })))
            };
        } finally { db.close(); }
    }, DB_NAME);
}

async function drawWithPalmContact(page) {
    await page.locator('[data-go-step="6"]').tap();
    const canvas = page.locator('#sketch-canvas');
    await canvas.waitFor();
    await canvas.evaluate(element => {
        const rect = element.getBoundingClientRect();
        const send = (type, pointerType, pointerId, x) => element.dispatchEvent(new PointerEvent(type, {
            pointerType, pointerId, bubbles: true, button: 0, isPrimary: true,
            clientX: rect.left + rect.width * x, clientY: rect.top + rect.height * 0.5
        }));
        send('pointerdown', 'pen', 18, 0.1);
        send('pointermove', 'pen', 18, 0.2);
        send('pointerdown', 'touch', 42, 0.8);
        send('pointermove', 'touch', 42, 0.9);
        send('pointerup', 'touch', 42, 0.9);
        send('pointermove', 'pen', 18, 0.4);
        send('pointerup', 'pen', 18, 0.4);
    });
}

export async function runTabletFlow(browser, origin) {
    const errors = [];
    const page = await startTablet(browser, origin, errors);
    const tap = selector => page.locator(selector).tap();
    await tap('#projects-empty [data-action="new-project"]');
    await page.locator('#project-name').fill('Tabletprüfung');
    await tap('#project-form bkw-button[type="submit"]');
    await tap('[data-open="project"]');
    await tap('#records-empty [data-action="new-record"]');
    await page.locator('#allgemein-nummer').fill('T-01');
    // Der erste Tap muss auch dann ankommen, wenn er gleichzeitig das Eingabefeld verlässt.
    await drawWithPalmContact(page);
    await tap('[data-go-step="7"]');

    // Die Kamera-App selbst ist nur am Gerät prüfbar. Hier liefert der Dateidialog ein Testbild.
    const bytes = await page.evaluate(async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 48; canvas.height = 32;
        canvas.getContext('2d').fillRect(5, 6, 9, 20);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg'));
        return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });
    const files = Array.from({ length: 40 }, (_, index) => ({
        name: `test-${index}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from([...bytes, index])
    }));
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), tap('[data-action="open-camera"]')]);
    assert.equal(await chooser.element().getAttribute('capture'), 'environment');
    await chooser.setFiles(files[0]);
    await page.locator('#photos-grid .photo-card').first().waitFor();
    await page.locator('#gallery-input').setInputFiles(files.slice(1));
    await page.waitForFunction(() => document.querySelector('#photos-grid').childElementCount === 40);
    await tap('[data-go-step="1"]');
    const field = page.locator('[data-field="allgemein.notiz"]');
    await field.fill('Eingabe nach der Kamera');
    await page.waitForFunction(() => document.querySelector('#save-status').textContent.startsWith('Gespeichert'));
    await field.blur();
    const savedAfterBlur = await page.locator('#save-status').textContent();
    assert.match(savedAfterBlur, /^Gespeichert/, 'Unveränderter Wert hat beim Fokusverlust eine weitere Speicherung gestartet.');
    // Den App-Wechsel im gleichen Aufruf wie die letzte Eingabe auslösen. Der normale
    // 500-ms-Timer darf den Test nicht stellvertretend für den Sofortspeicher bestehen.
    await field.evaluate(element => {
        const timeout = window.setTimeout;
        try {
            window.setTimeout = (callback, delay, ...args) => delay === 500 ? 0 : timeout(callback, delay, ...args);
            element.value = 'Letzte Eingabe vor App-Wechsel';
            element.dispatchEvent(new Event('input', { bubbles: true }));
            Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
            document.dispatchEvent(new Event('visibilitychange'));
        } finally {
            window.setTimeout = timeout;
            delete document.visibilityState;
        }
    });
    await page.waitForFunction(() => document.querySelector('#save-status').textContent.startsWith('Gespeichert'));
    await page.reload();
    await page.waitForSelector('html[data-app-ready=true]');
    const original = await readRecord(page);
    assert.equal(original.note, 'Letzte Eingabe vor App-Wechsel');
    assert.deepEqual(original.strokes.map(stroke => stroke.points.length), [3], 'Zweite Berührung hat den Stiftstrich verändert.');
    assert.deepEqual(original.photos.map(photo => photo.digest), files.map(file => createHash('sha256').update(file.buffer).digest('hex')));
    console.log('Offline-Neustart mit 40 geprüften Fotos und Texteingabe bestanden.');

    await tap('#form-view [data-action="show-overview"]');
    await tap('#overview-view [data-action="show-projects"]');
    await tap('[data-action="backup-all"]');
    const [download] = await Promise.all([page.waitForEvent('download'), tap('#backup-download')]);
    const backup = await readFile(await download.path());
    await tap('#backup-continue');
    await page.locator('#backup-dialog').waitFor({ state: 'hidden' });
    await page.context().close();

    const restored = await startTablet(browser, origin, errors);
    await restored.locator('#import-input').setInputFiles({ name: 'tablet.zip', mimeType: 'application/zip', buffer: backup });
    // Bei einer leeren Datenbank werden keine lokalen Änderungen zur Bestätigung angezeigt.
    await restored.locator('[data-open="project"]').waitFor();
    await restored.locator('#backup-dialog').waitFor({ state: 'hidden' });
    assert.deepEqual(await readRecord(restored), original);
    await restored.context().close();
    console.log('Backup in zweitem Kontext mit Schacht, Skizze und 40 bytegleichen Fotos wiederhergestellt.');
    assert.deepEqual(errors, []);
    console.log('Schrittwechsel, Fokusverlust, App-Wechsel und Stiftstrich mit zweiter Berührung bestanden.');
}
