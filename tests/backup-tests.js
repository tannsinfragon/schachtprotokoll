import { openDatabase, iterateStore, recordGet, recordPut, settingGet, settingSet, cleanupTrash } from '../src/lib/db.js';
import { createId, newProject, newRecord } from '../src/lib/model.js';
import { jsonBlob } from '../src/lib/export.js';
import { BLOCK_BYTES, DATA_STORES, LOCK_KEY, RETENTION_KEY, THEME_KEY, isInternalSetting } from '../src/lib/backup/constants.js';
import { assertHeader } from '../src/lib/backup/format.js';
import { exportBackup } from '../src/lib/backup/writer.js';
import { blobDigest, importBackup } from '../src/lib/backup/reader.js';
import { createPartsOutput } from '../src/lib/backup/output.js';
import { acquireLock, currentLock, lockUpdate } from '../src/lib/backup/lock.js';
import { applyChanges, recoverInterruptedTransfer } from '../src/lib/backup/restore.js';
import { BlobReader, BlobWriter, ZipReader, ZipWriter } from '../src/lib/backup/generated/vendor.js';
import { finish, test } from './harness.js';

function assert(value, message) { if (!value) throw new Error(message); }
async function rejects(operation, pattern) {
    let problem;
    try { await operation(); } catch (error) { problem = error; }
    assert(problem && pattern.test(problem.message), `Erwarteter Fehler fehlt: ${pattern}; erhalten: ${problem?.message || 'kein Fehler'}`);
}
async function seed(rows, clear = false) {
    const db = await openDatabase();
    await new Promise((resolve, reject) => {
        const tx = db.transaction(DATA_STORES, 'readwrite');
        if (clear) for (const name of DATA_STORES) tx.objectStore(name).clear();
        for (const [name, data] of rows) tx.objectStore(name).put(data);
        tx.oncomplete = resolve; tx.onabort = tx.onerror = () => reject(tx.error);
    });
}
async function signature() {
    const rows = [];
    for (const store of DATA_STORES) for await (const item of iterateStore(store)) {
        if (store === 'settings' && isInternalSetting(item.key)) continue;
        const copy = structuredClone(item);
        if (copy.skizze?.image instanceof Blob) copy.skizze.image = await blobDigest(copy.skizze.image);
        for (const photo of copy.fotos || []) if (photo.blob instanceof Blob) photo.blob = await blobDigest(photo.blob);
        rows.push([store, copy]);
    }
    return JSON.stringify(rows);
}
async function archive(options = {}) {
    const parts = [];
    let maxBlock = 0;
    const header = await exportBackup({ writable: new WritableStream({ write(bytes) { parts.push(bytes.slice()); } }),
        onProgress(value) { maxBlock = Math.max(maxBlock, value.blockBytes || 0); }, ...options });
    assert(maxBlock <= BLOCK_BYTES, 'Export liest zu grosse Medienblöcke.');
    return { header, file: new File(parts, 'backup.zip', { type: 'application/zip' }) };
}
async function rewriteZip(file, transform) {
    const reader = new ZipReader(new BlobReader(file));
    const output = new BlobWriter('application/zip');
    const writer = new ZipWriter(output, { level: 0, useWebWorkers: false });
    try {
        for await (const entry of reader.getEntriesGenerator()) {
            if (entry.directory) continue;
            const original = await entry.getData(new BlobWriter());
            const changed = await transform(entry.filename, original);
            if (changed !== null) await writer.add(entry.filename, new BlobReader(changed || original), { level: 0 });
        }
        return new File([await writer.close()], 'changed.zip', { type: 'application/zip' });
    } finally { await reader.close(); }
}

const project = newProject({ name: 'Backupprüfung', nummer: 'B-001', gemeinde: 'Bern' });
project.zusatzfeld = { text: 'Projektzusatz' };
const deletedProject = { ...newProject({ name: 'Gelöschtes Projekt', nummer: 'B-002' }), deletedAt: '2025-01-01T00:00:00.000Z' };
const record = newRecord({ projectId: project.id, nummer: '0007' });
record.enabledSections.deckel = false;
record.deckel.material = 'Trotz ausgeblendetem Bereich erhalten';
record.zusatzwert = { text: 'äöü', langtext: 'Zusatz '.repeat(6000) };
const original = new Blob([Uint8Array.from({ length: BLOCK_BYTES * 3 + 17 }, (_, index) => index % 251)], { type: 'image/jpeg' });
record.fotos = [{ id: 'foto-original', name: 'Original ä.jpg', type: 'image/jpeg', order: 7, kommentar: 'Fotozusatz', blob: original }];
record.skizze = { grid: false, description: 'Bearbeitbare Skizze', image: new Blob(['Skizzenbytes'], { type: 'image/png' }), strokes: [{ tool: 'pen', color: '#000000', width: 4, points: [{ x: 1.25, y: 2 }] }] };
const deletedRecord = { ...newRecord({ projectId: project.id, nummer: '0008' }), deletedAt: '2025-01-02T00:00:00.000Z' };
const projectRecord = { ...newRecord({ projectId: deletedProject.id, nummer: '0010' }), deletedAt: deletedProject.deletedAt, projectDeleteState: 'active', projectDeletePreviousDeletedAt: null };
const previouslyDeleted = { ...newRecord({ projectId: deletedProject.id, nummer: '0011' }), deletedAt: deletedProject.deletedAt, projectDeleteState: 'trash', projectDeletePreviousDeletedAt: '2024-12-01T00:00:00.000Z' };
let full;

