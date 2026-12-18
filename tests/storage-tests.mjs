import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newProject, newRecord } from '../src/lib/model.js';
import {
    createProjectWithRecord, moveProjectToTrash, projectGet, recordGet, recordPut,
    RecordConflictError, trashAll, trashExpiry
} from '../src/lib/db.js';

test('Eine ältere Revision und ein gelöschtes Ziel sperren den Schreibzugriff', async () => {
    const project = newProject({ name: 'Getrennter Testbestand' });
    const { record } = await createProjectWithRecord(project, newRecord({ projectId: project.id }));
    const second = await recordGet(record.id);
    second.allgemein.nummer = '001';
    await recordPut(second, { requireCurrent: true });
    await assert.rejects(recordPut(record, { requireCurrent: true }), RecordConflictError);
    assert.equal((await recordGet(record.id)).allgemein.nummer, '001');
    await moveProjectToTrash(project.id);
    await assert.rejects(recordPut(newRecord({ projectId: project.id }), { insertOnly: true }), /nicht mehr aktiv/);
    assert.equal((await trashAll()).find(item => item.id === record.id).allgemein.nummer, '001');
});

test('Eine doppelte Schacht-ID setzt auch das neue Projekt zurück', async () => {
    const first = newProject({ name: 'Original' });
    const second = newProject({ name: 'Kopie' });
    const { record } = await createProjectWithRecord(first, newRecord({ projectId: first.id }));
    await assert.rejects(createProjectWithRecord(second, { ...record, projectId: second.id }), { name: 'ConstraintError' });
    assert.equal(await projectGet(second.id), undefined);
    assert.equal((await recordGet(record.id)).projectId, first.id);
});

test('WebKit unter Windows liest Fotos und Skizzen vor der Bearbeitung vollständig ein', async t => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { platform: 'Win32', vendor: 'Apple Computer, Inc.' } });
    t.after(() => Object.defineProperty(globalThis, 'navigator', descriptor));
    const project = newProject({ name: 'Medien' });
    const record = newRecord({ projectId: project.id });
    record.fotos = [{ blob: new Blob(['Bild'], { type: 'image/jpeg' }), name: 'Test.jpg' }];
    record.skizze.image = new Blob(['Skizze'], { type: 'image/png' });
    await createProjectWithRecord(project, record);
    const read = t.mock.method(Blob.prototype, 'arrayBuffer');
    const current = await recordGet(record.id);
    assert.equal(read.mock.callCount(), 2);
    assert.equal(current.fotos[0].blob.type, 'image/jpeg');
    assert.equal(await current.fotos[0].blob.text(), 'Bild');
    assert.equal(current.skizze.image.type, 'image/png');
    assert.equal(await current.skizze.image.text(), 'Skizze');
    read.mock.mockImplementationOnce(async () => new ArrayBuffer(0));
    await assert.rejects(recordGet(record.id), /unvollständig/);
});

test('Die Importfrist kann die Aufbewahrung verlängern und nie verkürzen', () => {
    const item = { id: 'A', deletedAt: '2026-01-01T00:00:00Z' };
    const expiry = Date.parse('2026-01-31T00:00:00Z');
    const retention = { 'trash/A': expiry - 1, 'projectTrash/A': expiry + 1 };
    assert.equal(trashExpiry('trash', item, retention), expiry);
    assert.equal(trashExpiry('projectTrash', item, retention), expiry + 1);
});
