// DOM-Helfer, Formatierung und Icons.


export const $ = selector => document.querySelector(selector);

export const $$ = selector => Array.from(document.querySelectorAll(selector));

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




