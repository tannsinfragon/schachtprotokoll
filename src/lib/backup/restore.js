import { backupEvidenceWithChanges, dataTransaction, iterateStore, openDatabase, settingGet, withNewProjectRevision, withNewRecordRevision } from '../db.js';
import { TRASH_RETENTION_DAYS } from '../config.js';
import { BLOCK_BYTES, DATA_STORES, LOCK_KEY, RETENTION_KEY, THEME_KEY, UNDO_PREFIX, checkAbort, isInternalSetting } from './constants.js';
import { assertId, pathSegment } from './format.js';
import { contentForEvidence, projectsFullyRestored } from './evidence.js';
import { acquireLock, currentLock } from './lock.js';
import { clearStaging, stageGet, stageIterate, stagedBlob } from './storage.js';

export async function applyChanges(context, changes) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const names = [...new Set(changes.map(change => change.store))];
        if (names.some(name => !DATA_STORES.includes(name))) { reject(new Error('Ungültiger Zielspeicher.')); return; }
        const tx = dataTransaction(db, names, 'readwrite', context.token);
        const settings = tx.objectStore('settings');
        for (const change of changes) {
            const store = tx.objectStore(change.store);
            const previous = store.get(change.id);
            const undoKey = `${UNDO_PREFIX}${context.jobId}/${change.store}/${pathSegment(change.id)}`;
            previous.onsuccess = () => {
                const undo = settings.get(undoKey);
                undo.onsuccess = () => {
                    if (!undo.result) settings.put({ key: undoKey, value: { store: change.store, id: change.id, exists: previous.result !== undefined, data: previous.result } });
                    if (change.remove) store.delete(change.id);
                    else store.put(change.data);
                };
            };
        }
        tx.oncomplete = resolve;
        tx.onabort = tx.onerror = () => reject(tx.transferError || tx.error || new Error('Wiederherstellung abgebrochen.'));
    });
}

async function clearJournal(context) {
    const db = await openDatabase();
    await new Promise((resolve, reject) => {
        const tx = dataTransaction(db, 'settings', 'readwrite', context.token);
        const prefix = `${UNDO_PREFIX}${context.jobId}/`;
        tx.objectStore('settings').openCursor(IDBKeyRange.bound(prefix, `${prefix}\uffff`)).onsuccess = event => {
            const cursor = event.target.result;
            if (cursor) { cursor.delete(); cursor.continue(); }
        };
        tx.oncomplete = resolve;
        tx.onabort = tx.onerror = () => reject(tx.transferError || tx.error);
    });
}

export async function rollback(context) {
    await context.update({ phase: 'rollback' });
    const db = await openDatabase();
    const prefix = `${UNDO_PREFIX}${context.jobId}/`;
    while (true) {
        const changed = await new Promise((resolve, reject) => {
            const tx = dataTransaction(db, DATA_STORES, 'readwrite', context.token);
            let found = false;
            tx.objectStore('settings').openCursor(IDBKeyRange.bound(prefix, `${prefix}\uffff`)).onsuccess = event => {
                const cursor = event.target.result;
                if (!cursor) return;
                found = true;
                const undo = cursor.value.value;
                if (undo.exists) tx.objectStore(undo.store).put(undo.data);
                else tx.objectStore(undo.store).delete(undo.id);
                cursor.delete();
            };
            tx.oncomplete = () => resolve(found);
            tx.onabort = tx.onerror = () => reject(tx.transferError || tx.error);
        });
        if (!changed) break;
    }
    if (Object.hasOwn(context, 'themeBefore') && typeof localStorage !== 'undefined') {
        if (context.themeBefore === null) localStorage.removeItem(THEME_KEY);
        else localStorage.setItem(THEME_KEY, context.themeBefore);
    }
    await context.update({ phase: 'rolledback' });
}

export async function recoverInterruptedTransfer() {
    const existing = await currentLock();
    if (!existing) return;
    if (existing.expiresAt > Date.now()) throw new Error('Eine Übertragung läuft in einem anderen Fenster. Nach einem Browserabbruch eine Minute warten und neu laden.');
    const context = await acquireLock('restore', { recover: true });
    try {
        if (['applying', 'rollback'].includes(context.phase)) await rollback(context);
        await clearJournal(context);
        await clearStaging(context.jobId);
        await context.release();
    } finally { context.stopHeartbeat(); }
}