await test('Vollbackup enthält Originalmedien, Zusatzfelder und beide Papierkörbe ohne Base64-Doppelablage', async () => {
    await seed([['projects', project], ['projectTrash', deletedProject], ['records', record], ['trash', deletedRecord], ['trash', projectRecord], ['trash', previouslyDeleted], ['settings', { key: 'suggestions', value: { gemeinde: 'Bern' } }]], true);
    localStorage.setItem(THEME_KEY, 'sonne');
    full = await archive();
    assertHeader(full.header);
    assert(full.header.counts.records === 1 && full.header.counts.trash === 3 && full.header.counts.projectTrash === 1 && full.header.counts.media === 2, 'Falsche Sicherungsmengen.');
    const zip = new ZipReader(new BlobReader(full.file));
    try {
        const entries = await zip.getEntries();
        const entry = entries.find(item => item.filename.startsWith('records/'));
        const envelope = JSON.parse(await (await entry.getData(new BlobWriter())).text());
        assert(envelope.data.fotos[0].blob === undefined && envelope.data.skizze.image === null && !JSON.stringify(envelope).includes(';base64,'), 'Medien sind noch in JSON eingebettet.');
        assert(envelope.data.enabledSections.deckel === false && envelope.data.deckel.material === record.deckel.material && envelope.data.zusatzwert.text === 'äöü', 'Ausgeblendete Felder oder Zusatzdaten fehlen.');
        assert(entries.filter(item => item.filename.startsWith('media/')).length === 2, 'Originalmedien wurden mehrfach gespeichert.');
    } finally { await zip.close(); }
    assert(await currentLock() === null, 'Exportsperre wurde nicht aufgehoben.');
});

await test('Backupprüfung verändert keine Aufnahmen, Projekte, Papierkörbe oder Einstellungen', async () => {
    const before = await signature();
    const result = await importBackup([full.file], { verifyOnly: true });
    assert(result.verified && result.media === 2, 'Backup wurde nicht vollständig geprüft.');
    assert(await signature() === before, 'Die reine Prüfung hat Arbeitsdaten verändert.');
});

await test('Wiederherstellung erhält Originalbytes, IDs, Zeitpunkte, Skizzen und Papierkorbzustände', async () => {
    await seed([], true);
    localStorage.setItem(THEME_KEY, 'hell');
    const result = await importBackup([full.file]);
    assert(result.records === 1 && result.trash === 3, 'Falsche Wiederherstellungsmenge.');
    const restored = await recordGet(record.id);
    assert(restored.projectId === project.id && restored.createdAt === record.createdAt && restored.updatedAt === record.updatedAt, 'IDs oder Zeitpunkte verändert.');
    assert(await blobDigest(restored.fotos[0].blob) === await blobDigest(original) && restored.fotos[0].blob.type === original.type, 'Originalfoto verändert.');
    assert(restored.fotos[0].order === 7 && restored.fotos[0].kommentar === 'Fotozusatz', 'Fotoreihenfolge oder Zusatzangaben verloren.');
    assert(restored.skizze.grid === false && JSON.stringify(restored.skizze.strokes) === JSON.stringify(record.skizze.strokes) && await blobDigest(restored.skizze.image) === await blobDigest(record.skizze.image), 'Skizze ist nicht vollständig bearbeitbar.');
    assert(restored.zusatzwert.langtext === record.zusatzwert.langtext && restored.enabledSections.deckel === false, 'Zusatzfelder fehlen.');
    assert(localStorage.getItem(THEME_KEY) === 'sonne' && (await settingGet('suggestions')).gemeinde === 'Bern', 'Einstellungen fehlen.');
    const trash = [];
    for await (const item of iterateStore('trash')) trash.push(item);
    assert(trash.find(item => item.id === previouslyDeleted.id)?.projectDeletePreviousDeletedAt === previouslyDeleted.projectDeletePreviousDeletedAt, 'Papierkorbzustand verändert.');
    assert((await settingGet(RETENTION_KEY))[`trash/${deletedRecord.id}`] > Date.now(), 'Neue Aufbewahrungsfrist fehlt.');
    assert(await cleanupTrash() === 0, 'Wiederhergestellter Papierkorb wurde sofort gelöscht.');
});

await test('Projekt-Backup enthält keine fremden Projekte oder globalen Einstellungen', async () => {
    const backup = await archive({ scope: 'project', projectId: project.id });
    const result = await importBackup([backup.file], { verifyOnly: true });
    assert(result.projects === 1 && result.projectTrash === 0 && result.records === 1 && result.trash === 1 && result.settings === 0, 'Projektumfang ist falsch.');
});

