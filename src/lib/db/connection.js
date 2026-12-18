import { DB_NAME, DB_OPEN_TIMEOUT_MS, DB_VERSION, SCHEMA_VERSION } from '../config.js';
import { createId } from '../model.js';
import { LOCK_KEY } from '../backup/constants.js';

/** @type {Promise<IDBDatabase> | null} */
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
            } else records = tx.objectStore('records');
            if (records.indexNames.contains('status')) records.deleteIndex('status');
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

/**
 * @param {IDBDatabase} db
 * @param {string | string[]} names
 * @param {'readonly' | 'readwrite'} [mode]
 * @param {string | null} [token]
 */
export function dataTransaction(db, names, mode = 'readwrite', token = null) {
    const stores = [...new Set([...(Array.isArray(names) ? names : [names]), 'settings'])];
    /** @type {IDBTransaction & {transferError?: Error}} */
    const tx = db.transaction(stores, mode);
    const check = tx.objectStore('settings').get(LOCK_KEY);
    check.onsuccess = () => {
        const lock = check.result?.value;
        const wrongOwner = lock && lock.token !== token;
        const changing = lock && ['applying', 'rollback'].includes(lock.phase);
        if ((mode === 'readwrite' && wrongOwner) || (mode === 'readonly' && wrongOwner && changing) || (token && (!lock || lock.token !== token))) {
            tx.transferError = new Error('Eine Datensicherung oder Wiederherstellung läuft in einem anderen Fenster. Bitte den Vorgang zuerst abschliessen.');
            tx.abort();
        }
    };
    return tx;
}

/**
 * @template T
 * @param {string} storeName
 * @param {'readonly' | 'readwrite'} mode
 * @param {(store: IDBObjectStore) => IDBRequest<T>} operation
 * @param {string | null} [token]
 * @returns {Promise<T>}
 */
export async function request(storeName, mode, operation, token = null) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const transaction = dataTransaction(db, storeName, mode, token);
        const store = transaction.objectStore(storeName);
        let result;
        try { result = operation(store); } catch (error) { reject(error); return; }
        transaction.oncomplete = () => resolve(result.result);
        transaction.onerror = () => reject(transaction.transferError || transaction.error || result?.error);
        transaction.onabort = () => reject(transaction.transferError || transaction.error || new Error('Datenbankvorgang abgebrochen.'));
    });
}