export async function validateStaged(context, { includeExisting = true } = {}) {
    const projects = new Map(), records = new Map(), local = new Map();
    const describe = (store, data) => ({
        store, id: data.id, projectId: data.projectId, name: data.name, number: data.allgemein?.nummer ?? data.nummer
    });
    for (const store of includeExisting ? ['projects', 'projectTrash', 'records', 'trash'] : []) {
        for await (const data of iterateStore(store, { token: context.token })) {
            const pool = store === 'projects' || store === 'projectTrash' ? projects : records;
            if (pool.has(data.id)) throw new Error(`ID gleichzeitig aktiv und im Papierkorb: ${data.id}.`);
            const row = describe(store, data);
            pool.set(data.id, row);
            local.set(`${pool === projects ? 'project' : 'record'}/${data.id}`, row);
        }
    }
    const incoming = new Set();
    for await (const item of stageIterate('items', context.jobId)) {
        if (!DATA_STORES.includes(item.store)) continue;
        checkAbort(context.signal);
        if (item.store === 'settings') {
            if (isInternalSetting(item.id)) throw new Error('Das Backup enthält reservierte interne Einstellungen.');
            continue;
        }
        const data = item.data;
        assertId(data?.id);
        if (data.id !== item.id) throw new Error('Eine Datensatz-ID stimmt nicht mit dem Backup überein.');
        const project = ['projects', 'projectTrash'].includes(item.store);
        const kind = project ? 'project' : 'record';
        if (incoming.has(`${kind}/${data.id}`)) throw new Error(`Doppelte ID im Backup: ${data.id}.`);
        incoming.add(`${kind}/${data.id}`);
        if (project && (!String(data.name || '').trim() || (data.startdatum && data.enddatum && data.enddatum < data.startdatum))) throw new Error(`Ungültige Projektdaten: ${data.id}.`);
        if (!project) assertId(data.projectId);
        if (['trash', 'projectTrash'].includes(item.store) && !Number.isFinite(Date.parse(data.deletedAt))) throw new Error(`Löschzeitpunkt fehlt: ${data.id}.`);
        (project ? projects : records).set(data.id, describe(item.store, data));
    }
    for (const record of records.values()) {
        const project = projects.get(record.projectId);
        if (!project || (record.store === 'records' && project.store !== 'projects')) throw new Error(`Projektzuordnung fehlt oder Projekt ist gelöscht: ${record.id}.`);
    }
    return { projects, records, local, incoming };
}

async function readStagedItem(item, context, loadMedia) {
    const data = loadMedia ? structuredClone(item.data) : item.data;
    if (!['records', 'trash'].includes(item.store)) return data;
    if (!Array.isArray(data.fotos) || (data.skizze && data.skizze.image !== null)) throw new Error(`Ungültige Medienfelder im Schacht: ${item.id}.`);
    const references = item.media || [];
    const photos = new Set();
    let sketch = false;
    for (const ref of references) {
        if (typeof ref.type !== 'string') throw new Error('Dateityp eines Originalmediums fehlt.');
        const file = await stageGet('files', [context.jobId, ref.path]);
        if (!file?.verified || file.kind !== 'media' || file.recordId !== item.id || file.store !== item.store) throw new Error(`Referenziertes Originalmedium fehlt: ${ref.path}.`);
        let target, field;
        if (ref.kind === 'photo') {
            if (!Number.isInteger(ref.index) || !data.fotos?.[ref.index] || typeof data.fotos[ref.index] !== 'object' || Object.hasOwn(data.fotos[ref.index], 'blob') || photos.has(ref.index) || (data.fotos[ref.index].id ?? null) !== ref.photoId) throw new Error('Fotozuordnung ist widersprüchlich.');
            photos.add(ref.index);
            target = data.fotos[ref.index]; field = 'blob';
        } else if (ref.kind === 'sketch' && !sketch && data.skizze) { target = data.skizze; field = 'image'; sketch = true; }
        else throw new Error('Ungültige Medienzuordnung.');
        if (loadMedia) {
            const blob = await stagedBlob(context.jobId, ref.path, ref.type);
            if (blob.size !== file.size) throw new Error(`Unvollständiges Originalmedium: ${ref.path}.`);
            target[field] = blob;
        }
    }
    if (photos.size !== (data.fotos || []).length) throw new Error(`Mindestens ein Originalfoto fehlt: ${item.id}.`);
    return data;
}

