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

export const icon = path => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${path}"/></svg>`;

export const ICON_EDIT = icon('M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z');

export const ICON_MOVE = icon('M5 12h14M13 6l6 6-6 6');

export const ICON_DELETE = icon('M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6h16ZM10 11v6M14 11v6');
