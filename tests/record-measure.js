import { DB_NAME } from '../src/lib/config.js';
import { requireTestOrigin } from './isolation.js';
import { openDatabase, projectPut, recordGet, recordPut } from '../src/lib/db.js';
import { createId, newProject, newRecord } from '../src/lib/model.js';
import { loadProject, untilApp } from './observe-app.js';

const MiB = 1024 * 1024;
const rounded = ms => Math.round(ms * 10) / 10;

async function fixtures() {
    const project = newProject({ name: 'Ladezeit und Autosave' });
    await projectPut(project);
    const canvas = document.createElement('canvas');
    canvas.width = 4000;
    canvas.height = 3000;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    gradient.addColorStop(0, '#214b78');
    gradient.addColorStop(1, '#b4a487');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    canvas.width = canvas.height = 0;
    if (!jpeg || jpeg.size >= 4 * MiB) throw new Error('Das Gerät konnte kein Testfoto erzeugen.');
    const padding = new Blob([new Uint8Array(4 * MiB - jpeg.size - 1)]);
    const cases = [];
    for (const photos of [0, 5, 40]) {
        const record = newRecord({ projectId: project.id, nummer: String(photos) });
        record.fotos = Array.from({ length: photos }, (_, index) => ({
            id: createId(), name: 'Aufnahme-' + index + '.jpg', order: index, type: jpeg.type,
            blob: new Blob([jpeg, padding, Uint8Array.of(index)], { type: jpeg.type })
        }));
        await recordPut(record);
        cases.push({ id: record.id, photos });
    }
    return { project, cases };
}

function observeRecordTransactions(win) {
    const proto = win.IDBDatabase.prototype;
    const original = proto.transaction;
    let transactions = [];
    proto.transaction = function (...args) {
        const start = performance.now();
        const tx = original.apply(this, args);
        if (this.name === DB_NAME && tx.objectStoreNames.contains('records')) {
            const samples = transactions;
            tx.addEventListener('complete', () => samples.push({ mode: tx.mode, start, end: performance.now() }));
        }
        return tx;
    };
    return {
        reset() { transactions = []; },
        single(mode) {
            if (transactions.length !== 1 || transactions[0].mode !== mode) throw new Error('Unerwartete Schachttransaktionen bei ' + mode);
            return transactions[0];
        }
    };
}

async function measure(frame, fixture, run, transactions) {
    const doc = frame.contentDocument;
    const pick = selector => doc.querySelector(selector);
    const form = pick('#form-view');
    const overview = pick('#overview-view');
    transactions.reset();
    const opened = untilApp(doc, () => !form.hidden, 'Formular öffnen');
    const start = performance.now();
    pick('[data-open="record"][data-id="' + fixture.id + '"] [data-open-trigger]').click();
    const openEnd = await opened;
    const read = transactions.single('readonly');
    const previews = doc.querySelectorAll('#photos-grid img[src]').length;
    const field = pick('[data-field="allgemein.notiz"]');
    const note = fixture.id + '-' + run;
    field.value = note;
    transactions.reset();
    const input = performance.now();
    field.dispatchEvent(new frame.contentWindow.Event('input', { bubbles: true }));
    const inputHandled = performance.now();
    const status = pick('#save-status');
    if (!status.classList.contains('save-status--saving')) throw new Error('Autosave wurde nicht gestartet.');
    const saved = await untilApp(doc, () => status.textContent.startsWith('Gespeichert'), 'Autosave');
    const write = transactions.single('readwrite');
    // Eigene Verbindung ausserhalb des Messintervalls kontrolliert den Commit.
    const persisted = await recordGet(fixture.id);
    if (persisted.allgemein.notiz !== note || persisted.fotos.length !== fixture.photos ||
        persisted.fotos.some((photo, index) => photo.blob.size !== 4 * MiB || photo.order !== index)) throw new Error('Gespeicherter Schacht ist unvollständig.');
    // Ein Blob kann seine Grösse noch melden, obwohl die Datei nicht mehr lesbar ist.
    for (const [index, photo] of persisted.fotos.entries()) {
        let marker;
        try { marker = new Uint8Array(await photo.blob.slice(-1).arrayBuffer()); }
        catch { throw new Error('Testfoto ' + (index + 1) + ' ist nach dem Speichern nicht mehr lesbar.'); }
        if (marker[0] !== index) throw new Error('Testfoto ' + (index + 1) + ' ist beschädigt.');
    }
    const back = untilApp(doc, () => !overview.hidden, 'Schachtübersicht');
    pick('#form-view [data-action="show-overview"]').click();
    await back;
    return { run, photos: fixture.photos, openMs: rounded(openEnd - start), recordReadMs: rounded(read.end - read.start),
        previewImagesOnOpen: previews, inputHandlerMs: rounded(inputHandled - input),
        inputToSavedMs: rounded(saved - input), inputToWriteMs: rounded(write.start - input),
        recordWriteMs: rounded(write.end - write.start), writeStartToSavedMs: rounded(saved - write.start) };
}

export async function measureRecords(profile, { wifiRun, progress } = {}) {
    if (!['desktop', 'tablet', 'device'].includes(profile)) {
        throw new Error('Über den lokalen Messserver starten.');
    }
    if (wifiRun) {
        if (profile !== 'device' || !/^[a-f0-9]{32}$/.test(wifiRun) || DB_NAME !== 'schachtprotokollMessung-' + wifiRun) {
            throw new Error('Getrennte Messdatenbank fehlt.');
        }
    } else await requireTestOrigin();
    const db = await openDatabase();
    const frame = document.createElement('iframe');
    try {
        const { project, cases } = await fixtures();
        await loadProject(frame, project.id, wifiRun);
        const win = frame.contentWindow;
        if (profile === 'tablet' && (win.innerWidth !== 960 || win.innerHeight !== 600 || win.devicePixelRatio !== 2 || !win.navigator.maxTouchPoints)) {
            throw new Error('Tablet-Profil ist auf der App-Seite nicht aktiv.');
        }
        const transactions = observeRecordTransactions(win);
        const samples = [];
        // Ein Aufwärmlauf pro Fall, dann fünf Läufe mit wechselnder Fallreihenfolge.
        for (let run = 0; run <= 5; run++) {
            for (let index = 0; index < cases.length; index++) {
                const fixture = cases[(run + index) % cases.length];
                progress?.(samples.length, run, fixture.photos);
                let sample;
                try { sample = await measure(frame, fixture, run, transactions); }
                catch (error) { throw new Error('Lauf ' + run + ', ' + fixture.photos + ' Fotos. ' + error.message); }
                if (run) samples.push(sample);
            }
        }
        const device = profile === 'device' && await win.navigator.userAgentData?.getHighEntropyValues?.(['model', 'platformVersion']).catch(() => null);
        return { measuredAt: new Date().toISOString(), profile, userAgent: win.navigator.userAgent,
            ...(device ? { deviceModel: device.model, platformVersion: device.platformVersion } : {}),
            viewport: [win.innerWidth, win.innerHeight], pixelRatio: win.devicePixelRatio, touchPoints: win.navigator.maxTouchPoints,
            cpuThrottle: profile === 'tablet' ? 4 : null, imagePixels: [4000, 3000], bytesPerImage: 4 * MiB, samples };
    } finally {
        frame.remove();
        db.close();
        await new Promise((resolve, reject) => {
            const remove = indexedDB.deleteDatabase(DB_NAME);
            remove.onsuccess = resolve;
            remove.onerror = () => reject(remove.error);
            remove.onblocked = () => reject(new Error('Testdatenbank ist noch geöffnet.'));
        });
    }
}