export async function checkStagedMedia(context) {
    for await (const item of stageIterate('items', context.jobId)) if (['records', 'trash'].includes(item.store)) await readStagedItem(item, context, false);
}

export async function stagedDetails(context, header) {
    const projectIds = [], recordIds = [], trashIds = [];
    for await (const item of stageIterate('items', context.jobId)) {
        if (item.store === 'projects') projectIds.push(item.id);
        if (item.store === 'records') recordIds.push(item.id);
        if (item.store === 'trash') trashIds.push(item.id);
    }
    return { ...header.counts, backupId: header.backupId, scope: header.scope, createdAt: header.createdAt || null, projectIds, recordIds, trashIds };
}

async function readLocal(db, context, { store, id }) {
    return new Promise((resolve, reject) => {
        const tx = dataTransaction(db, store, 'readonly', context.token);
        const read = tx.objectStore(store).get(id);
        tx.oncomplete = () => resolve(read.result);
        tx.onabort = () => reject(tx.transferError || tx.error || new Error('Der lokale Bestand konnte nicht gelesen werden.'));
    });
}

async function sameValue(left, right, signal) {
    if (Object.is(left, right)) return true;
    if (!left || !right || typeof left !== 'object' || typeof right !== 'object' ||
        Object.getPrototypeOf(left) !== Object.getPrototypeOf(right)) return false;
    if (left instanceof Blob) {
        if (left.size !== right.size || left.type !== right.type) return false;
        for (let offset = 0; offset < left.size; offset += BLOCK_BYTES) {
            checkAbort(signal);
            const [a, b] = await Promise.all([left.slice(offset, offset + BLOCK_BYTES).arrayBuffer(), right.slice(offset, offset + BLOCK_BYTES).arrayBuffer()]);
            const bytes = new Uint8Array(b);
            if (new Uint8Array(a).some((byte, index) => byte !== bytes[index])) return false;
        }
        return true;
    }
    if (Array.isArray(left) && left.length !== right.length) return false;
    if (![Object.prototype, Array.prototype, null].includes(Object.getPrototypeOf(left))) return false;
    const keys = Object.keys(left);
    if (keys.length !== Object.keys(right).length) return false;
    for (const key of keys) {
        if (!Object.hasOwn(right, key) || !await sameValue(left[key], right[key], signal)) return false;
    }
    return true;
}

async function restorePreview(context, { projects, records, local, incoming }) {
    const db = await openDatabase();
    const preview = { added: 0, changed: 0, locallyNewer: 0, rows: [], numberConflicts: [], affectedProjectIds: new Set() };
    const projectLabel = id => projects.get(id)?.name || id;
    for await (const item of stageIterate('items', context.jobId)) {
        checkAbort(context.signal);
        if (!DATA_STORES.includes(item.store) || item.store === 'settings') continue;
        const isProject = item.store === 'projects' || item.store === 'projectTrash';
        const projectId = isProject ? item.id : item.data.projectId;
        const current = local.get(`${isProject ? 'project' : 'record'}/${item.id}`);
        if (!current) {
            if (!isProject) preview.added++;
            preview.affectedProjectIds.add(projectId);
            continue;
        }
        const saved = await readLocal(db, context, current);
        const previous = contentForEvidence(saved, !isProject);
        if (current.store === item.store && previous.updatedAt === item.data.updatedAt &&
            await sameValue(previous, contentForEvidence(await readStagedItem(item, context, true), !isProject), context.signal)) continue;
        preview.affectedProjectIds.add(projectId);
        if (!isProject && current.projectId !== projectId) preview.affectedProjectIds.add(current.projectId);
        const localDate = Date.parse(previous.updatedAt), incomingDate = Date.parse(item.data.updatedAt);
        const time = !Number.isFinite(localDate) || !Number.isFinite(incomingDate) || localDate === incomingDate ? 'Zeitstand gleich oder unbekannt' :
            localDate > incomingDate ? 'Lokal neuer' : 'Backup neuer';
        if (!isProject) {
            preview.changed++;
            if (time === 'Lokal neuer') preview.locallyNewer++;
        }
        const row = (isProject ? projects : records).get(item.id);
        preview.rows.push({ ...row, projectName: projectLabel(row.projectId), time, previousStore: current.store });
    }
    const groups = new Map();
    for (const [prefix, entries] of [['project', projects.values()], ['record', records.values()]]) {
        for (const row of entries) {
            const number = String(row.number ?? '').trim().toLocaleLowerCase('de-CH');
            if (!number || row.store === 'trash') continue;
            const key = JSON.stringify([prefix, row.projectId, number]);
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push({ ...row, projectName: projectLabel(row.projectId), imported: incoming.has(`${prefix}/${row.id}`) });
        }
    }
    preview.numberConflicts = [...groups.values()].filter(group => group.some(row => row.imported) && group.some(row => !row.imported));
    return preview;
}

