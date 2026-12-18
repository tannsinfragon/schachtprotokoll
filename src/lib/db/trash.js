import { TRASH_RETENTION_DAYS } from '../config.js';
import { BACKUP_CHANGE_PREFIX, RETENTION_KEY } from '../backup/constants.js';
import { dataTransaction, openDatabase, request } from './connection.js';
import { projectTrashAll, withNewProjectRevision, withNewRecordRevision } from './records.js';
import { recordSummaries } from './queries.js';
import { markProjectChange, settingGet } from './settings.js';

export async function moveRecordToTrash(id) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = dataTransaction(db, ['records', 'trash']);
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
        tx.onerror = () => reject(tx.transferError || tx.error);
        tx.onabort = () => reject(tx.transferError || tx.error || new Error('Löschen abgebrochen.'));
    });
}

export const trashAll = () => request('trash', 'readonly', store => store.getAll());

export async function trashDelete(id) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = dataTransaction(db, 'trash');
        const store = tx.objectStore('trash');
        const item = store.get(id);
        item.onsuccess = () => {
            if (!item.result) return;
            markProjectChange(tx, item.result.projectId, new Date().toISOString());
            store.delete(id);
        };
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.transferError || tx.error || new Error('Der Schacht konnte nicht endgültig gelöscht werden.'));
    });
}

export async function restoreTrashRecord(id) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = dataTransaction(db, ['records', 'trash', 'projects']);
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
                records.put(withNewRecordRevision(record));
                trash.delete(id);
            };
        };
        tx.oncomplete = () => resolve(Boolean(get.result));
        tx.onerror = () => reject(tx.transferError || tx.error);
        tx.onabort = () => reject(tx.transferError || new Error('Das zugehörige Projekt ist nicht verfügbar.'));
    });
}

/**
 * @param {IDBObjectStore} store
 * @param {string} projectId
 * @param {(cursor: IDBCursorWithValue) => void} visit
 */
function forProjectRecords(store, projectId, visit) {
    const query = store.index('projectId').openCursor(projectId);
    query.onsuccess = () => {
        const cursor = query.result;
        if (!cursor) return;
        visit(cursor);
        cursor.continue();
    };
}

export async function moveProjectToTrash(id) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = dataTransaction(db, ['projects', 'projectTrash', 'records', 'trash']);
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
            forProjectRecords(records, id, cursor => {
                trash.put({ ...cursor.value, projectDeleteState: 'active', projectDeletePreviousDeletedAt: null, deletedAt });
                cursor.delete();
            });
            forProjectRecords(trash, id, cursor => {
                const item = cursor.value;
                cursor.update({ ...item, projectDeleteState: item.projectDeleteState || 'trash', projectDeletePreviousDeletedAt: item.projectDeletePreviousDeletedAt || item.deletedAt, deletedAt });
            });
            projects.delete(id);
        };
        tx.oncomplete = () => resolve(Boolean(get.result));
        tx.onerror = () => reject(tx.transferError || tx.error);
        tx.onabort = () => reject(tx.transferError || new Error('Projekt konnte nicht in den Papierkorb verschoben werden.'));
    });
}

export async function restoreTrashProject(id) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = dataTransaction(db, ['projects', 'projectTrash', 'records', 'trash']);
        const projects = tx.objectStore('projects');
        const trash = tx.objectStore('projectTrash');
        const records = tx.objectStore('records');
        const recordTrash = tx.objectStore('trash');
        const get = trash.get(id);
        get.onsuccess = () => {
            if (!get.result) return;
            const { deletedAt, ...project } = get.result;
            project.updatedAt = new Date().toISOString();
            projects.put(withNewProjectRevision(project));
            forProjectRecords(recordTrash, id, cursor => {
                const item = cursor.value;
                if (item.projectDeleteState === 'active') {
                    const { deletedAt: ignoredDeletedAt, projectDeleteState, projectDeletePreviousDeletedAt, ...record } = item;
                    record.updatedAt = new Date().toISOString();
                    records.put(withNewRecordRevision(record));
                    cursor.delete();
                } else {
                    const { projectDeleteState, projectDeletePreviousDeletedAt, ...record } = item;
                    cursor.update({ ...record, deletedAt: projectDeletePreviousDeletedAt || record.deletedAt });
                }
            });
            trash.delete(id);
        };
        tx.oncomplete = () => resolve(Boolean(get.result));
        tx.onerror = () => reject(tx.transferError || tx.error);
        tx.onabort = () => reject(tx.transferError || new Error('Projekt konnte nicht wiederhergestellt werden.'));
    });
}

export async function purgeTrashProject(id) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = dataTransaction(db, ['projects', 'projectTrash', 'records', 'trash']);
        const projects = tx.objectStore('projects');
        const projectTrash = tx.objectStore('projectTrash');
        const records = tx.objectStore('records');
        const recordTrash = tx.objectStore('trash');
        const get = projectTrash.get(id);
        get.onsuccess = () => {
            if (!get.result) return;
            forProjectRecords(records, id, cursor => {
                cursor.delete();
            });
            forProjectRecords(recordTrash, id, cursor => {
                cursor.delete();
            });
            projectTrash.delete(id);
            projects.delete(id);
            tx.objectStore('settings').delete(BACKUP_CHANGE_PREFIX + id);
        };
        tx.oncomplete = () => resolve(Boolean(get.result));
        tx.onerror = () => reject(tx.transferError || tx.error);
        tx.onabort = () => reject(tx.transferError || new Error('Projekt konnte nicht endgültig gelöscht werden.'));
    });
}

export function trashExpiry(store, item, retention) {
    const original = Date.parse(item.deletedAt) + TRASH_RETENTION_DAYS * 86400000;
    const extended = retention?.[`${store}/${item.id}`];
    return Number.isFinite(extended) ? Math.max(original, extended) : original;
}

export async function cleanupTrash() {
    const records = await recordSummaries('trash');
    const projects = await projectTrashAll();
    const retention = await settingGet(RETENTION_KEY, {});
    const now = Date.now();
    const expiredProjects = projects.filter(item => trashExpiry('projectTrash', item, retention) <= now);
    const expiredProjectIds = new Set(expiredProjects.map(item => item.id));
    const expiredRecords = records.filter(item => !expiredProjectIds.has(item.projectId) && trashExpiry('trash', item, retention) <= now);
    for (const item of expiredRecords) await trashDelete(item.id);
    for (const item of expiredProjects) await purgeTrashProject(item.id);
    return expiredRecords.length + expiredProjects.length;
}
