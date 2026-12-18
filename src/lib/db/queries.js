import { dataTransaction, openDatabase, request } from './connection.js';

const READ_PAGE_SIZE = 16;

async function projectRecordPage(name, projectId, previous, token) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = dataTransaction(db, name, 'readonly', token);
        const query = tx.objectStore(name).index('projectId').openCursor(projectId);
        const rows = [];
        query.onsuccess = () => {
            const cursor = query.result;
            if (!cursor) return;
            if (!rows.length && previous !== undefined) {
                const comparison = indexedDB.cmp(cursor.primaryKey, previous);
                if (comparison < 0) { cursor.continuePrimaryKey(projectId, previous); return; }
                if (comparison === 0) { cursor.continue(); return; }
            }
            rows.push(cursor.value);
            if (rows.length < READ_PAGE_SIZE) cursor.continue();
        };
        tx.oncomplete = () => resolve(rows);
        tx.onabort = tx.onerror = () => reject(tx.transferError || tx.error);
    });
}

export async function* iterateStore(name, { projectId = null, token = null } = {}) {
    if (projectId && !['records', 'trash'].includes(name)) {
        if (['projects', 'projectTrash'].includes(name)) {
            const value = await request(name, 'readonly', store => store.get(projectId), token);
            if (value) yield value;
        }
        return;
    }
    let previous;
    while (true) {
        const page = projectId
            ? await projectRecordPage(name, projectId, previous, token)
            : await request(name, 'readonly', store => store.getAll(previous === undefined ? null : IDBKeyRange.lowerBound(previous, true), READ_PAGE_SIZE), token);
        yield* page;
        if (page.length < READ_PAGE_SIZE) return;
        previous = name === 'settings' ? page.at(-1).key : page.at(-1).id;
    }
}

export function recordSummary(record) {
    const { id, projectId, createdAt, updatedAt, deletedAt, projectDeleteState, projectDeletePreviousDeletedAt } = record;
    return { id, projectId, createdAt, updatedAt, deletedAt, projectDeleteState, projectDeletePreviousDeletedAt,
        allgemein: structuredClone(record.allgemein || {}),
        fotos: (record.fotos || []).map(({ blob, data, ...photo }) => photo) };
}

export async function recordSummaries(name = 'records', projectId = null) {
    const result = [];
    for await (const record of iterateStore(name, { projectId })) result.push(recordSummary(record));
    return result;
}
