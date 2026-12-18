import { openDatabase, iterateStore, recordPut, projectPut } from '../src/lib/db.js';
import { createId, newProject, newRecord } from '../src/lib/model.js';
import { BLOCK_BYTES, DATA_STORES } from '../src/lib/backup/constants.js';
import { exportBackup, hashHex } from '../src/lib/backup/writer.js';
import { blobDigest, importBackup } from '../src/lib/backup/reader.js';
import { sha256 } from '../src/lib/backup/generated/vendor.js';
import { finish, test } from './harness.js';
import { requireTestOrigin } from './isolation.js';

await requireTestOrigin();
const MiB = 1024 * 1024;
const report = { createdAt: new Date().toISOString(), userAgent: navigator.userAgent, blockBytes: BLOCK_BYTES, cases: [] };
function assert(value, message) { if (!value) throw new Error(message); }
function progress(value) { navigator.sendBeacon('/tests/progress', JSON.stringify(value)); }
async function clear() {
    const db = await openDatabase();
    await new Promise((resolve, reject) => {
        const tx = db.transaction(DATA_STORES, 'readwrite');
        for (const name of DATA_STORES) tx.objectStore(name).clear();
        tx.oncomplete = resolve; tx.onabort = tx.onerror = () => reject(tx.error);
    });
}

for (const sizeMiB of [100, 500, 1024]) await test(`${sizeMiB} MiB Originalmedien exportieren, wiederherstellen und bytegleich prüfen`, async () => {
    const estimate = await navigator.storage.estimate();
    assert(estimate.quota - estimate.usage > sizeMiB * MiB * 4, 'Zu wenig freier temporärer Browserspeicher für den Grössentest.');
    await clear();
    const project = newProject({ name: `Grössentest ${sizeMiB} MiB`, nummer: `STRESS-${sizeMiB}` });
    await projectPut(project);
    const originals = new Map();
    progress({ sizeMiB, phase: 'Testdaten erzeugen' });
    let remaining = sizeMiB * MiB, index = 0;
    while (remaining > 0) {
        const bytes = new Uint8Array(Math.min(4 * MiB, remaining));
        for (let offset = 0; offset < bytes.length; offset += 65536) crypto.getRandomValues(bytes.subarray(offset, offset + 65536));
        const record = newRecord({ projectId: project.id, nummer: String(++index).padStart(4, '0') });
        record.fotos = [{ id: createId(), name: 'original.bin', type: 'application/octet-stream', order: 0, blob: new Blob([bytes], { type: 'application/octet-stream' }) }];
        originals.set(record.id, hashHex(sha256.create().update(bytes)));
        await recordPut(record);
        remaining -= bytes.length;
    }
    globalThis.gc?.();
    const baseline = performance.memory?.usedJSHeapSize ?? null;
    let peak = baseline, maxBlock = 0, notified = 0;
    const observe = value => {
        maxBlock = Math.max(maxBlock, value.blockBytes || 0);
        const heap = performance.memory?.usedJSHeapSize;
        if (heap != null) peak = Math.max(peak || 0, heap);
        if (Date.now() - notified > 10000) { notified = Date.now(); progress({ sizeMiB, phase: value.phase, bytes: value.bytes ?? null, records: value.records ?? null }); }
    };
    const directory = await navigator.storage.getDirectory(), name = `backup-stress-${createId()}.tmp`;
    const handle = await directory.getFileHandle(name, { create: true });
    let file;
    try {
        progress({ sizeMiB, phase: 'Export starten' });
        const startExport = performance.now();
        await exportBackup({ scope: 'project', projectId: project.id, writable: await handle.createWritable(), onProgress: observe });
        const exportMs = Math.round(performance.now() - startExport);
        file = new File([await handle.getFile()], 'stress.zip', { type: 'application/zip' });
        assert(file.size >= sizeMiB * MiB, 'Die ZIP-Datei enthält nicht alle Originalbytes.');
        await clear();
        progress({ sizeMiB, phase: 'Backup prüfen', archiveBytes: file.size });
        const startVerify = performance.now();
        const verification = await importBackup([file], { verifyOnly: true, onProgress: observe });
        const verifyMs = Math.round(performance.now() - startVerify);
        assert(verification.verified && verification.records === originals.size && verification.media === originals.size, 'Prüfung hat nicht alle Medien bestätigt.');
        progress({ sizeMiB, phase: 'Wiederherstellung starten', archiveBytes: file.size });
        const startImport = performance.now();
        const result = await importBackup([file], { onProgress: observe });
        const importMs = Math.round(performance.now() - startImport);
        assert(result.records === originals.size && result.media === originals.size, 'Die Wiederherstellung enthält nicht alle Medien.');
        let verified = 0;
        for await (const record of iterateStore('records')) {
            assert(await blobDigest(record.fotos[0].blob) === originals.get(record.id), 'Originalmedium wurde verändert.'); verified++;
        }
        assert(verified === originals.size && maxBlock <= BLOCK_BYTES, 'Daten fehlen oder die Verarbeitungsblöcke sind zu gross.');
        const value = { sizeMiB, records: verified, archiveBytes: file.size, exportMs, verifyMs, importMs, maxBlockBytes: maxBlock,
            baselineJSHeapBytes: baseline, peakJSHeapBytes: peak, additionalJSHeapBytes: baseline !== null ? peak - baseline : null };
        report.cases.push(value); progress({ phase: 'Grössentest bestanden', ...value });
        const saved = await fetch('/tests/benchmark', { method: 'POST', body: JSON.stringify(report) });
        assert(saved.ok, 'Der Prüfbericht konnte nicht gespeichert werden.');
    } finally {
        file = null; globalThis.gc?.();
        await clear();
        await directory.removeEntry(name);
    }
});
finish();
