import { DB_NAME, DB_OPEN_TIMEOUT_MS, DB_VERSION, SCHEMA_VERSION, TRASH_RETENTION_DAYS } from './config.js';
import { createId } from './model.js';

let connection;

function createLegacyProject(id, timestamp) {
    return {
        id, schemaVersion: SCHEMA_VERSION, name: 'Bestehende Schächte', nummer: '', auftraggeber: '', gemeinde: '',
        beschreibung: 'Beim Datenbankupgrade automatisch erstelltes Sammelprojekt.', startdatum: '', enddatum: '',
        createdAt: timestamp, updatedAt: timestamp
    };
}

export function openDatabase() {
    if (connection) return connection;
    connection = new Promise((resolve, reject) => {
        const openRequest = indexedDB.open(DB_NAME, DB_VERSION);
        // Notbremse: Hinter einem fremden, blockierten Upgrade oder Löschen bleibt die Anfrage ohne
        // jedes Ereignis (auch ohne onblocked). Nach Ablauf wartet niemand mehr auf die Verbindung –
        // kommt sie doch noch, wird sie sofort geschlossen, damit sie nichts Späteres aufhält.
        const notbremse = setTimeout(() => {
            openRequest.onsuccess = () => openRequest.result.close();
            reject(new Error('Die lokale Datenbank antwortet nicht – vermutlich blockiert durch ein anderes Fenster. Bitte alle weiteren Tabs dieser App schliessen und neu laden.'));
        }, DB_OPEN_TIMEOUT_MS);
        openRequest.onupgradeneeded = event => {
            // Ab hier läuft die Anfrage nachweislich – ein langes Upgrade (etwa die Migration
            // vieler Altdatensätze) darf nicht als Blockade gelten.
            clearTimeout(notbremse);
            const db = openRequest.result;
            const tx = openRequest.transaction;
            let records;
            if (!db.objectStoreNames.contains('records')) {
                records = db.createObjectStore('records', { keyPath: 'id' });
                records.createIndex('updatedAt', 'updatedAt');
                records.createIndex('status', 'status');
            } else records = tx.objectStore('records');
            if (!records.indexNames.contains('projectId')) records.createIndex('projectId', 'projectId');

            let trash;
            if (!db.objectStoreNames.contains('trash')) {
                trash = db.createObjectStore('trash', { keyPath: 'id' });
                trash.createIndex('deletedAt', 'deletedAt');
            } else trash = tx.objectStore('trash');
            if (!trash.indexNames.contains('projectId')) trash.createIndex('projectId', 'projectId');

            let projects;
            if (!db.objectStoreNames.contains('projects')) {
                projects = db.createObjectStore('projects', { keyPath: 'id' });
                projects.createIndex('nummer', 'nummer');
                projects.createIndex('updatedAt', 'updatedAt');
            } else projects = tx.objectStore('projects');

            if (!db.objectStoreNames.contains('projectTrash')) {
                const projectTrash = db.createObjectStore('projectTrash', { keyPath: 'id' });
                projectTrash.createIndex('deletedAt', 'deletedAt');
                projectTrash.createIndex('nummer', 'nummer');
            }
            if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });

            if (event.oldVersion > 0 && event.oldVersion < 2) {
                const legacyProjectId = createId();
                const timestamp = new Date().toISOString();
                let projectCreated = false;
                const ensureProject = () => {
                    if (projectCreated) return;
                    projects.put(createLegacyProject(legacyProjectId, timestamp));
                    projectCreated = true;
                };
                [records, trash].forEach(store => {
                    const cursorRequest = store.openCursor();
                    cursorRequest.onsuccess = () => {
                        const cursor = cursorRequest.result;
                        if (!cursor) return;
                        const item = cursor.value;
                        if (!item.projectId) {
                            ensureProject();
                            item.projectId = legacyProjectId;
                            item.schemaVersion = SCHEMA_VERSION;
                            cursor.update(item);
                        }
                        cursor.continue();
                    };
                });
            }
        };
        openRequest.onsuccess = () => {
            clearTimeout(notbremse);
            const db = openRequest.result;
            db.onversionchange = () => { db.close(); connection = null; };
            resolve(db);
        };
        openRequest.onerror = () => { clearTimeout(notbremse); reject(openRequest.error); };
    }).catch(error => {
        // Eine gescheiterte Verbindung darf nicht zwischengespeichert bleiben: sonst liefert
        // jeder spätere Aufruf denselben veralteten Fehler, bis die Seite neu geladen wird.
        connection = null;
        throw error;
    });
    return connection;
}

