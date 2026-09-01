import { DB_NAME, DB_VERSION, TRASH_RETENTION_DAYS } from './config.js';

let connection;

export function openDatabase() {
    if (connection) return connection;
    connection = new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains('records')) {
                const records = db.createObjectStore('records', { keyPath: 'id' });
                records.createIndex('updatedAt', 'updatedAt');
                records.createIndex('status', 'status');
            }
            if (!db.objectStoreNames.contains('trash')) {
                const trash = db.createObjectStore('trash', { keyPath: 'id' });
                trash.createIndex('deletedAt', 'deletedAt');
            }
            if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
        };
        request.onsuccess = () => {
            const db = request.result;
            db.onversionchange = () => db.close();
            resolve(db);
        };
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('Die lokale Datenbank wird durch einen anderen Tab blockiert.'));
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

export async function recordsPutMany(records) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('records', 'readwrite');
        const store = tx.objectStore('records');
        records.forEach(record => store.put(record));
        tx.oncomplete = () => resolve(records.length);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('Import abgebrochen.'));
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
            trash.put({ ...get.result, deletedAt: new Date().toISOString() });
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
        const tx = db.transaction(['records', 'trash'], 'readwrite');
        const records = tx.objectStore('records');
        const trash = tx.objectStore('trash');
        const get = trash.get(id);
        get.onsuccess = () => {
            if (!get.result) return;
            const { deletedAt, ...record } = get.result;
            record.updatedAt = new Date().toISOString();
            records.put(record);
            trash.delete(id);
        };
        tx.oncomplete = () => resolve(Boolean(get.result));
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('Wiederherstellung abgebrochen.'));
    });
}

export async function cleanupTrash() {
    const items = await trashAll();
    const limit = Date.now() - TRASH_RETENTION_DAYS * 86400000;
    const expired = items.filter(item => Date.parse(item.deletedAt) < limit);
    await Promise.all(expired.map(item => trashDelete(item.id)));
    return expired.length;
}

export async function settingGet(key, fallback = null) {
    const item = await request('settings', 'readonly', store => store.get(key));
    return item?.value ?? fallback;
}

export const settingSet = (key, value) => request('settings', 'readwrite', store => store.put({ key, value }));

