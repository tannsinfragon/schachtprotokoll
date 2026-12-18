import { iterateStore, projectGet, projectTrashGet, saveBackupEvidence } from '../db.js';
import { checkAbort } from './constants.js';
import { blobDigest, hashHex } from './digest.js';
import { jsonBytes, packRecord } from './format.js';
import { sha256 } from './generated/vendor.js';
import { stageGet, stagedBlob } from './storage.js';

export function contentForEvidence(row, isRecord) {
    const { _recordRevision, _projectRevision, ...content } = row;
    if (isRecord) delete content.currentStep;
    return content;
}

function equalMetadata(local, incoming, isRecord) {
    function fingerprint(data) {
        return hashHex(sha256.create().update(jsonBytes(contentForEvidence(data, isRecord), { sortKeys: true })));
    }
    try { return fingerprint(local) === fingerprint(incoming); }
    catch { return false; }
}

async function recordMatches(local, archived, context) {
    let packed;
    try { packed = packRecord(local); }
    catch { return false; }
    if (!equalMetadata(packed.envelope.data, archived.data, true) || packed.media.length !== archived.media.length) return false;
    const byPosition = new Map(archived.media.map(ref => [ref.kind === 'photo' ? ref.index : 'sketch', ref]));
    for (const medium of packed.media) {
        checkAbort(context.signal);
        const ref = byPosition.get(medium.kind === 'photo' ? medium.index : 'sketch');
        if (!ref || ref.type !== medium.type || ref.photoId !== medium.photoId) return false;
        const file = await stageGet('files', [context.jobId, ref.path]);
        if (file?.size !== medium.blob.size) return false;
        const archivedHash = file.sha256 || await blobDigest(await stagedBlob(context.jobId, ref.path), context.signal);
        if (archivedHash !== await blobDigest(medium.blob, context.signal)) return false;
    }
    return true;
}

async function projectMatches(local, recordCount, catalog, context) {
    if (await projectTrashGet(local.id, context.token)) return false;
    const archived = await stageGet('items', [context.jobId, 'projects', local.id]);
    if (!equalMetadata(local, archived.data, false)) return false;
    let matched = 0;
    for (const store of ['records', 'trash']) {
        for await (const record of iterateStore(store, { projectId: local.id, token: context.token })) {
            checkAbort(context.signal);
            const listed = catalog.records.get(record.id);
            if (listed?.store !== store || listed.projectId !== local.id) return false;
            const saved = await stageGet('items', [context.jobId, store, record.id]);
            if (!await recordMatches(record, saved, context)) return false;
            matched++;
        }
    }
    return matched === recordCount;
}

export async function verifyLocalBackup(context, catalog, { createdAt, backupId }) {
    const recordCounts = new Map();
    for (const record of catalog.records.values()) {
        recordCounts.set(record.projectId, (recordCounts.get(record.projectId) || 0) + 1);
    }
    const matching = [], different = [];
    for (const project of catalog.projects.values()) {
        checkAbort(context.signal);
        if (project.store !== 'projects') continue;
        const local = await projectGet(project.id, context.token);
        if (!local) {
            if (await projectTrashGet(project.id, context.token)) different.push(project.id);
            continue;
        }
        if (await projectMatches(local, recordCounts.get(project.id) || 0, catalog, context)) matching.push(project.id);
        else different.push(project.id);
    }
    checkAbort(context.signal);
    const dates = matching.length && Number.isFinite(Date.parse(createdAt))
        ? await saveBackupEvidence(matching, createdAt, backupId, 'verified', { token: context.token })
        : null;
    return { matching, different, dates };
}

// Nach erfolgreicher Übernahme stammen alle aufgenommenen Zeilen aus dem geprüften Archiv.
// Zusätzliche lokale Zeilen können bei einem Import im Projekt verbleiben.
export function projectsFullyRestored({ projects, records, incoming }) {
    const complete = new Set();
    for (const project of projects.values()) {
        if (project.store === 'projects' && incoming.has(`project/${project.id}`)) complete.add(project.id);
    }
    for (const record of records.values()) {
        if (!incoming.has(`record/${record.id}`)) complete.delete(record.projectId);
    }
    return complete;
}
