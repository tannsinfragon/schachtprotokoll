import { APP_VERSION, SCHEMA_VERSION } from '../config.js';
import { iterateStore } from '../db.js';
import { BACKUP_FORMAT, BLOCK_BYTES, DATA_STORES, FORMAT_VERSION, THEME_KEY, checkAbort, isInternalSetting } from './constants.js';
import { assertHeader, assertId, assertPath, jsonBytes, packRecord, pathSegment, projectForExport } from './format.js';
import { hashHex } from './digest.js';
import { acquireLock } from './lock.js';
import { clearStaging, stageIterate, stagePut } from './storage.js';
import { ZipWriter, configure, sha256 } from './generated/vendor.js';

configure({ useWebWorkers: false, maxWorkers: 1, chunkSize: BLOCK_BYTES });
export { hashHex } from './digest.js';

async function headerFor(context, scope, projectId, backupId) {
    const counts = { projects: 0, projectTrash: 0, records: 0, trash: 0, settings: 0, media: 0 };
    const ids = { project: new Set(), record: new Set() };
    const duplicates = [], projectIds = new Set();
    let mediaBytes = 0;
    for (const store of DATA_STORES) {
        if (scope === 'project' && store === 'settings') continue;
        for await (const raw of iterateStore(store, { projectId: scope === 'project' ? projectId : null, token: context.token })) {
            checkAbort(context.signal);
            if (store === 'settings' && isInternalSetting(raw.key)) continue;
            counts[store]++;
            if (store !== 'settings') {
                const group = ['projects', 'projectTrash'].includes(store) ? 'project' : 'record';
                const id = assertId(raw.id);
                if (store === 'projects') projectIds.add(id);
                if (ids[group].has(id)) duplicates.push(id);
                ids[group].add(id);
            }
            if (['records', 'trash'].includes(store)) {
                // DATA_STORES liefert beide Projektbestände vor den Schächten.
                const projects = store === 'records' ? projectIds : ids.project;
                if (!projects.has(raw.projectId)) {
                    throw new Error(`Projektzuordnung fehlt oder Projekt ist gelöscht: ${raw.id}. Das Backup wurde abgebrochen.`);
                }
                for (const photo of raw.fotos || []) { counts.media++; mediaBytes += photo.blob?.size || 0; }
                if (raw.skizze?.image != null) { counts.media++; mediaBytes += raw.skizze.image.size || 0; }
            }
        }
    }
    if (duplicates.length) {
        const listed = duplicates.slice(0, 8).join(', ');
        const more = duplicates.length > 8 ? ` und ${duplicates.length - 8} weitere` : '';
        throw new Error(`IDs gleichzeitig aktiv und im Papierkorb: ${listed}${more}.`);
    }
    if (scope === 'project' && counts.projects + counts.projectTrash !== 1) throw new Error('Das zu sichernde Projekt wurde nicht gefunden.');
    let theme;
    if (scope === 'all' && typeof localStorage !== 'undefined') theme = localStorage.getItem(THEME_KEY);
    const header = { format: BACKUP_FORMAT, formatVersion: FORMAT_VERSION, schemaVersion: SCHEMA_VERSION, appVersion: APP_VERSION,
        backupId, createdAt: new Date().toISOString(), scope, ...(scope === 'project' ? { projectId } : {}), counts,
        mediaBytes, ...(theme !== undefined ? { theme } : {}) };
    return { header, projectIds: [...projectIds] };
}

