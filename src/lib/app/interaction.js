// Öffnen per Klick/Doppelklick/Tippen, Darstellung (Hell/Dunkel/Sonne) und Tastaturkürzel.
import { state } from './state.js';
import { $, $$ } from './dom.js';
import { toast } from './feedback.js';
import { navigateUp, routeFor, showOverview } from './navigation.js';
import { adjacentStep, createRecord, openRecord, saveCurrent } from './form.js';
import { openProject, openProjectDialog } from './projects.js';
import { openLineDialog } from './lines.js';

// Öffnen von Projekten, Schächten und Leitungen: Mit der Maus markiert ein Klick und ein Doppelklick
// öffnet; Touch und Stift öffnen mit einem Tippen, die Tastatur (Enter, detail 0) ebenfalls direkt.
export let lastPointerType = '';

// Das Element mit data-open unter dem Ziel – ausser das Ziel ist ein eigenes Bedienelement darin
// (Checkbox, Aktions-Icon); data-open-trigger markiert den Button, der das Öffnen selbst auslöst.
export function openTarget(target) {
    const item = target.closest('[data-open]');
    if (!item) return null;
    const control = target.closest('input, select, textarea, label, button, bkw-button, a');
    if (control && control !== item && item.contains(control) && !control.matches('[data-open-trigger]')) return null;
    return item;
}

export function openItem(item) {
    const { open, id } = item.dataset;
    if (open === 'project') return openProject(id);
    if (open === 'record') return openRecord(id);
    if (open === 'line') return openLineDialog(state.current.leitungen.find(line => line.id === id));
}

export function bindOpenGestures() {
    document.addEventListener('pointerdown', event => { lastPointerType = event.pointerType; }, true);
    document.addEventListener('dblclick', event => {
        const item = openTarget(event.target);
        if (item) { window.getSelection?.()?.removeAllRanges(); openItem(item); }
    });
}

export function highlightItem(item) {
    item.parentElement.closest('.projects-grid, tbody')?.querySelectorAll('.is-highlighted').forEach(element => element.classList.remove('is-highlighted'));
    item.classList.add('is-highlighted');
}

// Darstellung ist eine Geräteeinstellung (Sonne auf diesem Tablet, Nacht auf jenem), deshalb localStorage statt
// Datenbank; das Inline-Skript im <head> setzt sie vor dem ersten Zeichnen. Ohne eigene Wahl folgt sie dem System.
export const THEME_KEY = 'schachtprotokoll.darstellung';
const THEMES = ['hell', 'dunkel', 'sonne'];
// Statusleiste wie die Seite: weiss, im Dunkeln Fuse-Grau, in der Sonne schwarz.
const THEME_COLORS = { hell: '#ffffff', dunkel: '#171616', sonne: '#000000' };
const darkQuery = window.matchMedia?.('(prefers-color-scheme: dark)');

function storedTheme() {
    try { return THEMES.includes(localStorage.getItem(THEME_KEY)) ? localStorage.getItem(THEME_KEY) : null; } catch { return null; }
}

function applyTheme(theme) {
    document.documentElement.dataset.darstellung = theme;
    // Fuse kennt nur light/dark; «Sonne» baut auf hell auf.
    document.documentElement.dataset.theme = theme === 'dunkel' ? 'dark' : 'light';
    $('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[theme]);
    $$('[data-action="set-theme"]').forEach(tag => { tag.active = tag.dataset.themeChoice === theme; });
}

export function renderTheme() {
    applyTheme(THEMES.includes(document.documentElement.dataset.darstellung) ? document.documentElement.dataset.darstellung : 'hell');
    darkQuery?.addEventListener('change', event => { if (!storedTheme()) applyTheme(event.matches ? 'dunkel' : 'hell'); });
}

export function setTheme(theme) {
    if (!THEMES.includes(theme)) return;
    try {
        localStorage.setItem(THEME_KEY, theme);
        localStorage.removeItem('schachtprotokoll.kontrast');
    } catch { /* gilt dann nur bis zum Neuladen */ }
    applyTheme(theme);
}

// Tastaturkürzel für die Büroarbeit am Desktop. Einzeltasten wirken nur ausserhalb von Eingabefeldern und
// ohne offenen Dialog; Strg/⌘+S ersetzt überall den Speichern-Dialog des Browsers.
export const isTyping = target => Boolean(target.closest?.('input, textarea, select, [contenteditable="true"]'));

export async function saveNow() {
    if (!state.current) return;
    state.dirty = true;
    await saveCurrent();
    if (!state.dirty) toast('Gespeichert.');
}

export function handleShortcut(event) {
    if (event.defaultPrevented || event.isComposing) return;
    const modifier = event.ctrlKey || event.metaKey;
    if (modifier && !event.altKey && event.key.toLowerCase() === 's') { event.preventDefault(); saveNow(); return; }
    if (modifier || event.altKey || document.querySelector('dialog[open]')) return;
    // composedPath()[0]: das Feld im Shadow DOM einer Fuse-Komponente, nicht ihr Host.
    const typing = isTyping(event.composedPath?.()[0] ?? event.target);
    if (state.view === 'form') {
        const step = { PageDown: 1, PageUp: -1, ...(typing ? {} : { ArrowRight: 1, ArrowLeft: -1 }) }[event.key];
        if (step && !event.target.closest('textarea')) { event.preventDefault(); adjacentStep(step); return; }
        if (event.key === 'Escape' && !typing) {
            const settings = $('.section-settings[open]');
            if (settings) settings.open = false; else navigateUp(routeFor('overview'), showOverview);
            return;
        }
    }
    if (typing) return;
    if (event.key === '?') { $('#shortcuts-dialog').showModal(); return; }
    const search = { projects: '#project-search', overview: '#filter-search' }[state.view];
    if (event.key === '/' && search) { event.preventDefault(); $(search).shadowRoot?.querySelector('input')?.focus(); return; }
    if (event.key.toLowerCase() === 'n') {
        if (state.view === 'overview') { event.preventDefault(); createRecord(); }
        if (state.view === 'projects') { event.preventDefault(); openProjectDialog(null, false); }
    }
}
