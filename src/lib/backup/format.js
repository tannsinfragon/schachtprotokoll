import { SCHEMA_VERSION } from '../config.js';
import { BACKUP_FORMAT, FORMAT_VERSION, MAX_JSON_BYTES } from './constants.js';

const encoder = new TextEncoder();
export const encodeJson = value => encoder.encode(JSON.stringify(value));
export const pathSegment = value => encodeURIComponent(String(value)).replace(/\./g, '%2E');

export function assertId(value) {
    if (typeof value !== 'string' || !value || value.length > 512) throw new Error('Eine gültige Datensatz-ID fehlt.');
    return value;
}

export function assertPath(value) {
    if (typeof value !== 'string' || !value || value.length > 4096 || /[\\\u0000-\u001f]/.test(value) || value.startsWith('/') || /^[a-z]:/i.test(value) || value.split('/').some(part => !part || part === '.' || part === '..')) {
        throw new Error(`Ungültiger Dateipfad im Backup: ${String(value).slice(0, 100)}.`);
    }
    return value;
}

export function assertHeader(header) {
    if (header?.format !== BACKUP_FORMAT || header.formatVersion !== FORMAT_VERSION) throw new Error('Das Backupformat oder seine Version wird nicht unterstützt.');
    assertId(header.backupId);
    if (header.schemaVersion !== SCHEMA_VERSION) throw new Error(`Datenmodellversion ${header.schemaVersion} wird nicht unterstützt.`);
    if (!['all', 'project'].includes(header.scope)) throw new Error('Der Sicherungsumfang fehlt.');
    if (Object.hasOwn(header, 'theme') && header.theme !== null && !['hell', 'dunkel', 'sonne'].includes(header.theme)) throw new Error('Ungültige Darstellungseinstellung im Backup.');
    if (header.scope === 'project') assertId(header.projectId);
    for (const key of ['projects', 'projectTrash', 'records', 'trash', 'settings', 'media']) {
        if (!Number.isSafeInteger(header.counts?.[key]) || header.counts[key] < 0) throw new Error('Ungültige Mengenangaben im Backup.');
    }
    return header;
}

function extension(blob) {
    return ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif', 'image/svg+xml': 'svg', 'image/gif': 'gif', 'image/avif': 'avif', 'image/tiff': 'tif', 'image/bmp': 'bmp' })[blob.type?.split(';')[0]] || 'bin';
}

// Fachfelder unverändert kopieren; nur die Blob-Felder erhalten Transportverweise.
export function packRecord(raw) {
    assertId(raw?.id);
    assertId(raw.projectId);
    const data = structuredClone(raw);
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

export function jsonBytes(value) {
    const bytes = encoder.encode(JSON.stringify(value, (key, item) => {
        if (item instanceof Blob || item instanceof ArrayBuffer || ArrayBuffer.isView(item) || item instanceof Map || item instanceof Set || (typeof item === 'number' && !Number.isFinite(item))) throw new Error(`Nicht unterstützter Zusatzwert im Feld «${key}». Das Backup wurde nicht vervollständigt.`);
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
