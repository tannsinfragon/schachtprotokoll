import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { newProject, newRecord } from '../src/lib/model.js';
import { completeZipBlob, jsonBlob } from '../src/lib/export.js';
import { BlobReader, BlobWriter, ZipReader } from '../src/lib/backup/generated/vendor.js';

const schema = JSON.parse(readFileSync(new URL('../docs/projektexport.schema.json', import.meta.url), 'utf8'));
const validate = addFormats(new Ajv2020({ allErrors: true })).compile(schema);
const project = newProject({ name: 'Prüfprojekt', nummer: '007', startdatum: '2024-02-29' });
const record = newRecord({ projectId: project.id, nummer: '005', enabledSections: { deckel: false } });
const photo = new Blob([Uint8Array.of(255, 0, 17, 44)], { type: 'image/jpeg' });
const sketch = new Blob([Uint8Array.of(137, 80, 78, 71)], { type: 'image/png' });
record.fotos.push({ id: 'bild-1', order: 0, name: 'A.jpg', type: photo.type, blob: photo, kommentar: 'Einlauf' });
record.skizze.image = sketch;
record.skizze.strokes.push({ tool: 'pen', color: '#000', width: 3, points: [{ x: 1, y: 2 }] });
record.leitungen.push({ nr: 'Ü1', richtung: 'Überlauf', tiefe: '15,5' });
record.zustandspruefung.gruppen.schacht = ['uberdeckt'];

function check(data) {
    assert.ok(validate(data), JSON.stringify(validate.errors));
    assert.equal(data.projects[0].id, project.id);
    assert.equal(data.records.length, 1);
    const [item] = data.records;
    assert.equal(item.projectId, data.projects[0].id);
    assert.equal(item.id, record.id);
    assert.equal(item.fotos[0].kommentar, 'Einlauf');
    return item;
}

test('Projekt-JSON entspricht dem Schema mit und ohne eingebettete Medien', async () => {
    for (const includeMedia of [true, false]) {
        const item = check(JSON.parse(await (await jsonBlob(project, [record], includeMedia)).text()));
        if (!includeMedia) {
            assert.ok(!Object.hasOwn(item.fotos[0], 'data'));
            assert.equal(item.skizze.image, null);
            continue;
        }
        for (const [url, original] of [[item.fotos[0].data, photo], [item.skizze.image, sketch]]) {
            assert.equal(url, `data:${original.type};base64,${Buffer.from(await original.arrayBuffer()).toString('base64')}`);
        }
    }
});

test('schacht.json im erzeugten Übergabe-ZIP entspricht dem Schema und verweist auf die Originalbytes', async () => {
    const blob = await completeZipBlob(project, [record], { single: true });
    const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false, checkCrc32: true });
    try {
        const entries = await reader.getEntries();
        const json = entries.find(entry => entry.filename.endsWith('/schacht.json'));
        const data = JSON.parse(await (await json.getData(new BlobWriter())).text());
        const item = check(data);
        assert.equal(item.skizze.image, null);
        assert.deepEqual(data.media.map(ref => ref.kind).sort(), ['photo', 'sketch']);
        for (const ref of data.media) {
            const original = ref.kind === 'photo' ? photo : sketch;
            if (ref.kind === 'photo') assert.equal(item.fotos[ref.index].id, ref.photoId);
            const entry = entries.find(file => file.filename === json.filename.replace(/schacht\.json$/, ref.path));
            assert.equal(ref.type, original.type);
            assert.deepEqual(await (await entry.getData(new BlobWriter())).arrayBuffer(), await original.arrayBuffer());
        }
        delete data.media.find(ref => ref.kind === 'photo').index;
        assert.equal(validate(data), false);
        assert.ok(validate.errors.some(e => e.params.missingProperty === 'index'));
    } finally { await reader.close(); }
});

test('Das Schema weist ungültige Datumswerte, Nummern und unvollständige Daten zurück', async () => {
    const data = JSON.parse(await (await jsonBlob(project, [record])).text());
    for (const change of [
        copy => { copy.projects[0].startdatum = '2025-02-29'; },
        copy => { copy.records[0].leitungen[0].nr = 'E0'; },
        copy => { delete copy.records[0].projectId; },
        copy => { copy.records[0].fotos[0].data = 'kein Bild'; },
        copy => { copy.format = 'schachtprotokoll-uebergabe'; }
    ]) {
        const copy = structuredClone(data);
        change(copy);
        assert.equal(validate(copy), false, String(change));
    }
});
