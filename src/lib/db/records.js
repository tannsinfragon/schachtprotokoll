import { createId, validationHintsProject } from '../model.js';
import { dataTransaction, openDatabase, request } from './connection.js';
import { markProjectChange } from './settings.js';

export async function recordGet(id, token = null) {
    const record = await request('records', 'readonly', store => store.get(id), token);
    // WebKit unter Windows kann beim Überschreiben eines Schachts die Dateien
    // seiner eigenen IndexedDB-Blobs verlieren. Vor dem Bearbeiten vom alten
    // Speicherort lösen. Die zusätzliche Kopie bleibt auf diesen Port begrenzt.
    if (record && globalThis.navigator?.platform === 'Win32' && navigator.vendor === 'Apple Computer, Inc.') {
        const copy = async blob => {
            const bytes = await blob.arrayBuffer();
            if (bytes.byteLength !== blob.size) throw new Error('Das gespeicherte Bild ist unvollständig.');
            return new Blob([bytes], { type: blob.type });
        };
        for (const photo of record.fotos || []) {
            if (photo.blob instanceof Blob) photo.blob = await copy(photo.blob);
        }
        if (record.skizze?.image instanceof Blob) record.skizze.image = await copy(record.skizze.image);
    }
    return record;
}

export function withNewRecordRevision(record) {
    return { ...record, _recordRevision: createId() };
}

export class RecordConflictError extends Error {
    constructor() {
        super('Dieser Schacht wurde in einem anderen Fenster geändert, verschoben oder gelöscht. Der Entwurf bleibt hier geöffnet. Über «Änderungen vergleichen» lässt er sich als Kopie sichern.');
    }
}

export async function recordPut(record, { requireCurrent = false, insertOnly = false } = {}) {
    const revised = withNewRecordRevision(record);
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        // Die Übersicht kann in einem anderen Tab noch ein inzwischen gelöschtes Projekt zeigen.
        const tx = dataTransaction(db, ['records', 'projects']);
        const store = tx.objectStore('records');
        const current = requireCurrent ? store.get(revised.id) : null;
        const project = tx.objectStore('projects').getKey(revised.projectId);
        let writeError;
        project.onsuccess = () => {
            const saved = current?.result;
            try {
                if (requireCurrent && (!saved || saved.projectId !== revised.projectId || saved._recordRevision !== record._recordRevision)) {
                    throw new RecordConflictError();
                }
                if (project.result === undefined) {
                    if (requireCurrent) throw new RecordConflictError();
                    throw new Error('Das Projekt ist nicht mehr aktiv. Bitte die Projektübersicht öffnen und ein aktives Projekt wählen.');
                }
                if (insertOnly) store.add(revised);
                else store.put(revised);
            } catch (error) {
                writeError = error;
                tx.abort();
            }
        };
        tx.oncomplete = () => resolve(revised._recordRevision);
        tx.onabort = () => reject(writeError || tx.transferError || tx.error || new Error('Speichern abgebrochen.'));
    });
}
export const recordsByProject = projectId => request('records', 'readonly', store => store.index('projectId').getAll(projectId));
const projectKeys = (name, projectId, token) => request(name, 'readonly', store => store.index('projectId').getAllKeys(projectId), token);
export const recordIdsByProject = (projectId, token) => projectKeys('records', projectId, token);
export const projectsAll = () => request('projects', 'readonly', store => store.getAll());
export const projectGet = (id, token = null) => request('projects', 'readonly', store => store.get(id), token);
export const projectTrashGet = (id, token = null) => request('projectTrash', 'readonly', store => store.get(id), token);
export const projectTrashAll = () => request('projectTrash', 'readonly', store => store.getAll());

export function withNewProjectRevision(project) {
    return { ...project, _projectRevision: createId() };
}

export async function projectPut(project, { requireCurrent = false } = {}) {
    await writeProject(project, requireCurrent);
    return project.id;
}

// Wenn kein Zielprojekt mehr existiert, sollen Projekt und Entwurf gemeinsam gespeichert werden.
export function createProjectWithRecord(project, record) {
    if (record.projectId !== project.id) throw new Error('Der Schacht gehört nicht zum neuen Projekt.');
    return writeProject(project, false, record);
}

async function writeProject(project, requireCurrent, initialRecord = null) {
    const db = await openDatabase();
    const revised = withNewProjectRevision(project);
    const record = initialRecord && withNewRecordRevision(initialRecord);
    return new Promise((resolve, reject) => {
        const stores = ['projects', 'projectTrash'];
        if (record) stores.push('records');
        const tx = dataTransaction(db, stores);
        const store = tx.objectStore('projects');
        const active = store.getAll();
        const trash = tx.objectStore('projectTrash').getAll();
        let validationError;
        trash.onsuccess = () => {
            const previous = active.result.find(item => item.id === project.id);
            const deleted = trash.result.some(item => item.id === project.id);
            const conflict = requireCurrent ? !previous || previous._projectRevision !== project._projectRevision : Boolean(previous);
            if (deleted || conflict) {
                validationError = new Error('Das Projekt wurde in einem anderen Fenster geändert oder gelöscht. Die Eingaben bleiben im Dialog erhalten.');
                tx.abort();
                return;
            }
            const [hint] = validationHintsProject(project, active.result, trash.result);
            if (hint) {
                validationError = new Error(hint.text);
                tx.abort();
                return;
            }
            try {
                store.put(revised);
                if (record) tx.objectStore('records').add(record);
            } catch (error) {
                validationError = error;
                tx.abort();
            }
        };
        tx.oncomplete = () => resolve({ project: revised, record });
        tx.onabort = () => reject(validationError || tx.transferError || tx.error || new Error('Projekt konnte nicht gespeichert werden.'));
    });
}

export async function moveRecordsToProject(ids, projectId) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = dataTransaction(db, ['records', 'projects']);
        const records = tx.objectStore('records');
        const projects = tx.objectStore('projects');
        let failed = false;
        const timestamp = new Date().toISOString();
        ids.forEach(id => {
            const get = records.get(id);
            get.onsuccess = () => {
                if (!get.result) { failed = true; tx.abort(); return; }
                if (get.result.projectId !== projectId) markProjectChange(tx, get.result.projectId, timestamp);
                records.put(withNewRecordRevision({ ...get.result, projectId, updatedAt: timestamp }));
            };
        });
        const projectRequest = projects.get(projectId);
        projectRequest.onsuccess = () => {
            if (!projectRequest.result) { failed = true; tx.abort(); return; }
            projects.put(withNewProjectRevision({ ...projectRequest.result, updatedAt: timestamp }));
        };
        tx.oncomplete = () => resolve(ids.length);
        tx.onerror = () => { if (!failed) reject(tx.transferError || tx.error); };
        tx.onabort = () => reject(tx.transferError || new Error(failed ? 'Ein Schacht oder das Zielprojekt wurde nicht gefunden.' : 'Verschieben abgebrochen.'));
    });
}
