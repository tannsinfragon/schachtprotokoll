import { SCHEMA_VERSION } from '../config.js';
import { assertPath } from './format.js';

export const DELIVERY_FORMAT = 'schachtprotokoll-uebergabe';
export const DELIVERY_VERSION = 2;

export function deliveryVersion(manifest) {
    if (manifest.format === undefined && manifest.formatVersion === undefined) return 1;
    if (manifest.format === DELIVERY_FORMAT && manifest.formatVersion === DELIVERY_VERSION) return DELIVERY_VERSION;
    throw new Error('Die Version des Übergabe-ZIPs wird nicht unterstützt.');
}

export function deliveryRecord(payload, file, projectId, files) {
    const record = payload?.records?.[0];
    if (payload?.format !== DELIVERY_FORMAT || payload.formatVersion !== DELIVERY_VERSION ||
        payload.schema_version !== SCHEMA_VERSION || payload.records?.length !== 1 ||
        payload.projects?.length !== 1 || payload.projects[0]?.id !== projectId ||
        record?.projectId !== projectId || record.id !== file.recordId || !Array.isArray(record.fotos) ||
        !Array.isArray(payload.media) || (record.skizze && record.skizze.image !== null)) {
        throw new Error(`Manifest und Schachtdatei stimmen nicht überein: ${file.path}.`);
    }
    const folder = file.path.slice(0, file.path.lastIndexOf('/') + 1);
    const paths = new Set(), photoIndices = new Set();
    let sketch = false;
    const media = payload.media.map(ref => {
        assertPath(ref?.path);
        const path = folder + ref.path;
        const file = files.get(path);
        if (!ref.path.startsWith('Bilder_Skizze/') || paths.has(path) || typeof ref.type !== 'string' ||
            !file || file.recordId !== record.id || !Number.isSafeInteger(file.size) || file.size < 0) {
            throw new Error(`Originalmedium fehlt oder ist falsch zugeordnet: ${path}.`);
        }
        paths.add(path);
        if (ref.kind === 'photo' && file.type === 'foto') {
            const photo = record.fotos[ref.index];
            if (!Number.isInteger(ref.index) || !photo || photoIndices.has(ref.index) ||
                Object.hasOwn(photo, 'blob') || Object.hasOwn(photo, 'data') || (photo.id ?? null) !== ref.photoId) {
                throw new Error(`Fotozuordnung ist widersprüchlich: ${path}.`);
            }
            photoIndices.add(ref.index);
        } else if (ref.kind === 'sketch' && file.type === 'skizze' && record.skizze && !sketch) {
            sketch = true;
        } else throw new Error(`Ungültige Medienzuordnung: ${path}.`);
        return { ...ref, path, size: file.size };
    });
    if (photoIndices.size !== record.fotos.length) throw new Error(`Mindestens ein Originalfoto fehlt: ${file.path}.`);
    return { record, media };
}
