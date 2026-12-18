export const BACKUP_FORMAT = 'schachtprotokoll-backup';
export const FORMAT_VERSION = 1;
export const BLOCK_BYTES = 256 * 1024;
export const PART_BYTES = 32 * 1024 * 1024;
export const MAX_JSON_BYTES = 64 * 1024 * 1024;
export const MAX_ARCHIVE_FILES = 50000;
export const MAX_BACKUP_PARTS = 10000;
export const INTERNAL_PREFIX = '__backup/';
export const LOCK_KEY = `${INTERNAL_PREFIX}lock`;
export const UNDO_PREFIX = `${INTERNAL_PREFIX}undo/`;
export const BACKUP_CHANGE_PREFIX = `${INTERNAL_PREFIX}project-change/`;
export const LEASE_MS = 60000;
export const DATA_STORES = ['projects', 'projectTrash', 'records', 'trash', 'settings'];
export const THEME_KEY = 'schachtprotokoll.darstellung';
export const RETENTION_KEY = 'restoredTrashUntil';

export function checkAbort(signal) {
    if (signal?.aborted) throw signal.reason || new DOMException('Vorgang abgebrochen.', 'AbortError');
}

export function isInternalSetting(key) {
    return typeof key === 'string' && key.startsWith(INTERNAL_PREFIX);
}
