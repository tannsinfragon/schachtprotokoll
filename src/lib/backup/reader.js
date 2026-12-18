import { LEGACY_SCHEMA_MAX, SCHEMA_VERSION } from '../config.js';
import { createId, dataUrlToBlob, migrateLegacyRecord, newProject, normaliseProject, normaliseRecord } from '../model.js';
import { BACKUP_FORMAT, BLOCK_BYTES, DATA_STORES, FORMAT_VERSION, MAX_ARCHIVE_FILES, MAX_BACKUP_PARTS, MAX_JSON_BYTES, checkAbort, isInternalSetting } from './constants.js';
import { assertHeader, assertId, assertPath, packRecord, parseJson } from './format.js';
import { DELIVERY_FORMAT, DELIVERY_VERSION, deliveryRecord, deliveryVersion } from './delivery.js';
import { blobDigest, hashHex } from './digest.js';
import { verifyLocalBackup } from './evidence.js';
import { acquireLock } from './lock.js';
import { checkStagedMedia, restoreStaged, stagedDetails, validateStaged } from './restore.js';
import { clearStaging, stageGet, stageIterate, stagePut, stageRequest, stagedBlob, storeBlobChunks } from './storage.js';
import { BlobReader, BlobWriter, JSONParser, Reader, ZipReader, configure, sha256 } from './generated/vendor.js';

configure({ useWebWorkers: false, maxWorkers: 1, chunkSize: BLOCK_BYTES });
export { blobDigest } from './digest.js';

class PartsReader extends Reader {
    constructor(files) {
        super();
        this.files = files;
        this.size = files.reduce((total, file) => total + file.size, 0);
    }
    async readUint8Array(index, length) {
        if (!Number.isSafeInteger(index) || index < 0 || !Number.isSafeInteger(length) || length < 0 || length > MAX_JSON_BYTES) throw new Error('Ungültiger Lesebereich im Backup.');
        length = Math.min(length, this.size - index);
        const result = new Uint8Array(Math.max(0, length));
        let start = 0, written = 0;
        for (const file of this.files) {
            const from = Math.max(index - start, 0);
            if (from < file.size && written < length) {
                const bytes = new Uint8Array(await file.slice(from, from + length - written).arrayBuffer());
                result.set(bytes, written); written += bytes.length;
            }
            start += file.size;
            if (written === length) break;
        }
        return result;
    }
}

async function zipInput(files, signal) {
    const descriptor = files.find(file => /\.parts\.json$/i.test(file.name));
    if (!descriptor) {
        if (files.length !== 1 || /\.spbackup-part$/i.test(files[0].name)) throw new Error('Bitte die Teildateien zusammen mit der zugehörigen parts.json auswählen.');
        return { reader: new BlobReader(files[0]), backupId: null };
    }
    if (descriptor.size > MAX_JSON_BYTES) throw new Error('Das Verzeichnis der Sicherungsteile ist zu gross.');
    const info = parseJson(await descriptor.arrayBuffer(), descriptor.name);
    if (info.format !== 'schachtprotokoll-backup-parts' || info.formatVersion !== 1 || !Array.isArray(info.parts) || !info.parts.length || info.parts.length > MAX_BACKUP_PARTS) throw new Error('Ungültiges Verzeichnis der Sicherungsteile.');
    assertId(info.backupId);
    const byName = new Map();
    for (const file of files) { if (byName.has(file.name)) throw new Error(`Dateiname mehrfach ausgewählt: ${file.name}.`); byName.set(file.name, file); }
    const ordered = [], names = new Set();
    for (const part of info.parts) {
        checkAbort(signal);
        assertPath(part.name);
        if (names.has(part.name) || part.name === descriptor.name) throw new Error('Ein Sicherungsteil ist mehrfach aufgeführt.');
        names.add(part.name);
        const file = byName.get(part.name);
        if (!file || file.size !== part.size || !/^[a-f0-9]{64}$/.test(part.sha256 || '')) throw new Error(`Sicherungsteil fehlt oder hat eine falsche Grösse: ${part.name}.`);
        if (await blobDigest(file, signal) !== part.sha256) throw new Error(`Prüfsumme des Sicherungsteils stimmt nicht: ${part.name}.`);
        ordered.push(file);
    }
    if (byName.size !== ordered.length + 1 || ordered.reduce((sum, file) => sum + file.size, 0) !== info.totalSize) throw new Error('Die ausgewählten Sicherungsteile passen nicht zusammen.');
    return { reader: new PartsReader(ordered), backupId: info.backupId };
}