export async function restoreStaged(context, header, { onProgress = () => {}, onApplied, onPreview } = {}) {
    const catalog = await validateStaged(context);
    // Auch alle Medienzuordnungen prüfen, bevor erstmals Arbeitsdaten verändert werden.
    await checkStagedMedia(context);
    const [dates, evidence] = await Promise.all([
        settingGet('backups', {}, context.token), settingGet('backupEvidence', {}, context.token)
    ]);
    let preview;
    if (onPreview || Object.keys(dates).length || Object.keys(evidence).length) {
        onProgress({ phase: 'Lokalen Bestand vergleichen' });
        preview = await restorePreview(context, catalog);
        await onPreview?.(preview, context.signal);
    }
    checkAbort(context.signal);
    let themeBefore;
    if (header.scope === 'all' && Object.hasOwn(header, 'theme') && typeof localStorage !== 'undefined') themeBefore = localStorage.getItem(THEME_KEY);
    await context.update({ phase: 'applying', ...(themeBefore !== undefined ? { themeBefore } : {}) });
    let applied = 0;
    try {
        const retention = Object.create(null), restoredTrash = [];
        for await (const setting of iterateStore('settings', { token: context.token })) if (setting.key === RETENTION_KEY) Object.assign(retention, setting.value);
        for (const store of DATA_STORES) for await (const item of stageIterate('items', context.jobId, store)) {
            checkAbort(context.signal);
            if (store === 'settings' && ['backups', 'backupEvidence'].includes(item.id)) continue;
            const data = await readStagedItem(item, context, true);
            if (store === 'settings' && item.id === RETENTION_KEY) Object.assign(retention, data.value);
            const stored = store === 'settings' ? data : ['records', 'trash'].includes(store) ? withNewRecordRevision(data) : withNewProjectRevision(data);
            const changes = [{ store, id: item.id, data: stored }];
            const opposite = { projects: 'projectTrash', projectTrash: 'projects', records: 'trash', trash: 'records' }[store];
            if (opposite) changes.push({ store: opposite, id: item.id, remove: true });
            await applyChanges(context, changes);
            if (['trash', 'projectTrash'].includes(store)) restoredTrash.push(`${store}/${item.id}`);
            onProgress({ phase: 'Wiederherstellen', records: ++applied });
            await onApplied?.(applied);
        }
        for (const key of restoredTrash) retention[key] = Date.now() + TRASH_RETENTION_DAYS * 86400000;
        if (Object.keys(retention).length) await applyChanges(context, [{ store: 'settings', id: RETENTION_KEY, data: { key: RETENTION_KEY, value: retention } }]);
        const restoredEvidence = backupEvidenceWithChanges({ dates, evidence }, {
            projectIds: projectsFullyRestored(catalog), invalidated: preview?.affectedProjectIds,
            createdAt: header.createdAt, backupId: header.backupId, status: 'verified'
        });
        if (restoredEvidence.changed) await applyChanges(context, [
            { store: 'settings', id: 'backups', data: { key: 'backups', value: restoredEvidence.dates } },
            { store: 'settings', id: 'backupEvidence', data: { key: 'backupEvidence', value: restoredEvidence.evidence } }
        ]);
        if (themeBefore !== undefined) {
            if (header.theme === null) localStorage.removeItem(THEME_KEY);
            else localStorage.setItem(THEME_KEY, header.theme);
        }
        checkAbort(context.signal);
        await context.update({ phase: 'completed' });
        await clearJournal(context);
        return stagedDetails(context, header);
    } catch (error) {
        if (context.phase !== 'completed') {
            try { await rollback(context); }
            catch (rollbackError) { throw new Error(`Wiederherstellung unterbrochen. Die Rücksetzung muss beim Neustart fortgesetzt werden: ${rollbackError.message}`, { cause: error }); }
        }
        throw error;
    }
}