async function request(storeName, mode, operation) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, mode);
        const store = transaction.objectStore(storeName);
        let result;
        try { result = operation(store); } catch (error) { reject(error); return; }
        transaction.oncomplete = () => resolve(result?.result ?? result);
        transaction.onerror = () => reject(transaction.error || result?.error);
        transaction.onabort = () => reject(transaction.error || new Error('Datenbankvorgang abgebrochen.'));
    });
}

export const recordsAll = () => request('records', 'readonly', store => store.getAll());
export const recordGet = id => request('records', 'readonly', store => store.get(id));
export const recordPut = record => request('records', 'readwrite', store => store.put(record));
export const recordsByProject = projectId => request('records', 'readonly', store => store.index('projectId').getAll(projectId));
export const projectsAll = () => request('projects', 'readonly', store => store.getAll());
export const projectGet = id => request('projects', 'readonly', store => store.get(id));
export const projectPut = project => request('projects', 'readwrite', store => store.put(project));
export const projectTrashAll = () => request('projectTrash', 'readonly', store => store.getAll());
export const projectTrashDelete = id => request('projectTrash', 'readwrite', store => store.delete(id));

export async function recordsPutMany(records) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('records', 'readwrite');
        const store = tx.objectStore('records');
        records.forEach(record => store.put(record));
        tx.oncomplete = () => resolve(records.length);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('Speichern abgebrochen.'));
    });
}

export async function importProjectData(projects, records) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(['projects', 'projectTrash', 'records', 'trash'], 'readwrite');
        const projectStore = tx.objectStore('projects');
        const projectTrash = tx.objectStore('projectTrash');
        const recordStore = tx.objectStore('records');
        const recordTrash = tx.objectStore('trash');
        projects.forEach(project => { projectStore.put(project); projectTrash.delete(project.id); });
        records.forEach(record => { recordStore.put(record); recordTrash.delete(record.id); });
        tx.oncomplete = () => resolve({ projects: projects.length, records: records.length });
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('Import abgebrochen.'));
    });
}

export async function moveRecordsToProject(ids, projectId) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(['records', 'projects'], 'readwrite');
        const records = tx.objectStore('records');
        const projects = tx.objectStore('projects');
        let failed = false;
        const timestamp = new Date().toISOString();
        ids.forEach(id => {
            const get = records.get(id);
            get.onsuccess = () => {
                if (!get.result) { failed = true; tx.abort(); return; }
                records.put({ ...get.result, projectId, updatedAt: timestamp });
            };
        });
        const projectRequest = projects.get(projectId);
        projectRequest.onsuccess = () => {
            if (!projectRequest.result) { failed = true; tx.abort(); return; }
            projects.put({ ...projectRequest.result, updatedAt: timestamp });
        };
        tx.oncomplete = () => resolve(ids.length);
        tx.onerror = () => { if (!failed) reject(tx.error); };
        tx.onabort = () => reject(new Error(failed ? 'Ein Schacht oder das Zielprojekt wurde nicht gefunden.' : 'Verschieben abgebrochen.'));
    });
}

export async function moveRecordToTrash(id) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(['records', 'trash'], 'readwrite');
        const records = tx.objectStore('records');
        const trash = tx.objectStore('trash');
        const get = records.get(id);
        get.onsuccess = () => {
            if (!get.result) return;
            const { projectDeleteState, projectDeletePreviousDeletedAt, ...record } = get.result;
            trash.put({ ...record, deletedAt: new Date().toISOString() });
            records.delete(id);
        };
        tx.oncomplete = () => resolve(Boolean(get.result));
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('Löschen abgebrochen.'));
    });
}

export const trashAll = () => request('trash', 'readonly', store => store.getAll());
export const trashDelete = id => request('trash', 'readwrite', store => store.delete(id));

export async function restoreTrashRecord(id) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(['records', 'trash', 'projects'], 'readwrite');
        const records = tx.objectStore('records');
        const trash = tx.objectStore('trash');
        const projects = tx.objectStore('projects');
        const get = trash.get(id);
        get.onsuccess = () => {
            if (!get.result) return;
            const projectCheck = projects.get(get.result.projectId);
            projectCheck.onsuccess = () => {
                if (!projectCheck.result) { tx.abort(); return; }
                const { deletedAt, projectDeleteState, projectDeletePreviousDeletedAt, ...record } = get.result;
                record.updatedAt = new Date().toISOString();
                records.put(record);
                trash.delete(id);
            };
        };
        tx.oncomplete = () => resolve(Boolean(get.result));
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(new Error('Das zugehörige Projekt ist nicht verfügbar.'));
    });
}