await test('Geänderte oder fehlende Originalmedien werden vor Änderungen am Arbeitsbestand erkannt', async () => {
    const before = await signature();
    const corrupt = await rewriteZip(full.file, (path, blob) => path.includes('/fotos/') ? new Blob([new Uint8Array([255]), blob.slice(1)]) : blob);
    await rejects(() => importBackup([corrupt]), /Prüfsumme/);
    assert(await signature() === before, 'Beschädigtes Backup hat Arbeitsdaten verändert.');
    const incomplete = await rewriteZip(full.file, (path, blob) => path.includes('/fotos/') ? null : blob);
    await rejects(() => importBackup([incomplete]), /Dateiverzeichnis|Verzeichniseintrag/);
    assert(await signature() === before, 'Unvollständiges Backup hat Arbeitsdaten verändert.');
});

await test('Abbruch nach begonnenem Schreiben setzt sämtliche bisherigen Änderungen zurück', async () => {
    await seed([['projects', { ...project, name: 'Vor dem Import' }]]);
    const before = await signature();
    await rejects(() => importBackup([full.file], { onApplied(count) { if (count === 3) throw new DOMException('Testabbruch', 'AbortError'); } }), /Testabbruch/);
    assert(await signature() === before && await currentLock() === null, 'Rücksetzung war unvollständig.');
});

await test('Ein Browserabbruch wird vor der nächsten Nutzung aus dem Rücksetzprotokoll behoben', async () => {
    const before = await signature();
    const context = await acquireLock('restore');
    await context.update({ phase: 'applying' });
    await applyChanges(context, [{ store: 'projects', id: project.id, data: { ...project, name: 'Unterbrochener Import' } }]);
    context.stopHeartbeat();
    await lockUpdate(lock => ({ ...lock, expiresAt: 0 }));
    await recoverInterruptedTransfer();
    assert(await signature() === before && await currentLock() === null, 'Wiederanlauf hat den bisherigen Bestand nicht wiederhergestellt.');
});

await test('Die Datenbanksperre verhindert konkurrierende Änderungen', async () => {
    const context = await acquireLock('export');
    try { await rejects(() => recordPut({ ...record, allgemein: { ...record.allgemein, nummer: 'Fremdänderung' } }), /anderen Fenster/); }
    finally { await context.release(); }
    assert((await recordGet(record.id)).allgemein.nummer === record.allgemein.nummer, 'Konkurrierende Änderung wurde gespeichert.');
});

await test('Bisherige Projekt-JSONs und Komplett-ZIPs werden schrittweise eingelesen', async () => {
    const blob = await jsonBlob(project, [record], true);
    const json = new File([blob], 'bisheriges-backup.json', { type: 'application/json' });
    const before = await signature();
    assert((await importBackup([json], { verifyOnly: true })).media === 2, 'Bisheriges JSON konnte nicht gelesen werden.');
    const output = new BlobWriter('application/zip'), zip = new ZipWriter(output, { level: 0 });
    const path = 'Projekt/Schacht/schacht.json';
    await zip.add(path, new BlobReader(blob));
    await zip.add('Projekt/manifest.json', new BlobReader(new Blob([JSON.stringify({ project, records: [record.id], files: [{ path, type: 'json', recordId: record.id }], createdAt: new Date().toISOString() })])));
    const legacy = new File([await zip.close()], 'bisheriges.zip', { type: 'application/zip' });
    assert((await importBackup([legacy], { verifyOnly: true })).records === 1, 'Bisheriges Komplett-ZIP konnte nicht gelesen werden.');
    assert(await signature() === before, 'Kompatibilitätsprüfung hat Daten geändert.');
    const mismatch = await rewriteZip(legacy, (name, data) => name.endsWith('manifest.json') ? data.text().then(text => new Blob([text.replaceAll(record.id, createId())])) : data);
    await rejects(() => importBackup([mismatch]), /stimmen nicht überein/);
});

await test('Teilsicherungen werden ohne Zusammenbau der Gesamtdatei geprüft', async () => {
    const files = [];
    const output = createPartsOutput({ filename: 'geteilt.zip', backupId: full.header.backupId, partBytes: 65536,
        onPart(blob, name) { assert(blob.size <= 65536, 'Ein Ausgabeteil überschreitet das Limit.'); files.push(new File([blob], name)); } });
    const sink = output.writable.getWriter();
    for (let offset = 0; offset < full.file.size; offset += BLOCK_BYTES) await sink.write(new Uint8Array(await full.file.slice(offset, offset + BLOCK_BYTES).arrayBuffer()));
    await sink.close();
    assert(files.length > 2, 'Es wurden keine Teildateien erzeugt.');
    const before = await signature();
    assert((await importBackup([...files].reverse(), { verifyOnly: true })).media === 2, 'Teilsicherung konnte nicht gelesen werden.');
    await rejects(() => importBackup(files.slice(1)), /Sicherungsteil fehlt/);
    assert(await signature() === before, 'Unvollständige Teilsicherung hat Daten geändert.');
});

await seed([], true);
localStorage.removeItem(THEME_KEY);
finish();
