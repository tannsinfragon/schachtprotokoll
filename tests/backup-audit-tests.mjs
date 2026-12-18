import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { checkBackup } from '../scripts/check-backup.mjs';
import { BACKUP_FORMAT, FORMAT_VERSION } from '../src/lib/backup/constants.js';
import { DELIVERY_FORMAT, DELIVERY_VERSION } from '../src/lib/backup/delivery.js';
import { SCHEMA_VERSION } from '../src/lib/config.js';
import { BlobReader, BlobWriter, ZipWriter, sha256 } from '../src/lib/backup/generated/vendor.js';

const tempRoot = path.resolve(os.tmpdir());
const folder = fs.mkdtempSync(path.join(tempRoot, 'schacht-backup-audit-'));
after(() => {
    if (path.dirname(path.resolve(folder)) !== tempRoot || !path.basename(folder).startsWith('schacht-backup-audit-')) throw new Error('Unerwarteter Testpfad.');
    fs.rmSync(folder, { recursive: true, force: true });
});
const project = { id: 'project-1', name: 'Prüfung', nummer: 'P-1' };
const record = { id: 'record-1', projectId: project.id, allgemein: { nummer: '001' }, fotos: [{ id: 'photo-1', data: 'data:image/jpeg;base64,AA==' }], skizze: { image: null } };
const checksum = bytes => [...sha256(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');

test('Prüfskript prüft relative Medien im Übergabe-ZIP und lehnt fremde Zuordnungen ab', async () => {
    const photo = 'Bilder_Skizze/foto_01.jpg';
    const mediaPath = 'Projekt/Schacht/' + photo;
    const jsonPath = 'Projekt/Schacht/schacht.json';
    const shared = { format: DELIVERY_FORMAT, formatVersion: DELIVERY_VERSION };
    const payload = {
        ...shared, schema_version: SCHEMA_VERSION, projects: [project],
        records: [{ ...record, fotos: [{ id: 'photo-1' }] }],
        media: [{ path: photo, kind: 'photo', type: 'image/jpeg', index: 0, photoId: 'photo-1' }]
    };
    for (const foreign of [false, true]) {
        const index = { ...shared, project, records: [record.id], files: [
            { path: jsonPath, type: 'json', recordId: record.id },
            { path: mediaPath, type: 'foto', recordId: foreign ? 'anderer-schacht' : record.id, size: 2 }
        ] };
        const zip = new ZipWriter(new BlobWriter(), { level: 0, useWebWorkers: false });
        await zip.add('Projekt/manifest.json', new BlobReader(new Blob([JSON.stringify(index)])));
        await zip.add(jsonPath, new BlobReader(new Blob([JSON.stringify(payload)])));
        await zip.add(mediaPath, new BlobReader(new Blob([Uint8Array.of(4, 5)])));
        const filename = path.join(folder, `uebergabe-${foreign}.zip`);
        fs.writeFileSync(filename, new Uint8Array(await (await zip.close()).arrayBuffer()));
        const result = await checkBackup(filename);
        assert.equal(result.valid, !foreign, result.errors.join('\n'));
        if (foreign) assert.match(result.errors.join('\n'), /falsch zugeordnet/);
        else assert.equal(result.photos, 1);
    }
});

test('Prüfskript erkennt widersprüchliche IDs in einem entpackten Altbackup und verändert keine Datei', async () => {
    const root = path.join(folder, 'legacy');
    fs.mkdirSync(path.join(root, 'Schacht_A'), { recursive: true });
    fs.mkdirSync(path.join(root, 'Schacht_B'));
    const payload = JSON.stringify({ projects: [project], records: [record] });
    fs.writeFileSync(path.join(root, 'Schacht_A', 'schacht.json'), payload);
    fs.writeFileSync(path.join(root, 'Schacht_B', 'schacht.json'), payload);
    fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify({ project, records: [record.id, 'record-2'], files: [
        { path: 'Projekt/Schacht_A/schacht.json', type: 'json', recordId: record.id },
        { path: 'Projekt/Schacht_B/schacht.json', type: 'json', recordId: 'record-2' }
    ] }));
    const result = await checkBackup(root);
    assert.equal(result.valid, false);
    assert.match(result.errors.join('\n'), /Manifest-ID record-2/);
    assert.match(result.errors.join('\n'), /mehrfach enthalten/);
    assert.equal(fs.readFileSync(path.join(root, 'Schacht_B', 'schacht.json'), 'utf8'), payload);
});

async function fixture(name, changed = false) {
    const header = { format: BACKUP_FORMAT, formatVersion: FORMAT_VERSION, schemaVersion: SCHEMA_VERSION, backupId: 'audit-fixture', scope: 'project', projectId: project.id,
        counts: { projects: 1, projectTrash: 0, records: 1, trash: 0, settings: 0, media: 1 } };
    const photoPath = 'media/record-1/original.jpg';
    const values = [
        ['backup.json', header, { kind: 'header' }],
        ['projects/project-1.json', { data: project }, { kind: 'project', store: 'projects', id: project.id }],
        ['records/record-1.json', { data: { ...record, fotos: [{ id: 'photo-1' }] }, media: [{ path: photoPath, kind: 'photo', index: 0, photoId: 'photo-1', type: 'image/jpeg' }] }, { kind: 'record', store: 'records', id: record.id }],
        [photoPath, new Uint8Array([1, 2, 3, 4]), { kind: 'media', store: 'records', recordId: record.id }]
    ];
    const inventory = [], destination = new BlobWriter(), zip = new ZipWriter(destination, { level: 0, useWebWorkers: false });
    for (const [filename, data, metadata] of values) {
        const bytes = data instanceof Uint8Array ? data : new TextEncoder().encode(JSON.stringify(data));
        inventory.push({ path: filename, size: bytes.length, sha256: checksum(bytes), ...metadata });
        const content = changed && filename === photoPath ? new Uint8Array([9, 2, 3, 4]) : bytes;
        await zip.add(filename, new BlobReader(new Blob([content])));
    }
    const manifest = new TextEncoder().encode(inventory.map(row => JSON.stringify(row)).join('\n') + '\n');
    await zip.add('manifest.ndjson', new BlobReader(new Blob([manifest])));
    await zip.add('complete.json', new BlobReader(new Blob([JSON.stringify({ backupId: header.backupId, counts: header.counts, manifestSha256: checksum(manifest) })])));
    const filename = path.join(folder, name);
    fs.writeFileSync(filename, new Uint8Array(await (await zip.close()).arrayBuffer()));
    return filename;
}

test('Prüfskript bestätigt ein vollständiges neues ZIP mit SHA-256-Prüfsummen', async () => {
    const result = await checkBackup(await fixture('valid.zip'));
    assert.deepEqual(result.errors, []);
    assert.equal(result.valid, true);
    assert.equal(result.photos, 1);
    assert.equal(result.records, 1);
});

test('Prüfskript erkennt veränderte Medien auch mit gültiger ZIP-Prüfsumme', async () => {
    const result = await checkBackup(await fixture('corrupt.zip', true));
    assert.equal(result.valid, false);
    assert.match(result.errors.join('\n'), /SHA-256-Prüfsumme/);
});
