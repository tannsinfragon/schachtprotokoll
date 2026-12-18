import { BLOCK_BYTES, checkAbort } from './constants.js';

const STAGE_DB = 'schachtprotokollNextBackupTemporary';
let connection;
export function openStaging() {
    if (!connection) connection = new Promise((resolve, reject) => {
        const request = indexedDB.open(STAGE_DB, 1);
        request.onupgradeneeded = () => {
            for (const [name, keyPath] of [['items', ['jobId', 'store', 'id']], ['files', ['jobId', 'path']], ['chunks', ['jobId', 'path', 'offset']]]) {
                const store = request.result.createObjectStore(name, { keyPath });
                store.createIndex('jobId', 'jobId');
            }
        };
        request.onsuccess = () => { request.result.onversionchange = () => { request.result.close(); connection = null; }; resolve(request.result); };
        request.onerror = () => { connection = null; reject(request.error); };
        request.onblocked = () => { connection = null; reject(new Error('Die temporäre Importablage ist durch ein anderes Fenster blockiert.')); };
    });
    return connection;
}

export async function stageRequest(name, operation, mode = 'readwrite') {
    const db = await openStaging();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(name, mode);
        let result;
        try { result = operation(tx.objectStore(name)); } catch (error) { tx.abort(); reject(error); return; }
        tx.oncomplete = () => resolve(result?.result);
        tx.onerror = tx.onabort = () => reject(tx.error || result?.error || new Error('Temporäre Importablage abgebrochen.'));
    });
}

export const stagePut = (name, value) => stageRequest(name, store => store.put(value));
export const stageGet = (name, key) => stageRequest(name, store => store.get(key), 'readonly');

// Frische kurze Transaktion pro Element: kein await auf Dateizugriffe in einer offenen IDB-Transaktion.
export async function* stageIterate(name, jobId, store) {
    const db = await openStaging();
    const prefix = store === undefined ? [jobId] : [jobId, store];
    let previous;
    while (true) {
        const row = await new Promise((resolve, reject) => {
            const tx = db.transaction(name, 'readonly');
            const range = IDBKeyRange.bound(previous || prefix, [...prefix, []], Boolean(previous), true);
            const request = tx.objectStore(name).openCursor(range);
            request.onsuccess = () => {
                const cursor = request.result;
                resolve(cursor && cursor.value.jobId === jobId ? { key: cursor.primaryKey, value: cursor.value } : null);
            };
            request.onerror = () => reject(request.error);
        });
        if (!row) return;
        previous = row.key;
        yield row.value;
    }
}

export async function clearStaging(jobId) {
    const db = await openStaging();
    for (const name of ['chunks', 'files', 'items']) await new Promise((resolve, reject) => {
        const tx = db.transaction(name, 'readwrite');
        const store = tx.objectStore(name);
        store.index('jobId').openKeyCursor(IDBKeyRange.only(jobId)).onsuccess = event => {
            const cursor = event.target.result;
            if (cursor) { store.delete(cursor.primaryKey); cursor.continue(); }
        };
        tx.oncomplete = resolve;
        tx.onabort = tx.onerror = () => reject(tx.error);
    });
}

export async function storeBlobChunks(jobId, path, blob, signal) {
    let offset = 0;
    while (offset < blob.size) {
        checkAbort(signal);
        const part = blob.slice(offset, offset + BLOCK_BYTES);
        await stagePut('chunks', { jobId, path, offset, blob: part });
        offset += part.size;
    }
}

export async function stagedBlob(jobId, path, type = '') {
    const db = await openStaging();
    const parts = await new Promise((resolve, reject) => {
        const tx = db.transaction('chunks', 'readonly');
        const values = [];
        const range = IDBKeyRange.bound([jobId, path, 0], [jobId, path, Number.MAX_SAFE_INTEGER]);
        tx.objectStore('chunks').openCursor(range).onsuccess = event => {
            const cursor = event.target.result;
            if (!cursor) { resolve(values); return; }
            values.push(cursor.value.blob);
            cursor.continue();
        };
        tx.onerror = () => reject(tx.error);
    });
    return new Blob(parts, { type });
}
