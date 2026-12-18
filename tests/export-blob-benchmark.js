import { BlobReader, BlobWriter, ZipReader } from '../src/lib/backup/generated/vendor.js';
import { loadProject, untilApp } from './observe-app.js';

const digest = async blob => new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())).join(',');

async function verify(file, ids, expectedHash) {
    const reader = new ZipReader(new BlobReader(file), { checkCrc32: true, useWebWorkers: false });
    try {
        const entries = new Map((await reader.getEntries()).map(entry => [entry.filename, entry]));
        const manifest = [...entries.values()].find(entry => entry.filename.endsWith('/manifest.json'));
        const index = JSON.parse(await (await manifest.getData(new BlobWriter())).text());
        if (index.records.length !== ids.length || ids.some(id => !index.records.includes(id))) throw new Error('Schachtauswahl unvollständig.');
        const photos = index.files.filter(entry => entry.type === 'foto');
        for (const id of ids) if (photos.filter(entry => entry.recordId === id).length !== 5) throw new Error('Fotozuordnung unvollständig.');
        for (const entry of index.files) if (!entries.has(entry.path)) throw new Error('Archivdatei fehlt: ' + entry.path);
        for (const photo of photos) {
            const original = await entries.get(photo.path).getData(new BlobWriter());
            if (await digest(original) !== expectedHash) throw new Error('Originalfoto verändert: ' + photo.path);
        }
        return photos.length;
    } finally { await reader.close(); }
}

export async function measureBlobExports(project, ids, photo) {
    const expectedHash = await digest(photo);
    const frame = document.createElement('iframe');
    const samples = [];
    try {
        await loadProject(frame, project.id);
        const win = frame.contentWindow, doc = frame.contentDocument;
        const pick = selector => doc.querySelector(selector);
        Object.defineProperty(win, 'showSaveFilePicker', { value: undefined });
        Object.defineProperty(win.navigator.storage, 'getDirectory', { value: undefined });
        // Am Download-Link die vom Browser angebotenen Bytes lesen. Das Speichern
        // einer zweiten Kopie auf dem Desktop liegt ausserhalb des Messintervalls.
        let link, downloads = 0;
        win.HTMLAnchorElement.prototype.click = function () { link = this; downloads++; };
        for (let run = 1; run <= 3; run++) {
            pick('#export-open').click();
            const ready = untilApp(doc, () => !pick('#backup-download').hidden, 'ZIP zum Download bereit', 600000);
            const start = performance.now();
            pick('[data-export="zip"]').click();
            const end = await ready;
            pick('#backup-download').click();
            if (downloads !== run || !link?.href.startsWith('blob:') || !link.download.endsWith('.zip')) throw new Error('Einzelner ZIP-Download fehlt.');
            const file = await (await win.fetch(link.href)).blob();
            pick('#backup-continue').click();
            await untilApp(doc, () => !pick('#backup-dialog').open, 'Export abgeschlossen');
            win.URL.revokeObjectURL(link.href);
            link = null;
            const verifiedPhotos = await verify(file, ids, expectedHash);
            const sample = { run, readyMs: Math.round(end - start), archiveBytes: file.size, verifiedPhotos };
            samples.push(sample);
            navigator.sendBeacon('/tests/progress', JSON.stringify(sample));
        }
        const report = { measuredAt: new Date().toISOString(), userAgent: win.navigator.userAgent, records: ids.length,
            mediumBytes: photo.size, photosPerRecord: 5, samples };
        const saved = await fetch('/tests/benchmark', { method: 'POST', body: JSON.stringify(report) });
        if (!saved.ok) throw new Error('Messbericht konnte nicht gespeichert werden.');
        return samples;
    } finally { frame.remove(); }
}
