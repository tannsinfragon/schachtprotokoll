import { PART_BYTES, checkAbort } from './constants.js';
import { sha256 } from './generated/vendor.js';
import { hashHex } from './writer.js';

export async function createBackupOutput({ filename, backupId, signal, onPart, partBytes = PART_BYTES }) {
    if (typeof globalThis.showSaveFilePicker === 'function') {
        const handle = await window.showSaveFilePicker({ suggestedName: filename, types: [{ description: 'Schachtprotokoll-Backup', accept: { 'application/zip': ['.zip'] } }] });
        const writable = await handle.createWritable();
        return { writable, async finish() { return { saved: true, multipart: false }; }, async abort() { try { await writable.abort(); } catch { /* Bereits geschlossen. */ } } };
    }
    if (globalThis.navigator?.storage?.getDirectory) {
        const directory = await navigator.storage.getDirectory();
        // Downloads haben kein Abschlussereignis. Dateiverweise erst bei einem späteren Vorgang bereinigen.
        for await (const [entryName, entry] of directory.entries()) if (entry.kind === 'file' && /^schacht-backup-[a-f0-9-]+\.tmp$/.test(entryName)) {
            const file = await entry.getFile();
            if (file.lastModified < Date.now() - 86400000) await directory.removeEntry(entryName);
        }
        const name = `schacht-backup-${backupId}.tmp`;
        const handle = await directory.getFileHandle(name, { create: true });
        const writable = await handle.createWritable();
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
    return createPartsOutput({ filename, backupId, signal, onPart, partBytes });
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
            const descriptor = { format: 'schachtprotokoll-backup-parts', formatVersion: 1, backupId, totalSize, parts };
            await onPart(new Blob([JSON.stringify(descriptor)], { type: 'application/json' }), filename.replace(/\.zip$/i, '.parts.json'));
        },
        abort() { blocks = []; size = 0; }
    });
    return { writable, async finish() { return { saved: false, multipart: true }; }, async abort() { blocks = []; size = 0; try { await writable.abort(); } catch { /* Bereits geschlossen. */ } } };
}
