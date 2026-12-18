import { BACKUP_CHANGE_PREFIX } from '../backup/constants.js';
import { dataTransaction, openDatabase, request } from './connection.js';

export function markProjectChange(tx, projectId, timestamp) {
    tx.objectStore('settings').put({ key: BACKUP_CHANGE_PREFIX + projectId, value: timestamp });
}

export async function projectBackupChangeTimes() {
    const upper = BACKUP_CHANGE_PREFIX.slice(0, -1) + '0';
    const rows = await request('settings', 'readonly', store => store.getAll(IDBKeyRange.bound(BACKUP_CHANGE_PREFIX, upper, false, true)));
    return new Map(rows.map(row => [row.key.slice(BACKUP_CHANGE_PREFIX.length), row.value]));
}

export async function settingGet(key, fallback = null, token = null) {
    const item = await request('settings', 'readonly', store => store.get(key), token);
    return item?.value ?? fallback;
}

export const settingSet = (key, value) => request('settings', 'readwrite', store => store.put({ key, value }));

export function backupEvidenceWithChanges(previous, { projectIds, createdAt, backupId, status, invalidated = [] }) {
    const dates = Object.assign(Object.create(null), previous.dates);
    const evidence = Object.assign(Object.create(null), previous.evidence);
    let changed = false;
    for (const id of invalidated) {
        if (Object.hasOwn(dates, id) || Object.hasOwn(evidence, id)) changed = true;
        delete dates[id];
        delete evidence[id];
    }
    const time = Date.parse(createdAt);
    if (Number.isFinite(time)) {
        const timestamp = new Date(Math.min(time, Date.now())).toISOString();
        for (const id of projectIds) {
            if (dates[id] && dates[id] > timestamp) continue;
            dates[id] = timestamp;
            evidence[id] = { backupId, status, createdAt };
            changed = true;
        }
    }
    return { dates, evidence, changed };
}

export async function saveBackupEvidence(projectIds, createdAt, backupId, status, { token = null } = {}) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = dataTransaction(db, 'settings', 'readwrite', token);
        const store = tx.objectStore('settings');
        const priorDates = store.get('backups');
        const priorEvidence = store.get('backupEvidence');
        let dates;
        priorEvidence.onsuccess = () => {
            const updated = backupEvidenceWithChanges({ dates: priorDates.result?.value, evidence: priorEvidence.result?.value },
                { projectIds, createdAt, backupId, status });
            dates = updated.dates;
            if (updated.changed) {
                store.put({ key: 'backups', value: dates });
                store.put({ key: 'backupEvidence', value: updated.evidence });
            }
        };
        tx.oncomplete = () => resolve(dates);
        tx.onabort = () => reject(tx.transferError || tx.error || new Error('Der Sicherungsnachweis konnte nicht gespeichert werden.'));
    });
}