export async function moveProjectToTrash(id) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(['projects', 'projectTrash', 'records', 'trash'], 'readwrite');
        const projects = tx.objectStore('projects');
        const destination = tx.objectStore('projectTrash');
        const records = tx.objectStore('records');
        const trash = tx.objectStore('trash');
        const get = projects.get(id);
        let handled = false;
        get.onsuccess = () => {
            if (handled) return;
            handled = true;
            if (!get.result) { tx.abort(); return; }
            const deletedAt = new Date().toISOString();
            destination.put({ ...get.result, deletedAt });
            records.index('projectId').openCursor(id).onsuccess = event => {
                const cursor = event.target.result;
                if (!cursor) return;
                trash.put({ ...cursor.value, projectDeleteState: 'active', projectDeletePreviousDeletedAt: null, deletedAt });
                cursor.delete();
                cursor.continue();
            };
            trash.index('projectId').openCursor(id).onsuccess = event => {
                const cursor = event.target.result;
                if (!cursor) return;
                const item = cursor.value;
                cursor.update({ ...item, projectDeleteState: item.projectDeleteState || 'trash', projectDeletePreviousDeletedAt: item.projectDeletePreviousDeletedAt || item.deletedAt, deletedAt });
                cursor.continue();
            };
            projects.delete(id);
        };
        tx.oncomplete = () => resolve(Boolean(get.result));
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(new Error('Projekt konnte nicht in den Papierkorb verschoben werden.'));
    });
}

export async function restoreTrashProject(id) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(['projects', 'projectTrash', 'records', 'trash'], 'readwrite');
        const projects = tx.objectStore('projects');
        const trash = tx.objectStore('projectTrash');
        const records = tx.objectStore('records');
        const recordTrash = tx.objectStore('trash');
        const get = trash.get(id);
        get.onsuccess = () => {
            if (!get.result) return;
            const { deletedAt, ...project } = get.result;
            project.updatedAt = new Date().toISOString();
            projects.put(project);
            recordTrash.index('projectId').openCursor(id).onsuccess = event => {
                const cursor = event.target.result;
                if (!cursor) return;
                const item = cursor.value;
                if (item.projectDeleteState === 'active') {
                    const { deletedAt: ignoredDeletedAt, projectDeleteState, projectDeletePreviousDeletedAt, ...record } = item;
                    record.updatedAt = new Date().toISOString();
                    records.put(record);
                    cursor.delete();
                } else {
                    const { projectDeleteState, projectDeletePreviousDeletedAt, ...record } = item;
                    cursor.update({ ...record, deletedAt: projectDeletePreviousDeletedAt || record.deletedAt });
                }
                cursor.continue();
            };
            trash.delete(id);
        };
        tx.oncomplete = () => resolve(Boolean(get.result));
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(new Error('Projekt konnte nicht wiederhergestellt werden.'));
    });
}

export async function purgeTrashProject(id) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(['projects', 'projectTrash', 'records', 'trash'], 'readwrite');
        const projects = tx.objectStore('projects');
        const projectTrash = tx.objectStore('projectTrash');
        const records = tx.objectStore('records');
        const recordTrash = tx.objectStore('trash');
        const get = projectTrash.get(id);
        get.onsuccess = () => {
            if (!get.result) return;
            records.index('projectId').openCursor(id).onsuccess = event => {
                const cursor = event.target.result;
                if (!cursor) return;
                cursor.delete(); cursor.continue();
            };
            recordTrash.index('projectId').openCursor(id).onsuccess = event => {
                const cursor = event.target.result;
                if (!cursor) return;
                cursor.delete(); cursor.continue();
            };
            projectTrash.delete(id);
            projects.delete(id);
        };
        tx.oncomplete = () => resolve(Boolean(get.result));
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(new Error('Projekt konnte nicht endgültig gelöscht werden.'));
    });
}

export async function cleanupTrash() {
    const [records, projects] = await Promise.all([trashAll(), projectTrashAll()]);
    const limit = Date.now() - TRASH_RETENTION_DAYS * 86400000;
    const expiredProjects = projects.filter(item => Date.parse(item.deletedAt) < limit);
    const expiredProjectIds = new Set(expiredProjects.map(item => item.id));
    const expiredRecords = records.filter(item => Date.parse(item.deletedAt) < limit && !expiredProjectIds.has(item.projectId));
    await Promise.all([
        ...expiredRecords.map(item => trashDelete(item.id)),
        ...expiredProjects.map(item => purgeTrashProject(item.id))
    ]);
    return expiredRecords.length + expiredProjects.length;
}

export async function settingGet(key, fallback = null) {
    const item = await request('settings', 'readonly', store => store.get(key));
    return item?.value ?? fallback;
}

export const settingSet = (key, value) => request('settings', 'readwrite', store => store.put({ key, value }));
