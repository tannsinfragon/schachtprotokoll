// DOM-Helfer, Formatierung und Icons.


export const $ = selector => document.querySelector(selector);

export const $$ = selector => Array.from(document.querySelectorAll(selector));

// Reine Anzeigen dürfen im Markup fehlen; benötigte Bedienelemente bleiben über $ prüfbar.
export const optional = selector => document.querySelector(selector);
export function setOptionalText(selector, value) {
    const element = optional(selector);
    if (element) element.textContent = value;
    return element;
}

export function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>'"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
}

export function getPath(object, path) {
    return path.split('.').reduce((value, key) => value?.[key], object);
}

export function setPath(object, path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    const target = keys.reduce((item, key) => item[key] ??= {}, object);
    target[last] = value;
}

export function formatDateTime(value) {
    if (!value) return '–';
    return new Intl.DateTimeFormat('de-CH', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export function dateStamp() { return new Date().toISOString().slice(0, 10); }

export function formatBytes(bytes) {
    const megabytes = bytes / 1048576;
    return megabytes >= 1024
        ? `${(megabytes / 1024).toLocaleString('de-CH', { maximumFractionDigits: 1 })} GB`
        : `${Math.max(1, Math.round(megabytes)).toLocaleString('de-CH')} MB`;
}

// Status und Hinweise als Fuse-Tag mit Icon (bkw-tag, bkw-icon-ui).
export const tagContent = (label, icon) => `<bkw-icon-ui name="${icon}" size="sm" decorative></bkw-icon-ui>${escapeHtml(label)}`;
export const statusTag = (label, icon) => `<bkw-tag class="status-tag">${tagContent(label, icon)}</bkw-tag>`;