async function entryJson(entry, signal) {
    if (!entry || entry.uncompressedSize > MAX_JSON_BYTES) throw new Error('Eine erforderliche JSON-Datei fehlt oder ist zu gross.');
    const blob = await entry.getData(new BlobWriter(), { signal });
    return parseJson(await blob.arrayBuffer(), entry.filename);
}

async function readEntryToSink(entry, write, signal) {
    let sinkError;
    try {
        await entry.getData(new WritableStream({
            async write(bytes) {
                try { await write(bytes); }
                catch (error) { sinkError = error; throw error; }
            }
        }), { signal });
    } catch (error) {
        // Beim Aufräumen eines fehlerhaften Streams kann die ZIP-Bibliothek den eigentlichen Fehler überlagern.
        if (sinkError) throw sinkError;
        checkAbort(signal);
        throw error;
    }
}

async function extract(entry, context, metadata, onProgress, { storeChunks = true } = {}) {
    let offset = 0;
    const hash = sha256.create();
    await readEntryToSink(entry, async bytes => {
            for (let index = 0; index < bytes.length; index += BLOCK_BYTES) {
                checkAbort(context.signal);
                const chunk = bytes.subarray(index, index + BLOCK_BYTES);
                if (offset + chunk.length > entry.uncompressedSize) throw new Error(`Die Datei überschreitet ihre angegebene Grösse: ${entry.filename}.`);
                hash.update(chunk);
                if (storeChunks) await stagePut('chunks', { jobId: context.jobId, path: entry.filename, offset, blob: new Blob([chunk]) });
                offset += chunk.length;
                onProgress({ phase: 'Prüfen und einlesen', file: entry.filename, bytes: offset, blockBytes: chunk.length });
            }
    }, context.signal);
    const digest = hashHex(hash);
    if (offset !== entry.uncompressedSize || (metadata?.size !== undefined && metadata.size !== offset) || (metadata?.sha256 && metadata.sha256 !== digest)) throw new Error(`Dateigrösse oder Prüfsumme stimmt nicht: ${entry.filename}.`);
    await stagePut('files', { ...metadata, jobId: context.jobId, path: entry.filename, size: offset, sha256: digest, verified: true });
}