export async function exportBackup({ writable, scope = 'all', projectId = null, backupId, signal, onProgress = () => {}, onStored }) {
    if (!['all', 'project'].includes(scope)) throw new Error('Ungültiger Sicherungsumfang.');
    if (scope === 'project') assertId(projectId);
    const context = await acquireLock('export');
    const abort = () => context.abort(signal.reason || new DOMException('Vorgang abgebrochen.', 'AbortError'));
    signal?.addEventListener('abort', abort, { once: true });
    try {
        checkAbort(signal);
        const { header, projectIds } = await headerFor(context, scope, projectId, assertId(backupId || context.jobId));
        assertHeader(header);
        const writer = new ZipWriter(writable, { level: 0, useWebWorkers: false, bufferedWrite: false, preventClose: true });
        let bytes = 0, records = 0;
        async function add(path, blob, metadata) {
            assertPath(path);
            const hash = sha256.create();
            let offset = 0;
            const stream = new ReadableStream({
                async pull(controller) {
                    try {
                        checkAbort(context.signal);
                        if (offset >= blob.size) { controller.close(); return; }
                        const chunk = new Uint8Array(await blob.slice(offset, offset + BLOCK_BYTES).arrayBuffer());
                        hash.update(chunk);
                        offset += chunk.length;
                        bytes += chunk.length;
                        onProgress({ phase: 'Sichern', bytes, records, mediaBytes: header.mediaBytes, blockBytes: chunk.length });
                        controller.enqueue(chunk);
                    } catch (error) { controller.error(error); }
                }
            }, { highWaterMark: 0 });
            await writer.add(path, stream, { level: 0, signal: context.signal, uncompressedSize: blob.size });
            await stagePut('files', { jobId: context.jobId, path, size: offset, sha256: hashHex(hash), ...metadata });
        }
        await add('backup.json', new Blob([jsonBytes(header)]), { kind: 'header' });
        for (const store of DATA_STORES) {
            if (scope === 'project' && store === 'settings') continue;
            // Einstellungen bleiben einzelne Einträge; kein Sammelobjekt im Arbeitsspeicher.
            for await (const raw of iterateStore(store, { projectId: scope === 'project' ? projectId : null, token: context.token })) {
                checkAbort(context.signal);
                if (store === 'settings' && isInternalSetting(raw.key)) continue;
                const id = assertId(store === 'settings' ? raw.key : raw.id);
                const prefix = { projects: 'projects', projectTrash: 'trash/projects', records: 'records', trash: 'trash/records', settings: 'settings' }[store];
                const path = `${prefix}/${pathSegment(id)}.json`;
                if (['records', 'trash'].includes(store)) {
                    const { envelope, media } = packRecord(raw);
                    await add(path, new Blob([jsonBytes(envelope)]), { kind: 'record', store, id });
                    for (const entry of media) await add(entry.path, entry.blob, { kind: 'media', store, recordId: id });
                    records++;
                } else {
                    const data = store === 'settings' ? raw : projectForExport(raw);
                    await add(path, new Blob([jsonBytes({ data })]), { kind: store === 'settings' ? 'setting' : 'project', store, id });
                }
            }
        }
        const manifestHash = sha256.create();
        const iterator = stageIterate('files', context.jobId);
        const manifest = new ReadableStream({
            async pull(controller) {
                try {
                    checkAbort(context.signal);
                    const { done, value } = await iterator.next();
                    if (done) { controller.close(); return; }
                    const { jobId, ...entry } = value;
                    const chunk = new TextEncoder().encode(JSON.stringify(entry) + '\n');
                    manifestHash.update(chunk);
                    controller.enqueue(chunk);
                } catch (error) { controller.error(error); }
            }, cancel() { return iterator.return(); }
        }, { highWaterMark: 0 });
        await writer.add('manifest.ndjson', manifest, { level: 0, signal: context.signal });
        const complete = { backupId: header.backupId, counts: header.counts, manifestSha256: hashHex(manifestHash) };
        await writer.add('complete.json', new Blob([jsonBytes(complete)]).stream(), { level: 0, signal: context.signal });
        await writer.close();
        checkAbort(context.signal);
        await writable.close();
        await context.update({ phase: 'completed' });
        await onStored?.(projectIds, header, context.token);
        return header;
    } catch (error) {
        context.abort(error);
        await writable.abort(error).catch(() => {});
        throw error;
    } finally {
        signal?.removeEventListener('abort', abort);
        try { await clearStaging(context.jobId); }
        finally { await context.release(); }
    }
}
