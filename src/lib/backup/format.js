import { SCHEMA_VERSION } from '../config.js';
import { BACKUP_FORMAT, FORMAT_VERSION, MAX_ARCHIVE_FILES, MAX_JSON_BYTES } from './constants.js';

const encoder = new TextEncoder();
export const pathSegment = value => encodeURIComponent(String(value)).replace(/\./g, '%2E');

/** @param {unknown} value */
export function assertId(value) {
    if (typeof value !== 'string' || !value || value.length > 512) throw new Error('Eine gültige Datensatz-ID fehlt.');
    return value;
}

/** @param {unknown} value */
export function assertPath(value) {
    if (typeof value !== 'string' || !value || value.length > 4096 || /[\\\u0000-\u001f]/.test(value) || value.startsWith('/') || /^[a-z]:/i.test(value) || value.split('/').some(part => !part || part === '.' || part === '..')) {
        throw new Error(`Ungültiger Dateipfad im Backup: ${String(value).slice(0, 100)}.`);
    }
    return value;
}

/**
 * @param {{format: string, formatVersion: number, schemaVersion: number, backupId: string,
 *   scope: 'project' | 'all', projectId?: string, theme?: string | null, counts: Record<string, number>}} header
 */
export function assertHeader(header) {
    if (header?.format !== BACKUP_FORMAT || header.formatVersion !== FORMAT_VERSION) throw new Error('Das Backupformat oder seine Version wird nicht unterstützt.');
    assertId(header.backupId);
    if (header.schemaVersion !== SCHEMA_VERSION) throw new Error(`Datenmodellversion ${header.schemaVersion} wird nicht unterstützt.`);
    if (!['all', 'project'].includes(header.scope)) throw new Error('Der Sicherungsumfang fehlt.');
    if (Object.hasOwn(header, 'theme') && header.theme !== null && !['hell', 'dunkel', 'sonne'].includes(header.theme)) throw new Error('Ungültige Darstellungseinstellung im Backup.');
    if (header.scope === 'project') assertId(header.projectId);
    let files = 3; // backup.json, manifest.ndjson und complete.json
    for (const key of ['projects', 'projectTrash', 'records', 'trash', 'settings', 'media']) {
        if (!Number.isSafeInteger(header.counts?.[key]) || header.counts[key] < 0) throw new Error('Ungültige Mengenangaben im Backup.');
        files += header.counts[key];
    }
    if (files > MAX_ARCHIVE_FILES) throw new Error("Das Backup überschreitet die Importgrenze von 50'000 Dateien.");
    return header;
}

function extension(blob) {
    return ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif', 'image/svg+xml': 'svg', 'image/gif': 'gif', 'image/avif': 'avif', 'image/tiff': 'tif', 'image/bmp': 'bmp' })[blob.type?.split(';')[0]] || 'bin';
}

export function projectForExport(project) {
    if (!project) return project;
    const { _projectRevision, ...data } = project;
    return data;
}

// Fachfelder unverändert kopieren; nur die Blob-Felder erhalten Transportverweise.
export function packRecord(raw) {
    assertId(raw?.id);
    assertId(raw.projectId);
    const data = structuredClone(raw);
    delete data._recordRevision;
    const media = [];
    const root = `media/${pathSegment(raw.id)}`;
    data.fotos = (raw.fotos || []).map((photo, index) => {
        if (!(photo.blob instanceof Blob)) throw new Error(`Originalfoto ${index + 1} von Schacht ${raw.id} fehlt.`);
        const path = `${root}/fotos/${index + 1}_${pathSegment(photo.id || 'ohne-id')}.${extension(photo.blob)}`;
        media.push({ path, blob: photo.blob, kind: 'photo', index, photoId: photo.id ?? null, type: photo.blob.type });
        const copy = { ...photo };
        delete copy.blob;
        return copy;
    });
    if (raw.skizze?.image != null) {
        if (!(raw.skizze.image instanceof Blob)) throw new Error(`Skizzenbild von Schacht ${raw.id} ist ungültig.`);
        media.push({ path: `${root}/skizze.${extension(raw.skizze.image)}`, blob: raw.skizze.image, kind: 'sketch', type: raw.skizze.image.type });
    }
    if (data.skizze) data.skizze.image = null;
    return { envelope: { data, media: media.map(({ blob, ...reference }) => reference) }, media };
}

export function jsonBytes(value, { sortKeys = false } = {}) {
    const bytes = encoder.encode(JSON.stringify(value, (key, item) => {
        if (item instanceof Blob || item instanceof ArrayBuffer || ArrayBuffer.isView(item) || item instanceof Map || item instanceof Set || (typeof item === 'number' && !Number.isFinite(item))) throw new Error(`Nicht unterstützter Zusatzwert im Feld «${key}». Das Backup wurde nicht vervollständigt.`);
        if (sortKeys && item && typeof item === 'object' && !Array.isArray(item)) {
            return Object.fromEntries(Object.keys(item).sort().map(name => [name, item[name]]));
        }
        return item;
    }));
    if (bytes.length > MAX_JSON_BYTES) throw new Error('Ein einzelner Datensatz überschreitet die unterstützte JSON-Grösse von 64 MiB.');
    return bytes;
}

export function parseJson(bytes, label) {
    if (bytes.byteLength > MAX_JSON_BYTES) throw new Error(`JSON-Datei zu gross: ${label}.`);
    try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
    catch { throw new Error(`Ungültige JSON-Datei: ${label}.`); }
}
