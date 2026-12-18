// Isoliertes Browserprofil des Test-Runners. Gleiches Ziel und gleiche Bildbytes für beide Exportpfade.
import * as exporter from '../src/lib/export.js';
import { newProject, newRecord } from '../src/lib/model.js';
import { projectPut, recordGet, recordPut } from '../src/lib/db.js';

let phase = 'Testdaten vorbereiten';
const times = [];
async function runBenchmark() {
    const canvas = document.createElement('canvas');
    canvas.width = 1800;
    canvas.height = 1200;
    const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg'));
    const photo = new Blob([jpeg, new Uint8Array(4 * 1024 * 1024 - jpeg.size)], { type: 'image/jpeg' });
    const project = newProject({ name: '500 MiB' });
    await projectPut(project);
    const ids = [];
    for (let index = 0; index < 25; index++) {
        const record = newRecord({ projectId: project.id, nummer: String(index) });
        record.fotos = Array.from({ length: 5 }, (_, order) => ({ id: crypto.randomUUID(), order, name: 'foto.jpg', type: photo.type, blob: photo }));
        await recordPut(record);
        ids.push(record.id);
    }
    if (new URL(location.href).searchParams.get('output') === 'blob') {
        phase = 'Einzel-ZIP als Blob bereitstellen und prüfen';
        const { measureBlobExports } = await import('./export-blob-benchmark.js');
        const samples = await measureBlobExports(project, ids, photo);
        navigator.sendBeacon('/tests/result', 'OK  Drei ZIP-Downloads mit je 500 MiB Originalmedien: ' + JSON.stringify(samples));
        return;
    }
    const directory = await navigator.storage.getDirectory();
    const handle = await directory.getFileHandle('export.zip', { create: true });
    for (let run = 0; run < 3; run++) {
        phase = `Durchlauf ${run + 1}, Archiv schreiben`;
        const target = await handle.createWritable();
        const start = performance.now();
        if (exporter.writeCompleteZip) {
            async function* records() { for (const id of ids) yield await recordGet(id); }
            await exporter.writeCompleteZip(project, records(), target);
        } else {
            const records = [];
            for (const id of ids) records.push(await recordGet(id));
            const archive = await exporter.completeZipBlob(project, records);
            phase = `Durchlauf ${run + 1}, fertiges Archiv speichern`;
            await archive.stream().pipeTo(target, { preventClose: true });
        }
        await target.close();
        times.push(Math.round(performance.now() - start));
    }
    const file = await handle.getFile();
    if (file.size < 500 * 1024 * 1024) throw new Error('Archiv unvollständig.');
    navigator.sendBeacon('/tests/result', 'OK  500 MiB nach OPFS, Millisekunden: ' + times.join(', ') + ', ZIP-Bytes: ' + file.size);
}

try { await runBenchmark(); } catch (error) {
    navigator.sendBeacon('/tests/result', `FEHLER ${phase}: ${error.name} ${error.message}. Vorherige Läufe (ms): ${times.join(', ')}`);
}
