import { MAX_BACKUP_PARTS, PART_BYTES, checkAbort } from './constants.js';
import { BlobWriter, sha256 } from './generated/vendor.js';
import { hashHex } from './digest.js';

export async function createZipOutput({ filename, backupId, signal, onPart, singleFile = false, partBytes = PART_BYTES }) {
    if (typeof globalThis.showSaveFilePicker === 'function') {
        const handle = await window.showSaveFilePicker({ suggestedName: filename, types: [{ description: 'ZIP-Archiv', accept: { 'application/zip': ['.zip'] } }] });
        const writable = await handle.createWritable();
        return { writable, direct: true, async finish() { return { saved: true, multipart: false }; }, async abort() { try { await writable.abort(); } catch { /* Bereits geschlossen. */ } } };
    }
    if (globalThis.navigator?.storage?.getDirectory) {
        try {
            const temporary = await temporaryZipOutput(filename, backupId, onPart);
            if (temporary) return temporary;
        } catch (error) {
            // Manche Browser stellen die API bereit, sperren sie aber im aktuellen Profil.
            if (!['SecurityError', 'NotSupportedError', 'InvalidStateError', 'NotAllowedError'].includes(error.name)) throw error;
        }
    }
    if (singleFile) {
        const writer = new BlobWriter('application/zip');
        return {
            writable: writer.writable,
            async finish() { await onPart(await writer.getData(), filename); return { saved: false, multipart: false }; },
            async abort() { await writer.writable.abort(); }
        };
    }
    return createPartsOutput({ filename, backupId, signal, onPart, partBytes });
}

async function temporaryZipOutput(filename, backupId, onPart) {
    const directory = await navigator.storage.getDirectory();
    // Downloads haben kein Abschlussereignis. Dateiverweise erst bei einem späteren Vorgang bereinigen.
    for await (const [entryName, entry] of directory.entries()) if (entry.kind === 'file' && /^schacht-backup-[a-f0-9-]+\.tmp$/.test(entryName)) {
        const file = await entry.getFile();
        if (file.lastModified < Date.now() - 86400000) await directory.removeEntry(entryName);
    }
    const name = `schacht-backup-${backupId}.tmp`;
    const handle = await directory.getFileHandle(name, { create: true });
    if (typeof handle.createWritable !== 'function') {
        await directory.removeEntry(name);
        return null;
    }
    let writable;
    try { writable = await handle.createWritable(); }
    catch (error) { await directory.removeEntry(name).catch(() => {}); throw error; }
    return {
        writable,
        async finish() {
            const file = await handle.getFile();
            await onPart(file, filename);
            return { saved: false, multipart: false };
        },
        async abort() { try { await writable.abort(); } catch { /* Bereits geschlossen. */ } await directory.removeEntry(name).catch(() => {}); }
    };
}

export function createPartsOutput({ filename, backupId, signal, onPart, partBytes = PART_BYTES }) {
    if (!Number.isSafeInteger(partBytes) || partBytes < 1024) throw new Error('Ungültige Grösse der Sicherungsteile.');
    const parts = [];
    let blocks = [], size = 0, hash = sha256.create(), totalSize = 0;
    async function flush() {
        if (!size) return;
        checkAbort(signal);
        const name = `${filename.replace(/\.zip$/i, '')}_${String(parts.length + 1).padStart(4, '0')}.spbackup-part`;
        const file = new Blob(blocks, { type: 'application/octet-stream' });
        const entry = { name, size, sha256: hashHex(hash) };
        blocks = []; size = 0; hash = sha256.create();
        await onPart(file, name);
        parts.push(entry);
    }
    const writable = new WritableStream({
        async write(bytes) {
            if (Math.ceil((totalSize + bytes.length) / partBytes) > MAX_BACKUP_PARTS) throw new Error("Die Sicherung überschreitet die Grenze von 10'000 Teilen.");
            let offset = 0;
            while (offset < bytes.length) {
                checkAbort(signal);
                const end = Math.min(bytes.length, offset + partBytes - size);
                const chunk = bytes.subarray(offset, end);
                blocks.push(new Blob([chunk]));
                hash.update(chunk);
                size += chunk.length; totalSize += chunk.length; offset = end;
                if (size === partBytes) await flush();
            }
        },
        async close() {
            await flush();
            checkAbort(signal);
            const descriptor = { format: 'schachtprotokoll-backup-parts', formatVersion: 1, backupId, totalSize, parts };
            await onPart(new Blob([JSON.stringify(descriptor)], { type: 'application/json' }), filename.replace(/\.zip$/i, '.parts.json'));
        },
        abort() { blocks = []; size = 0; }
    });
    return { writable, async finish() { return { saved: false, multipart: true }; }, async abort() { blocks = []; size = 0; try { await writable.abort(); } catch { /* Bereits geschlossen. */ } } };
}