async function putItem(context, store, data, media = [], allowSameProject = false) {
    if (!DATA_STORES.includes(store) || !data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Ungültiger Datensatz im Backup.');
    const id = assertId(store === 'settings' ? data.key : data.id);
    if (store === 'settings' && isInternalSetting(id)) throw new Error('Reservierte interne Einstellung im Backup.');
    const previous = await stageGet('items', [context.jobId, store, id]);
    if (previous) {
        if (allowSameProject && store === 'projects' && JSON.stringify(previous.data) === JSON.stringify(data)) return;
        throw new Error(`Doppelte Datensatz-ID im Backup: ${id}.`);
    }
    await stagePut('items', { jobId: context.jobId, store, id, data, media });
}

async function stageHeader(context, header) {
    const actual = { projects: 0, projectTrash: 0, records: 0, trash: 0, settings: 0, media: 0 };
    const used = new Set();
    for await (const item of stageIterate('items', context.jobId)) {
        if (!DATA_STORES.includes(item.store)) continue;
        actual[item.store]++;
        if (header.scope === 'project' && (item.store === 'settings' || (['projects', 'projectTrash'].includes(item.store) ? item.id : item.data.projectId) !== header.projectId)) throw new Error('Das Projekt-Backup enthält fremde Daten.');
        for (const ref of item.media || []) {
            assertPath(ref.path);
            if (used.has(ref.path)) throw new Error(`Originalmedium mehrfach zugeordnet: ${ref.path}.`);
            used.add(ref.path);
            const file = await stageGet('files', [context.jobId, ref.path]);
            if (!file?.verified || file.kind !== 'media' || file.recordId !== item.id || file.store !== item.store) throw new Error(`Originalmedium fehlt oder ist falsch zugeordnet: ${ref.path}.`);
        }
    }
    for await (const file of stageIterate('files', context.jobId)) if (file.kind === 'media') {
        actual.media++;
        if (!used.has(file.path)) throw new Error(`Originalmedium ohne Schachtzuordnung: ${file.path}.`);
    }
    if (header.counts) for (const key of Object.keys(actual)) if (actual[key] !== header.counts[key]) throw new Error(`Unvollständiges Backup: Anzahl ${key} stimmt nicht.`);
    header.counts = actual;
    return header;
}

async function readNewArchive(entries, context, partsBackupId, onProgress, verifyOnly) {
    const header = assertHeader(await entryJson(entries.get('backup.json'), context.signal));
    if (partsBackupId && partsBackupId !== header.backupId) throw new Error('Die Teildateien gehören zu einem anderen Backup.');
    const complete = await entryJson(entries.get('complete.json'), context.signal);
    if (complete.backupId !== header.backupId || !/^[a-f0-9]{64}$/.test(complete.manifestSha256 || '') || JSON.stringify(complete.counts) !== JSON.stringify(header.counts)) throw new Error('Der Abschlussnachweis des Backups fehlt oder ist widersprüchlich.');
    const manifest = entries.get('manifest.ndjson');
    if (!manifest) throw new Error('Das Dateiverzeichnis fehlt.');
    const hash = sha256.create(), decoder = new TextDecoder('utf-8', { fatal: true });
    let text = '', count = 0;
    async function line(value) {
        if (!value) return;
        const file = parseJson(new TextEncoder().encode(value), 'manifest.ndjson');
        assertPath(file.path);
        if (['manifest.ndjson', 'complete.json'].includes(file.path) || !entries.has(file.path) || !Number.isSafeInteger(file.size) || file.size < 0 || !/^[a-f0-9]{64}$/.test(file.sha256 || '') || !['header', 'project', 'record', 'setting', 'media'].includes(file.kind)) throw new Error(`Ungültiger Verzeichniseintrag: ${file.path}.`);
        if (await stageGet('files', [context.jobId, file.path])) throw new Error(`Doppelter Dateipfad im Backup: ${file.path}.`);
        await stagePut('files', { ...file, jobId: context.jobId }); count++;
    }
    await readEntryToSink(manifest, async bytes => {
            checkAbort(context.signal);
            hash.update(bytes); text += decoder.decode(bytes, { stream: true });
            let end;
            while ((end = text.indexOf('\n')) >= 0) { await line(text.slice(0, end).replace(/\r$/, '')); text = text.slice(end + 1); }
            if (text.length > 65536) throw new Error('Ein Eintrag im Dateiverzeichnis ist zu lang.');
    }, context.signal);
    text += decoder.decode(); await line(text);
    if (hashHex(hash) !== complete.manifestSha256 || count + 2 !== entries.size) throw new Error('Das Dateiverzeichnis ist beschädigt oder unvollständig.');
    const headerFile = await stageGet('files', [context.jobId, 'backup.json']);
    if (headerFile?.kind !== 'header') throw new Error('Der Backup-Kopf fehlt im Dateiverzeichnis.');
    for (const [path, entry] of entries) {
        if (['manifest.ndjson', 'complete.json'].includes(path)) continue;
        const file = await stageGet('files', [context.jobId, path]);
        if (!file) throw new Error(`Datei ist nicht im Verzeichnis aufgeführt: ${path}.`);
        await extract(entry, context, file, onProgress, { storeChunks: !(verifyOnly && file.kind === 'media') });
        if (['record', 'project', 'setting'].includes(file.kind)) {
            if (!DATA_STORES.includes(file.store) || (file.kind === 'record' && !['records', 'trash'].includes(file.store)) || (file.kind === 'project' && !['projects', 'projectTrash'].includes(file.store)) || (file.kind === 'setting' && file.store !== 'settings')) throw new Error('Ungültige Datensatzart im Dateiverzeichnis.');
            if (file.size > MAX_JSON_BYTES) throw new Error(`Schacht- oder Projektdatei zu gross: ${path}.`);
            const blob = await stagedBlob(context.jobId, path);
            const envelope = parseJson(await blob.arrayBuffer(), path);
            if (file.id !== (file.store === 'settings' ? envelope.data?.key : envelope.data?.id)) throw new Error(`Dateiverweis und Datensatz-ID stimmen nicht überein: ${path}.`);
            if (file.kind === 'record' && !Array.isArray(envelope.media)) throw new Error('Medienverzeichnis des Schachts fehlt.');
            await putItem(context, file.store, envelope.data, envelope.media || []);
        }
    }
    return stageHeader(context, header);
}

async function stageLegacyRecord(context, raw, projectId, modern) {
    let record;
    if (modern) {
        record = { ...raw, projectId, fotos: [], skizze: { ...(raw.skizze || {}) } };
        record.id = assertId(raw.id || createId());
        for (const [index, photo] of (raw.fotos || []).entries()) {
            const { data, blob, ...metadata } = photo;
            const original = dataUrlToBlob(blob instanceof Blob ? blob : data, { required: true });
            record.fotos.push({ ...metadata, id: photo.id || createId(), name: photo.name || `foto_${index + 1}`, type: photo.type || original.type, order: photo.order ?? index, blob: original });
        }
        record.skizze.image = raw.skizze?.image ? dataUrlToBlob(raw.skizze.image, { required: true }) : null;
        record = normaliseRecord(record);
    } else {
        record = migrateLegacyRecord({ ...raw, fotos: [], skizze: null }, { projectId });
        for (const [index, photo] of (raw.fotos || []).entries()) {
            const blob = dataUrlToBlob(photo, { required: true });
            record.fotos.push({ id: createId(), name: `foto_${index + 1}`, type: blob.type, order: index, blob });
        }
        record.skizze.image = raw.skizze ? dataUrlToBlob(raw.skizze, { required: true }) : null;
    }
    const { envelope, media } = packRecord(record);
    for (const entry of media) {
        await storeBlobChunks(context.jobId, entry.path, entry.blob, context.signal);
        await stagePut('files', { jobId: context.jobId, path: entry.path, size: entry.blob.size, kind: 'media', store: 'records', recordId: record.id, verified: true });
    }
    await putItem(context, 'records', envelope.data, envelope.media);
    return record.id;
}

async function readLegacyJson(file, context, filename, onProgress) {
    const rawStore = `raw-${context.sequence = (context.sequence || 0) + 1}`;
    const top = {}, projects = [], pending = [];
    let index = 0, hasRecords = false, hasProjects = false;
    const parser = new JSONParser({ paths: ['$.*', '$.projects.*', '$.records.*'], keepStack: false, stringBufferSize: 65536 });
    parser.onValue = ({ value, key, parent, stack }) => {
        if (Array.isArray(parent)) {
            if (stack.at(-1)?.key === 'projects') projects.push(value);
            else { hasRecords = true; pending.push(value); }
            // Auch ein ausgewähltes übergeordnetes Array darf keine alten Datensätze behalten.
            delete parent[key];
        } else if (stack.length === 1) {
            if (key === 'records') hasRecords = true;
            else if (key === 'projects') hasProjects = true;
            else top[key] = value;
            delete parent[key];
        }
    };
    for (let offset = 0; offset < file.size; offset += BLOCK_BYTES) {
        checkAbort(context.signal);
        parser.write(new Uint8Array(await file.slice(offset, offset + BLOCK_BYTES).arrayBuffer()));
        while (pending.length) {
            const data = pending.shift();
            if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Die Datei enthält Verweise statt vollständiger Schachtdatensätze. Bitte das gesamte ZIP auswählen.');
            await stagePut('items', { jobId: context.jobId, store: rawStore, id: String(index++).padStart(12, '0'), data });
        }
        onProgress({ phase: 'JSON einlesen', bytes: Math.min(file.size, offset + BLOCK_BYTES) });
    }
    if (!parser.isEnded) parser.end();
    if ([BACKUP_FORMAT, DELIVERY_FORMAT].includes(top.format) || (Array.isArray(top.files) && top.createdAt)) throw new Error('Diese JSON-Datei benötigt das vollständige Archiv. Bitte das gesamte ZIP auswählen.');
    const modern = top.app === 'schachtprotokoll-next';
    const projectAware = modern && hasProjects && Number(top.schema_version) === SCHEMA_VERSION;
    if (projectAware && !projects.length) throw new Error('Die Datei enthält keine Projekte.');
    if (top.exported_at) context.legacyCreatedAt = top.exported_at;
    if (modern && Number(top.schema_version) > SCHEMA_VERSION) throw new Error(`Datenmodellversion ${top.schema_version} wird nicht unterstützt.`);
    const legacyShape = hasRecords || ['nummer', 'gemeinde', 'strasse', 'aufnahmedatum'].some(key => Object.hasOwn(top, key));
    if (!modern && !legacyShape) throw new Error('Die Datei ist kein Schachtprotokoll-Backup.');
    if (!modern) {
        const version = Number(top.schema_version || top.schemaVersion || 1);
        if (!Number.isFinite(version) || version < 1 || version > LEGACY_SCHEMA_MAX) throw new Error(`Schema-Version ${version} wird nicht unterstützt.`);
    }
    const created = projectAware ? projects.map(raw => ({ ...raw, ...normaliseProject(raw) })) : [newProject({ name: filename.replace(/\.json$/i, '') || 'Import' })];
    if (new Set(created.map(project => project.id)).size !== created.length) throw new Error('Doppelte Projekt-ID im Backup.');
    for (const project of created) await putItem(context, 'projects', project, [], true);
    if (!hasRecords) { await stagePut('items', { jobId: context.jobId, store: rawStore, id: String(index++).padStart(12, '0'), data: top }); }
    const ids = [];
    for await (const item of stageIterate('items', context.jobId, rawStore)) {
        checkAbort(context.signal);
        const projectId = projectAware ? assertId(item.data.projectId) : created[0].id;
        ids.push(await stageLegacyRecord(context, item.data, projectId, modern));
        await stageRequest('items', store => store.delete([context.jobId, rawStore, item.id]));
    }
    if (!ids.length && !projectAware) throw new Error('Die Datei enthält keine Schachtdatensätze.');
    return { ids, projects: created.map(project => project.id) };
}

async function readDeliveryArchive(entries, context, onProgress, verifyOnly) {
    const manifests = [...entries.values()].filter(entry => /(^|\/)manifest\.json$/i.test(entry.filename));
    if (manifests.length !== 1) throw new Error('Ein eindeutiges Projektmanifest fehlt im ZIP.');
    const manifest = await entryJson(manifests[0], context.signal);
    if (!Array.isArray(manifest.records) || !Array.isArray(manifest.files) || !manifest.project?.id) throw new Error('Das Projektmanifest ist ungültig.');
    const version = deliveryVersion(manifest);
    const recordIds = new Set(manifest.records);
    if (recordIds.size !== manifest.records.length) throw new Error('Das Projektmanifest enthält doppelte Schacht-IDs.');
    await putItem(context, 'projects', { ...manifest.project, ...normaliseProject(manifest.project) }, [], true);
    const jsonFiles = manifest.files.filter(file => file.type === 'json');
    if (jsonFiles.length !== manifest.records.length || new Set(jsonFiles.map(file => file.recordId)).size !== jsonFiles.length) throw new Error('Das Projektmanifest enthält widersprüchliche Schachtzuordnungen.');
    const files = new Map();
    for (const file of manifest.files) {
        assertPath(file.path);
        if (!entries.has(file.path) || files.has(file.path)) throw new Error(`Datei fehlt oder ist mehrfach aufgeführt: ${file.path}.`);
        files.set(file.path, file);
    }
    const used = new Set();
    for (const file of jsonFiles) {
        checkAbort(context.signal);
        if (!recordIds.has(file.recordId)) throw new Error('Eine Schachtdatei gehört nicht zum Projektmanifest.');
        const entry = entries.get(file.path);
        if (version === DELIVERY_VERSION) {
            const payload = await entryJson(entry, context.signal);
            const { record, media } = deliveryRecord(payload, file, manifest.project.id, files);
            for (const ref of media) {
                if (used.has(ref.path)) throw new Error(`Originalmedium mehrfach zugeordnet: ${ref.path}.`);
                used.add(ref.path);
                await extract(entries.get(ref.path), context, { kind: 'media', recordId: record.id, store: 'records', size: ref.size }, onProgress, { storeChunks: !verifyOnly });
            }
            await putItem(context, 'records', normaliseRecord(record), media);
            continue;
        }
        await extract(entry, context, { kind: 'legacy-source' }, onProgress);
        const blob = await stagedBlob(context.jobId, file.path);
        const result = await readLegacyJson(blob, context, 'schacht.json', onProgress);
        if (result.ids.length !== 1 || result.ids[0] !== file.recordId || result.projects.length !== 1 || result.projects[0] !== manifest.project.id) throw new Error(`Manifest und Schachtdatei stimmen nicht überein: ${file.path}.`);
    }
    if (version === DELIVERY_VERSION && manifest.files.some(file => ['foto', 'skizze'].includes(file.type) && !used.has(file.path))) {
        throw new Error('Im Übergabe-ZIP ist ein Originalmedium ohne Schachtzuordnung enthalten.');
    }
    context.legacyCreatedAt = manifest.createdAt || context.legacyCreatedAt;
}

export async function importBackup(input, { signal, onProgress = () => {}, onApplied, onPreview, verifyOnly = false, matchLocal = false } = {}) {
    const files = Array.from(input || []);
    if (!files.length) return null;
    const context = await acquireLock('restore');
    const abort = () => context.abort(signal.reason || new DOMException('Vorgang abgebrochen.', 'AbortError'));
    signal?.addEventListener('abort', abort, { once: true });
    let zip;
    try {
        checkAbort(signal);
        let header;
        const first = files[0];
        if (files.length === 1 && /\.json$/i.test(first.name) && !/\.parts\.json$/i.test(first.name)) {
            await readLegacyJson(first, context, first.name, onProgress);
        } else {
            const source = await zipInput(files, context.signal);
            zip = new ZipReader(source.reader, { checkCrc32: true, useWebWorkers: false, strictness: 'strict' });
            const entries = new Map();
            let totalSize = 0;
            for await (const entry of zip.getEntriesGenerator()) {
                checkAbort(context.signal);
                if (entry.directory) continue;
                assertPath(entry.filename);
                if (entry.encrypted || entries.has(entry.filename) || entries.size >= MAX_ARCHIVE_FILES || !Number.isSafeInteger(entry.uncompressedSize) || entry.uncompressedSize < 0) throw new Error('Das ZIP enthält verschlüsselte, doppelte oder zu viele Dateien.');
                entries.set(entry.filename, entry); totalSize += entry.uncompressedSize;
            }
            const estimate = await globalThis.navigator?.storage?.estimate?.();
            const modern = entries.has('backup.json');
            if (!(verifyOnly && modern) && estimate?.quota && estimate.quota - (estimate.usage || 0) < totalSize * 2) throw new Error('Für Prüfung und Wiederherstellung ist zu wenig freier Browserspeicher verfügbar.');
            if (modern) header = await readNewArchive(entries, context, source.backupId, onProgress, verifyOnly);
            else await readDeliveryArchive(entries, context, onProgress, verifyOnly);
        }
        if (!header) header = await stageHeader(context, { format: BACKUP_FORMAT, formatVersion: FORMAT_VERSION, schemaVersion: SCHEMA_VERSION, backupId: context.jobId, scope: 'all', createdAt: context.legacyCreatedAt || null, legacy: true });
        if (verifyOnly) {
            const catalog = await validateStaged(context, { includeExisting: false });
            await checkStagedMedia(context);
            const details = await stagedDetails(context, header);
            if (!matchLocal) return { ...details, verified: true };
            onProgress({ phase: 'Lokalen Sicherungsstand prüfen' });
            return { ...details, verified: true, localEvidence: await verifyLocalBackup(context, catalog, details) };
        }
        const result = await restoreStaged(context, header, { onProgress, onApplied, onPreview });
        return result;
    } finally {
        signal?.removeEventListener('abort', abort);
        try { await zip?.close(); }
        finally {
            if (['applying', 'rollback'].includes(context.phase)) context.stopHeartbeat();
            else {
                try { await clearStaging(context.jobId); }
                finally { await context.release(); }
            }
        }
    }
}
