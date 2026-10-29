import { APP_VERSION, CAMERA_MODE, OPTION_LABELS, SECTION_DEFAULTS, STATUS, STATUS_LABELS, STEPS, TRASH_RETENTION_DAYS, ZUSTAND_GRUPPEN } from './config.js';
import {
    cleanupTrash, importProjectData, moveProjectToTrash, moveRecordsToProject, moveRecordToTrash, openDatabase,
    projectPut, projectsAll, projectTrashAll, purgeTrashProject, recordPut, recordsAll, recordsPutMany,
    restoreTrashProject, restoreTrashRecord, settingGet, settingSet, trashAll, trashDelete
} from './db.js';
import {
    backupStatus, createId, dataUrlToBlob, legacyPayloadRecords, migrateLegacyRecord, newProject, newRecord,
    normaliseProject, normaliseRecord, numberLines, suggestionsFromRecord, validationHints, validationHintsProject
} from './model.js';
import { SketchPad } from './sketch.js';
import {
    completeZipBlob, dateDisplay, downloadBlob, jsonBlob, pdfBlob, projectFilename, recordFilename,
    separatePdfZipBlob, xlsxBlob
} from './export.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => Array.from(document.querySelectorAll(selector));
const FILTER_SELECTS = ['#filter-gemeinde', '#filter-strasse'];
const state = {
    projects: [], projectTrash: [], records: [], trash: [], currentProject: null, current: null,
    currentStep: 1, selected: new Set(), moveIds: [], createAfterProjectSave: false,
    autosaveTimer: null, dirty: false, saving: null, sketch: null, photoUrls: [],
    cameraStream: null, cameraShots: [], capturing: false, previewBlob: null, previewUrl: null, previewFilename: '', filteredRecords: [], toastTimer: null,
    confirmResolve: null, backups: {}, view: null, routing: false, statusFilter: '', toastAction: null, viewerIndex: 0
};

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>'"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
}

function getPath(object, path) {
    return path.split('.').reduce((value, key) => value?.[key], object);
}

function setPath(object, path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    const target = keys.reduce((item, key) => item[key] ??= {}, object);
    target[last] = value;
}

function formatDateTime(value) {
    if (!value) return '–';
    return new Intl.DateTimeFormat('de-CH', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function dateStamp() { return new Date().toISOString().slice(0, 10); }

// action: { label, run } für einen Button im Toast («Rückgängig», «Weiteres Foto»). Der Toast bleibt dann
// länger stehen und nimmt Klicks an; eine neue Meldung ersetzt ihn samt Aktion.
function toast(message, { undo = null, action = undo && { label: 'Rückgängig', run: undo } } = {}) {
    const element = $('#toast');
    element.textContent = message;
    state.toastAction = action;
    if (action) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'toast__action';
        button.dataset.action = 'toast-action';
        button.textContent = action.label;
        element.append(' ', button);
    }
    element.classList.toggle('toast--action', Boolean(action));
    element.classList.add('is-visible');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(hideToast, action ? 7000 : 3200);
}

function hideToast() {
    $('#toast').classList.remove('is-visible', 'toast--action');
    state.toastAction = null;
}

function runToastAction() {
    const action = state.toastAction;
    hideToast();
    action?.run();
}

// Fotos und Leitungen werden ohne Rückfrage entfernt und lassen sich über den Toast zurückholen –
// nur solange derselbe Schacht geöffnet ist. Schächte und Projekte gehen weiter mit Bestätigung in den Papierkorb.
function removeWithUndo(listKey, id, message, afterChange) {
    const record = state.current;
    const index = record?.[listKey].findIndex(item => item.id === id);
    if (index === undefined || index < 0) return;
    const [removed] = record[listKey].splice(index, 1);
    afterChange();
    toast(message, {
        undo: () => {
            if (state.current?.id !== record.id) { toast('Rückgängig ist nur im selben Schacht möglich.'); return; }
            state.current[listKey].splice(Math.min(index, state.current[listKey].length), 0, removed);
            afterChange();
        }
    });
}

// Browserfehler tragen technische Meldungen («QuotaExceededError: …»). Bekannte Fälle erhalten
// einen Text mit Handlungsanweisung; alle anderen behalten ihre Meldung, die Details stehen in der Konsole.
const ERROR_MESSAGES = Object.freeze({
    QuotaExceededError: 'Der Gerätespeicher ist voll. Bitte Projekte exportieren und nicht mehr benötigte Fotos oder Schächte löschen.',
    NotAllowedError: 'Der Zugriff wurde verweigert. Bitte die Berechtigung in den Browsereinstellungen erlauben.',
    NotReadableError: 'Die Datei oder das Gerät konnte nicht gelesen werden. Bitte erneut versuchen.',
    UnknownError: 'Die lokale Datenbank meldet einen unbekannten Fehler. Bitte die App neu laden.'
});

function errorMessage(error) {
    const name = error?.name || error?.inner?.name;
    return ERROR_MESSAGES[name] || error?.message || String(error);
}

function showError(error) {
    console.error(error);
    $('#error-message').textContent = `Fehler: ${errorMessage(error)}`;
    $('#error-banner').hidden = false;
}

function clearError() { $('#error-banner').hidden = true; }

function formatBytes(bytes) {
    const megabytes = bytes / 1048576;
    return megabytes >= 1024
        ? `${(megabytes / 1024).toLocaleString('de-CH', { maximumFractionDigits: 1 })} GB`
        : `${Math.max(1, Math.round(megabytes)).toLocaleString('de-CH')} MB`;
}

// Ohne dauerhaften Speicher darf der Browser die IndexedDB bei Speicherknappheit ohne Rückfrage
// leeren. Die Zeile auf der Projektübersicht zeigt deshalb Belegung und Schutzstatus an.
async function renderStorageStatus() {
    const storage = navigator.storage;
    if (!storage?.estimate) return;
    try {
        const [{ usage = 0, quota = 0 }, persisted] = await Promise.all([storage.estimate(), storage.persisted?.() ?? false]);
        const share = quota ? usage / quota : 0;
        const parts = [`Speicher: ${formatBytes(usage)}`];
        if (share >= 0.8) parts.push(`${Math.round(share * 100)} % voll – bitte exportieren`);
        parts.push(persisted ? 'dauerhaft gesichert' : 'nicht dauerhaft gesichert');
        $('#storage-text').textContent = parts.join(' · ');
        $('#storage-status').classList.toggle('storage-status--warning', share >= 0.8 || !persisted);
        $('#storage-persist').hidden = persisted || !storage.persist;
        $('#storage-status').hidden = false;
    } catch (error) { console.warn('Speicherstatus nicht verfügbar:', error); }
}

// Firefox fragt für dauerhaften Speicher um Erlaubnis; deshalb nur nach einer Benutzeraktion anfragen.
// Chrome und Safari entscheiden ohne Dialog (z. B. bei installierter App).
async function requestPersistentStorage({ announce = false } = {}) {
    if (!navigator.storage?.persist) return;
    try {
        if (await navigator.storage.persisted()) return;
        const granted = await navigator.storage.persist();
        if (announce) toast(granted ? 'Die Daten sind jetzt dauerhaft gesichert.' : 'Der Browser hat abgelehnt und darf die Daten bei Speichermangel löschen. Die App installieren oder regelmässig exportieren.');
    } catch (error) { console.warn('Dauerhafter Speicher nicht verfügbar:', error); }
    await renderStorageStatus();
}

function askConfirmation({ title, message, confirmLabel = 'Bestätigen', danger = true } = {}) {
    const dialog = $('#confirm-dialog');
    if (!dialog || dialog.open) return Promise.resolve(false);
    $('#confirm-dialog-title').textContent = title || 'Aktion bestätigen';
    $('#confirm-dialog-message').textContent = message || '';
    const submit = $('#confirm-dialog-submit');
    submit.textContent = confirmLabel;
    submit.classList.toggle('button--danger', danger);
    submit.classList.toggle('button--primary', !danger);
    return new Promise(resolve => {
        state.confirmResolve = resolve;
        dialog.showModal();
    });
}

function resolveConfirmation(confirmed) {
    const resolve = state.confirmResolve;
    state.confirmResolve = null;
    const dialog = $('#confirm-dialog');
    if (dialog?.open) {
        dialog.returnValue = confirmed ? 'confirm' : 'cancel';
        dialog.close();
    }
    resolve?.(confirmed);
}

async function refreshData() {
    const [projects, projectTrash, records, trash] = await Promise.all([projectsAll(), projectTrashAll(), recordsAll(), trashAll()]);
    state.projects = (Array.isArray(projects) ? projects : []).map(normaliseProject);
    state.projectTrash = (Array.isArray(projectTrash) ? projectTrash : []).map(item => ({ ...normaliseProject(item), deletedAt: item.deletedAt }));
    state.records = (Array.isArray(records) ? records : []).filter(record => record && typeof record === 'object').map(normaliseRecord);
    state.trash = (Array.isArray(trash) ? trash : []).filter(record => record && typeof record === 'object');
    if (state.currentProject) state.currentProject = state.projects.find(project => project.id === state.currentProject.id) || null;
    $('#trash-count').textContent = String(state.trash.length + state.projectTrash.length);
}

function projectRecords(projectId = state.currentProject?.id) {
    return projectId ? state.records.filter(record => record.projectId === projectId) : [];
}

function activeSteps(record = state.current) {
    if (!record) return STEPS;
    return STEPS.filter(step => step.always || record.enabledSections?.[step.id] !== false);
}

// Im festen Layout scrollen die .view-scroll-Container, im Telefon-Layout das Dokument – beides zurücksetzen.
function scrollToTop(behavior) {
    window.scrollTo({ top: 0, behavior });
    $$('.view-scroll').forEach(element => element.scrollTo({ top: 0, behavior }));
}

// Kennung dieses Dokuments: Ein Verlaufseintrag aus der Zeit vor einem Reload gehört zu einem anderen Dokument.
const DOCUMENT_ID = createId();

// Jede Ansicht hat eine Adresse, damit Zurück-Geste und Reload in der App bleiben statt sie zu verlassen.
function routeFor(name) {
    if (name === 'trash') return '#/papierkorb';
    if (name === 'overview' && state.currentProject) return `#/projekt/${state.currentProject.id}`;
    if (name === 'form' && state.currentProject && state.current) return `#/projekt/${state.currentProject.id}/schacht/${state.current.id}`;
    return '#/';
}

function view(name) {
    $('#projects-view').hidden = name !== 'projects';
    $('#overview-view').hidden = name !== 'overview';
    $('#trash-view').hidden = name !== 'trash';
    $('#form-view').hidden = name !== 'form';
    scrollToTop('instant');
    const previous = state.view;
    state.view = name;
    const hash = routeFor(name);
    if (location.hash === hash) return;
    // Beim Anwenden einer Adresse (Zurück, Reload) und von Schacht zu Schacht ersetzen statt anhängen.
    // from merkt sich die Herkunft: «← Übersicht» geht dann per history.back() zurück statt doppelt einzutragen.
    if (state.routing || (previous === 'form' && name === 'form')) history.replaceState(history.state, '', hash);
    else history.pushState({ from: location.hash || '#/', document: DOCUMENT_ID }, '', hash);
}

async function applyRoute() {
    const [, kind, projectId, sub, recordId] = location.hash.split('/');
    state.routing = true;
    try {
        if (kind === 'papierkorb') await showTrash();
        else if (kind === 'projekt' && projectId) {
            if (state.currentProject?.id !== projectId) await openProject(projectId);
            else if (!recordId) await showOverview();
            if (state.currentProject?.id !== projectId) await showProjects();
            else if (sub === 'schacht' && recordId) await openRecord(recordId);
        } else await showProjects();
        // Gelöschtes Projekt oder gelöschter Schacht: Adresse an die tatsächlich gezeigte Ansicht angleichen.
        const actual = routeFor(state.view);
        if (location.hash !== actual) history.replaceState(history.state, '', actual);
    } finally { state.routing = false; }
}

// Zurück zur Herkunftsansicht über den Browserverlauf, damit die Zurück-Geste danach nicht wieder hinführt.
// Nur innerhalb desselben Dokuments: Nach einem Reload würde history.back() die App komplett neu laden.
function navigateUp(target, fallback) {
    if (history.state?.from === target && history.state.document === DOCUMENT_ID) { history.back(); return; }
    return fallback();
}

async function showProjects() {
    await saveCurrent();
    await refreshData();
    state.current = null;
    state.currentProject = null;
    state.selected.clear();
    renderProjects();
    view('projects');
    renderStorageStatus();
}

async function showOverview() {
    await saveCurrent();
    await refreshData();
    if (!state.currentProject) { renderProjects(); view('projects'); return; }
    renderOverview();
    view('overview');
}

async function showTrash() {
    await saveCurrent();
    await refreshData();
    renderTrash();
    view('trash');
}

async function createRecord() {
    if (!state.currentProject) {
        if (!state.projects.length) {
            openProjectDialog(null, true);
            toast('Für den Schacht wird zuerst ein Projekt erstellt.');
            return;
        }
        if (state.projects.length === 1) {
            state.currentProject = state.projects[0];
            state.selected.clear();
            renderOverview();
            view('overview');
        } else {
            openRecordProjectDialog();
            return;
        }
    }
    await saveCurrent();
    const [preset, suggestions] = await Promise.all([
        settingGet('sectionPreset', SECTION_DEFAULTS),
        settingGet('suggestions', {})
    ]);
    const record = newRecord({
        projectId: state.currentProject.id,
        suggestions: { ...suggestions, gemeinde: state.currentProject.gemeinde || suggestions.gemeinde || '' },
        enabledSections: preset
    });
    await recordPut(record);
    state.records.push(record);
    await openRecord(record.id);
}

// Feldablauf: Der aktuelle Schacht ist per Autosave gespeichert; createRecord sichert den letzten Stand
// und übernimmt Gemeinde, Strasse und Visum als Vorschlag. Die Schacht-Nummer bleibt leer: Sie enthält
// oft Buchstaben (z. B. «K12a») und folgt im Feld keiner festen Reihe.
async function createNextRecord() {
    const previous = state.current?.allgemein?.nummer;
    await createRecord();
    toast(`${previous ? `Schacht ${previous}` : 'Schacht'} gespeichert – neuer Schacht.`);
    $('#allgemein-nummer').focus();
}

async function openRecord(id) {
    await saveCurrent();
    await refreshData();
    const record = state.records.find(item => item.id === id);
    if (!record || record.projectId !== state.currentProject?.id) { toast('Schacht wurde im geöffneten Projekt nicht gefunden.'); return; }
    state.current = structuredClone(record);
    state.currentStep = activeSteps(state.current).some(step => step.number === state.current.currentStep) ? state.current.currentStep : 1;
    state.dirty = false;
    await fillForm();
    renderForm();
    view('form');
}

// Segment-Buttons rendert SegmentedField.astro beim Build; das versteckte select bleibt die Datenquelle.
function segmentedSelect(input) { return input.closest('.segmented-field').querySelector('select[data-segmented]'); }

function setSegmentedValue(input, value) {
    const select = segmentedSelect(input);
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
}

function syncSegmented() {
    $$('select[data-segmented]').forEach(select => {
        select.closest('.segmented-field').querySelectorAll('[data-segmented-option]').forEach(input => { input.checked = input.value === select.value; });
    });
}

async function fillForm() {
    $$('[data-field]').forEach(element => {
        const value = getPath(state.current, element.dataset.field);
        element.value = value ?? '';
    });
    $('#record-status').value = state.current.status;
    $$('[data-section-toggle]').forEach(input => { input.checked = state.current.enabledSections[input.dataset.sectionToggle] !== false; });
    renderConditions();
    renderLines();
    renderPhotos();
    await state.sketch.load(state.current.skizze);
    $('#sketch-grid').checked = state.current.skizze.grid !== false;
    syncSegmented();
    fillSuggestionLists();
    updateNumberHint();
}

function renderForm() {
    if (!state.current) return;
    const general = state.current.allgemein;
    $('#form-title').textContent = general.nummer ? `Schacht ${general.nummer}` : 'Schacht ohne Nummer';
    $('#form-location').textContent = [state.currentProject?.nummer, state.currentProject?.name, general.gemeinde, general.strasse].filter(Boolean).join(' · ') || 'Neuer Schacht';
    renderStepNavigation();
    if (state.currentStep === 8) renderReview();
}

// Ausfüllstand eines Schritts für Schrittliste und Schrittauswahl. Es gibt keine Pflichtfelder:
// «vollständig» heisst nur, dass alles erfasst ist, nicht dass etwas fehlen darf.
function stepProgress(step, record = state.current) {
    const count = (filled, total) => ({ text: `${filled}/${total}`, complete: total > 0 && filled === total });
    const amount = value => ({ text: value ? String(value) : '–', complete: value > 0 });
    if (step.id === 'kontrolle') return { text: '', complete: false };
    if (step.id === 'leitungen') return amount(record.leitungen.length);
    if (step.id === 'fotos') return amount(record.fotos.length);
    // Bis zum nächsten Speichern liegen neue Striche nur im SketchPad.
    const strokes = (state.sketch?.strokes || record.skizze.strokes).length;
    if (step.id === 'skizze') return { text: strokes ? 'vorhanden' : '–', complete: strokes > 0 };
    if (step.id === 'zustand') {
        const groups = record.zustandspruefung?.gruppen || {};
        return count(ZUSTAND_GRUPPEN.filter(([key]) => groups[key]?.length).length, ZUSTAND_GRUPPEN.length);
    }
    const fields = [...new Set($$(`.form-step[data-step="${step.number}"] [data-field]`).map(element => element.dataset.field))];
    return count(fields.filter(field => String(getPath(record, field) ?? '').trim()).length, fields.length);
}

function renderStepNavigation() {
    const steps = activeSteps();
    if (!steps.some(step => step.number === state.currentStep)) state.currentStep = steps[0].number;
    $$('.form-step').forEach(section => { section.hidden = Number(section.dataset.step) !== state.currentStep; });
    // Zählung über die aktiven Schritte: Ausgeblendete Bereiche zählen weder für die Position noch für den Fortschritt.
    const index = steps.findIndex(step => step.number === state.currentStep);
    const position = index + 1;
    $('#step-counter').textContent = `Schritt ${position} von ${steps.length}`;
    $('#progress-bar').style.width = `${position / steps.length * 100}%`;
    const track = $('#progress-track');
    track.setAttribute('aria-valuemax', String(steps.length));
    track.setAttribute('aria-valuenow', String(position));
    track.setAttribute('aria-valuetext', `Schritt ${position} von ${steps.length}: ${steps[index].title}`);
    const progress = new Map(steps.map(step => [step.number, stepProgress(step)]));
    $('#step-list').innerHTML = steps.map(step => {
        const { text, complete } = progress.get(step.number);
        return `<li><button type="button" data-go-step="${step.number}" class="${step.number === state.currentStep ? 'is-active' : ''}"${step.number === state.currentStep ? ' aria-current="step"' : ''}><span class="step-number${complete ? ' is-complete' : ''}">${String(step.number).padStart(2, '0')}</span><span class="step-label">${escapeHtml(step.title)}</span><span class="step-status">${escapeHtml(text)}</span></button></li>`;
    }).join('');
    $('#step-picker').innerHTML = steps.map((step, stepIndex) => {
        const { text } = progress.get(step.number);
        return `<option value="${step.number}"${step.number === state.currentStep ? ' selected' : ''}>${stepIndex + 1}. ${escapeHtml(step.title)}${text ? ` (${escapeHtml(text)})` : ''}</option>`;
    }).join('');
    $('#step-position').innerHTML = steps.map(step => `<span class="${step.number === state.currentStep ? 'is-active' : ''}"></span>`).join('');
    $('#previous-step').disabled = index <= 0;
    // Im letzten Schritt steht die Hauptaktion des Feldablaufs fest in der Navigation statt unter der Zusammenfassung.
    $('#next-step').hidden = index >= steps.length - 1;
    $('#next-record').hidden = index < steps.length - 1;
    if (state.currentStep === 8) renderReview();
}

async function goToStep(number) {
    if (!state.current) return;
    const steps = activeSteps();
    if (!steps.some(step => step.number === number)) return;
    state.currentStep = number;
    state.current.currentStep = number;
    state.dirty = true;
    renderStepNavigation();
    await saveCurrent();
    scrollToTop('smooth');
}

function adjacentStep(direction) {
    const steps = activeSteps();
    const index = steps.findIndex(step => step.number === state.currentStep);
    const target = steps[index + direction];
    if (target) goToStep(target.number);
}

function markEdited() {
    if (!state.current) return;
    if ([STATUS.NEW, STATUS.EXPORTED].includes(state.current.status)) {
        state.current.status = STATUS.EDITING;
        $('#record-status').value = state.current.status;
    }
    state.dirty = true;
    $('#save-status').textContent = 'Speichert …';
    $('#save-status').classList.add('save-status--saving');
    $('#save-status').classList.remove('save-status--error');
    clearTimeout(state.autosaveTimer);
    state.autosaveTimer = setTimeout(() => saveCurrent(), 500);
    // Leitungen, Fotos, Zustand und Skizze ändern den Ausfüllstand, ohne über renderForm zu laufen.
    renderStepNavigation();
}

async function saveCurrent() {
    clearTimeout(state.autosaveTimer);
    if (!state.current) return;
    while (state.saving) await state.saving;
    if (!state.dirty) return;
    state.saving = persistCurrent();
    try { await state.saving; } finally { state.saving = null; }
}

async function persistCurrent() {
    const record = state.current;
    state.dirty = false;
    try {
        const sketchData = state.sketch.serialize();
        record.skizze.strokes = sketchData.strokes;
        record.skizze.grid = sketchData.grid;
        record.skizze.image = await state.sketch.toBlob();
        record.currentStep = state.currentStep;
        record.updatedAt = new Date().toISOString();
        await recordPut(record);
        await Promise.all([
            settingSet('sectionPreset', record.enabledSections),
            settingSet('suggestions', suggestionsFromRecord(record))
        ]);
        const index = state.records.findIndex(item => item.id === record.id);
        if (index >= 0) state.records[index] = structuredClone(record);
        $('#save-status').textContent = `Gespeichert ${new Date().toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })}`;
        $('#save-status').classList.remove('save-status--saving', 'save-status--error');
    } catch (error) {
        state.dirty = true;
        $('#save-status').textContent = 'Nicht gespeichert';
        $('#save-status').classList.remove('save-status--saving');
        $('#save-status').classList.add('save-status--error');
        showError(error);
    }
}

function updateNumberHint() {
    if (!state.current) return;
    const hints = validationHints(state.current, state.records).filter(hint => hint.field === 'allgemein.nummer');
    $('#nummer-hint').textContent = hints.map(hint => hint.text).join(' ');
    $('#allgemein-nummer')?.setAttribute('aria-invalid', String(hints.length > 0));
}

function filteredProjects() {
    const search = $('#project-search').value.trim().toLocaleLowerCase('de-CH');
    return [...state.projects].filter(project => !search || [project.name, project.nummer, project.auftraggeber, project.gemeinde]
        .some(value => String(value || '').toLocaleLowerCase('de-CH').includes(search)))
        .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

const icon = path => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${path}"/></svg>`;
const ICON_EDIT = icon('M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z');
const ICON_MOVE = icon('M5 12h14M13 6l6 6-6 6');
const ICON_DELETE = icon('M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6h16ZM10 11v6M14 11v6');

function renderProjects() {
    const projects = filteredProjects();
    // Ein Durchlauf über alle Schächte statt einer Suche pro Projekt – renderProjects läuft bei jedem Tastendruck der Suche.
    const counts = new Map();
    for (const record of state.records) {
        const count = counts.get(record.projectId) || { total: 0, editing: 0, records: [] };
        count.total += 1;
        count.records.push(record);
        if (record.status === STATUS.EDITING) count.editing += 1;
        counts.set(record.projectId, count);
    }
    $('#projects-empty').hidden = state.projects.length > 0;
    $('#projects-grid').hidden = state.projects.length === 0;
    $('#projects-grid').innerHTML = projects.map(project => {
        // Die Zeile zeigt bewusst nur Gesamtzahl und «in Bearbeitung»; Neu/Exportiert stehen in der Schachtübersicht.
        const { total, editing, records = [] } = counts.get(project.id) || { total: 0, editing: 0 };
        const backupDue = backupStatus(records, state.backups[project.id] || null).due;
        const name = escapeHtml(project.name);
        const metaLines = [project.auftraggeber, project.gemeinde].filter(Boolean);
        const metaHtml = (metaLines.length ? metaLines : ['Keine weiteren Angaben'])
            .map(line => `<span class="truncate">${escapeHtml(line)}</span>`).join('');
        return `<article class="project-card">
            <button class="project-card__open" data-open="project" data-id="${project.id}" type="button" aria-label="Projekt ${name} öffnen">
                <span class="project-card__number truncate">${escapeHtml(project.nummer || 'Ohne Projektnummer')}</span>
                <h2 class="truncate">${name}</h2>
                <span class="project-card__meta">${metaHtml}</span>
                <span class="project-card__stats"><span class="project-stat-total">${total} Schächte</span>${editing ? `<span class="status-badge status-badge--${STATUS.EDITING}">${editing} in Bearbeitung</span>` : ''}${backupDue ? '<span class="status-badge status-badge--warning">Backup fällig</span>' : ''}</span>
            </button>
            <div class="project-card__actions">
                <button class="icon-button" data-project-action="edit" data-id="${project.id}" type="button" aria-label="Projekt ${name} bearbeiten">${ICON_EDIT}</button>
                <button class="icon-button button--danger" data-project-action="delete" data-id="${project.id}" type="button" aria-label="Projekt ${name} löschen">${ICON_DELETE}</button>
            </div>
        </article>`;
    }).join('');
}

async function openProject(id) {
    await saveCurrent();
    await refreshData();
    const project = state.projects.find(item => item.id === id);
    if (!project) { toast('Projekt wurde nicht gefunden.'); return; }
    state.currentProject = project;
    state.current = null;
    state.selected.clear();
    // Filter gelten pro Besuch: zugeklappt würde ein alter Filter das neue Projekt unbemerkt leer zeigen.
    FILTER_SELECTS.forEach(selector => { $(selector).value = ''; });
    state.statusFilter = '';
    $('#filter-panel').hidden = true;
    renderOverview();
    view('overview');
}

function openProjectDialog(project = null, createRecordAfter = false) {
    state.createAfterProjectSave = createRecordAfter;
    const item = project || newProject();
    $('#project-dialog-title').textContent = project ? 'Projekt bearbeiten' : 'Projekt erstellen';
    $('#project-id').value = item.id;
    ['name', 'nummer', 'auftraggeber', 'gemeinde', 'beschreibung', 'startdatum', 'enddatum'].forEach(key => { $(`#project-${key}`).value = item[key] || ''; });
    $('#project-form-errors').hidden = true;
    $('#project-form-errors').innerHTML = '';
    ['name', 'nummer', 'auftraggeber', 'gemeinde', 'beschreibung', 'startdatum', 'enddatum'].forEach(key => $(`#project-${key}`).removeAttribute('aria-invalid'));
    $('#project-dialog').showModal();
}

async function saveProjectForm() {
    const existing = state.projects.find(project => project.id === $('#project-id').value);
    const project = normaliseProject({
        ...(existing || {}), id: $('#project-id').value || createId(),
        name: $('#project-name').value, nummer: $('#project-nummer').value,
        auftraggeber: $('#project-auftraggeber').value, gemeinde: $('#project-gemeinde').value,
        beschreibung: $('#project-beschreibung').value, startdatum: $('#project-startdatum').value,
        enddatum: $('#project-enddatum').value, createdAt: existing?.createdAt,
        updatedAt: new Date().toISOString()
    });
    const hints = validationHintsProject(project, state.projects, state.projectTrash);
    if (hints.length) {
        $('#project-form-errors').hidden = false;
        $('#project-form-errors').innerHTML = hints.map(hint => `<div class="review-hint">${escapeHtml(hint.text)}</div>`).join('');
        hints.forEach(hint => $(`#project-${hint.field}`)?.setAttribute('aria-invalid', 'true'));
        return;
    }
    await projectPut(project);
    $('#project-dialog').close();
    await refreshData();
    if (state.createAfterProjectSave) {
        state.createAfterProjectSave = false;
        state.currentProject = state.projects.find(item => item.id === project.id) || project;
        state.selected.clear();
        renderOverview();
        view('overview');
        await createRecord();
        return;
    }
    if (state.currentProject?.id === project.id) { state.currentProject = project; renderOverview(); }
    else renderProjects();
    toast(existing ? 'Projekt aktualisiert.' : 'Projekt erstellt.');
    if (!existing) requestPersistentStorage();
}

function openRecordProjectDialog() {
    $('#record-project').innerHTML = state.projects
        .map(project => `<option value="${project.id}">${escapeHtml([project.nummer, project.name].filter(Boolean).join(' · '))}</option>`).join('');
    $('#record-project-dialog').showModal();
}

async function submitRecordProject() {
    const projectId = $('#record-project').value;
    $('#record-project-dialog').close();
    await openProject(projectId);
    await createRecord();
}

async function deleteProject(id) {
    const project = state.projects.find(item => item.id === id);
    if (!project || !await askConfirmation({ title: 'Projekt löschen', message: `Projekt «${project.name}» in den Papierkorb verschieben?`, confirmLabel: 'In Papierkorb verschieben' })) return;
    await moveProjectToTrash(id);
    await refreshData(); renderProjects(); toast('Projekt in den Papierkorb verschoben.');
}

// Suche, Gemeinde und Strasse gelten für Liste und Status-Chips; der Status nur für die Liste,
// damit jeder Chip zeigt, wie viele Schächte er bei den übrigen Filtern ergäbe.
function recordsWithoutStatusFilter() {
    const search = $('#filter-search').value.trim().toLocaleLowerCase('de-CH');
    const gemeinde = $('#filter-gemeinde').value;
    const strasse = $('#filter-strasse').value;
    return projectRecords().filter(record => {
        const data = record.allgemein || {};
        return (!search || String(data.nummer || '').toLocaleLowerCase('de-CH').includes(search)) &&
            (!gemeinde || data.gemeinde === gemeinde) && (!strasse || data.strasse === strasse);
    });
}

function filteredRecords(base = recordsWithoutStatusFilter()) {
    const sort = $('#list-sort').value;
    const records = base.filter(record => !state.statusFilter || record.status === state.statusFilter);
    const [field, direction] = sort.split('-');
    records.sort((a, b) => {
        let left = field === 'nummer' ? a.allgemein?.nummer : field === 'gemeinde' ? a.allgemein?.gemeinde : field === 'strasse' ? a.allgemein?.strasse : a.updatedAt;
        let right = field === 'nummer' ? b.allgemein?.nummer : field === 'gemeinde' ? b.allgemein?.gemeinde : field === 'strasse' ? b.allgemein?.strasse : b.updatedAt;
        if (field === 'nummer') return direction === 'asc' ? String(left || '').localeCompare(String(right || ''), 'de-CH', { numeric: true }) : String(right || '').localeCompare(String(left || ''), 'de-CH', { numeric: true });
        const result = String(left || '').localeCompare(String(right || ''), 'de-CH');
        return direction === 'desc' ? -result : result;
    });
    return records;
}

// Sortierte, eindeutige Werte eines allgemein-Felds im geöffneten Projekt – für Filter und Vorschlagslisten.
function projectValues(key, extra = []) {
    const values = [...extra, ...projectRecords().map(record => record.allgemein?.[key])].filter(Boolean);
    return [...new Set(values)].sort((a, b) => a.localeCompare(b, 'de-CH'));
}

function fillSuggestionLists() {
    const options = values => values.map(item => `<option value="${escapeHtml(item)}">`).join('');
    $('#gemeinde-options').innerHTML = options(projectValues('gemeinde', [state.currentProject?.gemeinde]));
    $('#strasse-options').innerHTML = options(projectValues('strasse'));
}

function fillFilterOptions() {
    const gemeinden = projectValues('gemeinde');
    const strassen = projectValues('strasse');
    const currentGemeinde = $('#filter-gemeinde').value;
    const currentStrasse = $('#filter-strasse').value;
    $('#filter-gemeinde').innerHTML = '<option value="">Alle Gemeinden</option>' + gemeinden.map(item => `<option ${item === currentGemeinde ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('');
    $('#filter-strasse').innerHTML = '<option value="">Alle Strassen</option>' + strassen.map(item => `<option ${item === currentStrasse ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('');
}

function renderOverview() {
    if (!state.currentProject) return;
    const records = projectRecords();
    fillFilterOptions();
    const unfiltered = recordsWithoutStatusFilter();
    state.filteredRecords = filteredRecords(unfiltered);
    renderStatusChips(unfiltered);
    state.selected.forEach(id => { if (!records.some(record => record.id === id)) state.selected.delete(id); });
    $('#overview-title').textContent = state.currentProject.name;
    $('#project-context').textContent = [state.currentProject.nummer, state.currentProject.auftraggeber, state.currentProject.gemeinde].filter(Boolean).join(' · ') || 'Projekt';
    $('#overview-summary').textContent = `${state.filteredRecords.length} von ${records.length} ${records.length === 1 ? 'Schacht' : 'Schächten'}`;
    $('#records-empty').hidden = records.length > 0;
    $('#records-no-results').hidden = records.length === 0 || state.filteredRecords.length > 0;
    $('#records-table-wrap').hidden = state.filteredRecords.length === 0;
    $('#export-open').hidden = records.length === 0;
    renderBackupHint();
    $('#records-body').innerHTML = state.filteredRecords.map(record => {
        const data = record.allgemein || {};
        const number = escapeHtml(data.nummer || 'ohne Nummer');
        return `<tr data-open="record" data-id="${record.id}"><td><input type="checkbox" data-select-id="${record.id}" ${state.selected.has(record.id) ? 'checked' : ''} aria-label="Schacht ${number} auswählen"></td><td><button type="button" class="record-open" data-open-trigger aria-label="Schacht ${number} öffnen"><strong class="record-number">${escapeHtml(data.nummer || 'Ohne Nummer')}</strong><span class="record-meta">${escapeHtml(dateDisplay(data.aufnahmedatum) || 'Kein Aufnahmedatum')}</span></button></td><td>${escapeHtml([data.gemeinde, data.strasse].filter(Boolean).join(' · ') || '–')}</td><td><span class="status-badge status-badge--${record.status}">${escapeHtml(STATUS_LABELS[record.status])}</span></td><td>${escapeHtml(formatDateTime(record.updatedAt))}</td><td><div class="record-actions"><button class="icon-button" type="button" data-record-action="move" data-id="${record.id}" aria-label="Schacht ${number} verschieben" title="Verschieben">${ICON_MOVE}</button><button class="icon-button button--danger" type="button" data-record-action="delete" data-id="${record.id}" aria-label="Schacht ${number} löschen" title="Löschen">${ICON_DELETE}</button></div></td></tr>`;
    }).join('');
    $('#select-all').checked = state.filteredRecords.length > 0 && state.filteredRecords.every(record => state.selected.has(record.id));
    renderFilterToggle();
    renderSelectionBar();
}

function renderBackupHint() {
    const projectId = state.currentProject.id;
    const { due, changed, days, lastBackupAt } = backupStatus(projectRecords(projectId), state.backups[projectId] || null);
    $('#backup-hint').hidden = !due;
    if (!due) return;
    const since = lastBackupAt ? `Letztes Backup vor ${days} Tagen` : `Noch kein Backup seit ${days} Tagen`;
    $('#backup-hint-text').textContent = `${since} · ${changed} ${changed === 1 ? 'Schacht' : 'Schächte'} seither geändert. Die Daten liegen nur auf diesem Gerät.`;
}

function renderStatusChips(records) {
    $$('[data-status-chip]').forEach(chip => {
        const status = chip.dataset.statusChip;
        chip.setAttribute('aria-pressed', String(status === state.statusFilter));
        chip.querySelector('.count').textContent = String(status ? records.filter(record => record.status === status).length : records.length);
    });
}

function renderFilterToggle() {
    const active = FILTER_SELECTS.filter(selector => $(selector).value).length;
    $('#filter-count').textContent = String(active);
    $('#filter-count').hidden = active === 0;
    $('#filter-toggle').setAttribute('aria-expanded', String(!$('#filter-panel').hidden));
}

function resetFilters() {
    $('#filter-search').value = '';
    FILTER_SELECTS.forEach(selector => { $(selector).value = ''; });
    state.statusFilter = '';
    renderOverview();
}

function renderSelectionBar() {
    $('#selection-bar').hidden = state.selected.size === 0;
    $('#selection-count').textContent = String(state.selected.size);
}

function renderTrash() {
    const trashedProjectIds = new Set(state.projectTrash.map(project => project.id));
    const standaloneRecords = state.trash.filter(record => !trashedProjectIds.has(record.projectId));
    const empty = state.trash.length === 0 && state.projectTrash.length === 0;
    $('#trash-retention').textContent = `${TRASH_RETENTION_DAYS} Tage Aufbewahrung`;
    $('#trash-empty').hidden = !empty;
    $('#trash-projects-section').hidden = state.projectTrash.length === 0;
    $('#trash-records-section').hidden = standaloneRecords.length === 0;
    $('#project-trash-list').innerHTML = state.projectTrash.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt))).map(project => {
        const expiry = new Date(Date.parse(project.deletedAt) + TRASH_RETENTION_DAYS * 86400000);
        const recordCount = state.trash.filter(record => record.projectId === project.id).length;
        return `<article class="trash-item"><div><h3>${escapeHtml(project.name)}</h3><p>${escapeHtml(project.nummer || 'Ohne Projektnummer')} · ${recordCount} zugehörige Schächte · endgültige Löschung ab ${expiry.toLocaleDateString('de-CH')}</p></div><div class="trash-item__actions"><button class="button button--quiet" data-project-trash-action="restore" data-id="${project.id}" type="button">Wiederherstellen</button><button class="button button--danger" data-project-trash-action="purge" data-id="${project.id}" type="button">Endgültig löschen</button></div></article>`;
    }).join('');
    $('#trash-list').innerHTML = standaloneRecords.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt))).map(record => {
        const data = record.allgemein || {};
        const project = state.projects.find(item => item.id === record.projectId);
        const expiry = new Date(Date.parse(record.deletedAt) + TRASH_RETENTION_DAYS * 86400000);
        return `<article class="trash-item"><div><h3>Schacht ${escapeHtml(data.nummer || 'ohne Nummer')}</h3><p>${escapeHtml(project?.name || 'Projekt nicht verfügbar')} · ${escapeHtml([data.gemeinde, data.strasse].filter(Boolean).join(' · ') || 'Ohne Ortsangabe')} · endgültige Löschung ab ${expiry.toLocaleDateString('de-CH')}</p></div><div class="trash-item__actions"><button class="button button--quiet" data-trash-action="restore" data-id="${record.id}" type="button">Wiederherstellen</button><button class="button button--danger" data-trash-action="purge" data-id="${record.id}" type="button">Endgültig löschen</button></div></article>`;
    }).join('');
}

function openMoveDialog(ids) {
    const records = state.records.filter(record => ids.includes(record.id) && record.projectId === state.currentProject?.id);
    const targets = state.projects.filter(project => project.id !== state.currentProject?.id);
    if (!records.length) { toast('Keine Schächte zum Verschieben ausgewählt.'); return; }
    if (!targets.length) { toast('Kein anderes Zielprojekt vorhanden.'); return; }
    state.moveIds = records.map(record => record.id);
    $('#move-summary').textContent = `${records.length} ${records.length === 1 ? 'Schacht wird' : 'Schächte werden'} verschoben.`;
    $('#move-project').innerHTML = targets.map(project => `<option value="${project.id}">${escapeHtml([project.nummer, project.name].filter(Boolean).join(' · '))}</option>`).join('');
    $('#move-dialog').showModal();
}

async function submitMove() {
    const targetId = $('#move-project').value;
    const records = state.records.filter(record => state.moveIds.includes(record.id));
    const targetRecords = projectRecords(targetId);
    const movedNumbers = new Set();
    const conflicts = records.filter(record => {
        const number = String(record.allgemein?.nummer || '').trim().toLocaleLowerCase('de-CH');
        if (!number) return false;
        const duplicateInSelection = movedNumbers.has(number);
        movedNumbers.add(number);
        return duplicateInSelection || targetRecords.some(other => String(other.allgemein?.nummer || '').trim().toLocaleLowerCase('de-CH') === number);
    });
    if (conflicts.length) {
        const numbers = conflicts.map(record => record.allgemein?.nummer).join(', ');
        showError(new Error(`Verschieben abgebrochen. Im Zielprojekt bestehen bereits die Schacht-Nummern: ${numbers}.`));
        return;
    }
    await moveRecordsToProject(state.moveIds, targetId);
    const count = state.moveIds.length;
    state.moveIds = [];
    state.selected.clear();
    $('#move-dialog').close();
    await refreshData(); renderOverview();
    toast(`${count} ${count === 1 ? 'Schacht' : 'Schächte'} verschoben.`);
}

function renderLines() {
    const lines = state.current?.leitungen || [];
    $('#lines-empty').hidden = lines.length > 0;
    $('#lines-wrap').hidden = lines.length === 0;
    // Die ganze Zeile öffnet den Leitungsdialog (Tippen bzw. Doppelklick); die Icons bleiben als feste Spalte rechts sichtbar.
    $('#lines-body').innerHTML = lines.map(line => {
        const label = `Leitung ${escapeHtml(line.nr || 'ohne Richtung')}`;
        return `<tr data-open="line" data-id="${line.id}"><td><strong>${escapeHtml(line.nr || '–')}</strong></td><td>${escapeHtml(line.richtung)}</td><td>${escapeHtml(line.tiefe)}</td><td>${escapeHtml(line.profil)}</td><td>${escapeHtml(line.material)}</td><td>${escapeHtml(line.nennweite)}</td><td>${escapeHtml(line.funktion)}</td><td class="lines-actions"><div class="record-actions"><button type="button" class="icon-button" data-line-action="edit" data-id="${line.id}" aria-label="${label} bearbeiten" title="Bearbeiten">${ICON_EDIT}</button><button type="button" class="icon-button button--danger" data-line-action="delete" data-id="${line.id}" aria-label="${label} löschen" title="Löschen">${ICON_DELETE}</button></div></td></tr>`;
    }).join('');
}

function renderConditions() {
    $$('[data-condition-group]').forEach(input => { input.checked = (state.current?.zustandspruefung?.gruppen?.[input.dataset.conditionGroup] || []).includes(input.value); });
    $$('input[name="damage-level"]').forEach(input => { input.checked = input.value === (state.current?.zustandspruefung?.schadenstufe || ''); });
}

function revokePhotoUrls() { state.photoUrls.forEach(url => URL.revokeObjectURL(url)); state.photoUrls = []; }

// Fotokarte: Antippen des Bildes öffnet das Vollbild, Ziehen am Bild sortiert (siehe bindPhotoDrag),
// Löschen sitzt als Symbol oben rechts.
function renderPhotos() {
    revokePhotoUrls();
    const photos = state.current?.fotos || [];
    $('#photos-empty').hidden = photos.length > 0;
    $('#photos-grid').innerHTML = photos.map((photo, index) => {
        const url = URL.createObjectURL(photo.blob); state.photoUrls.push(url);
        const label = `Foto ${index + 1}`;
        return `<figure class="photo-card" data-id="${photo.id}"><button type="button" class="photo-card__view" data-photo-view="${index}" data-id="${photo.id}" aria-label="${label} im Vollbild öffnen, mit Pfeiltasten sortieren"><img src="${url}" alt="${label}"></button><button type="button" class="icon-button photo-card__delete" data-photo-action="delete" data-id="${photo.id}" aria-label="${label} löschen" title="Löschen">${ICON_DELETE}</button></figure>`;
    }).join('');
    if ($('#photo-viewer').open) showViewerPhoto(Math.min(state.viewerIndex, photos.length - 1));
}

// Vollbild: Wischen, Pfeiltasten und Buttons blättern.
function openPhotoViewer(index) {
    if (!state.current?.fotos.length) return;
    $('#photo-viewer').showModal();
    showViewerPhoto(index);
}

function showViewerPhoto(index) {
    const photos = state.current?.fotos || [];
    if (!photos.length) { $('#photo-viewer').close(); return; }
    state.viewerIndex = (index + photos.length) % photos.length;
    $('#photo-viewer-image').src = state.photoUrls[state.viewerIndex];
    $('#photo-viewer-image').alt = `Foto ${state.viewerIndex + 1}`;
    $('#photo-viewer-count').textContent = `Foto ${state.viewerIndex + 1} von ${photos.length}`;
    $$('.photo-viewer__nav').forEach(button => { button.hidden = photos.length < 2; });
}

function bindPhotoViewer() {
    const stage = $('.photo-viewer__stage');
    let start = null;
    stage.addEventListener('pointerdown', event => { start = event.target.closest('button') ? null : { x: event.clientX, y: event.clientY }; });
    stage.addEventListener('pointercancel', () => { start = null; });
    stage.addEventListener('pointerup', event => {
        if (!start) return;
        const dx = event.clientX - start.x, dy = event.clientY - start.y;
        start = null;
        if (Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy)) showViewerPhoto(state.viewerIndex + (dx < 0 ? 1 : -1));
    });
    $('#photo-viewer').addEventListener('keydown', event => {
        if (event.key === 'ArrowRight') showViewerPhoto(state.viewerIndex + 1);
        if (event.key === 'ArrowLeft') showViewerPhoto(state.viewerIndex - 1);
    });
    $('#photo-viewer').addEventListener('close', () => { $('#photo-viewer-image').removeAttribute('src'); });
}

// Sortieren per Ziehen am Bild. Pointer-Events statt HTML-Drag-and-Drop, das auf Touch-Geräten nicht greift.
// Maus und Stift ziehen ab 8 px Bewegung; Touch erst nach kurzem Gedrückthalten, damit Wischen weiter scrollt.
// Die Karte wandert im DOM mit, beim Loslassen übernimmt state.current.fotos die neue Reihenfolge.
const PHOTO_HOLD_MS = 350;

function bindPhotoDrag() {
    const grid = $('#photos-grid');
    let press = null;
    let drag = null;
    let suppressClick = false;
    const begin = () => {
        drag = { card: press.card, pointerId: press.pointerId, order: [...grid.children].map(card => card.dataset.id).join() };
        try { press.view.setPointerCapture(press.pointerId); } catch { /* ohne Capture weiter */ }
        drag.card.classList.add('is-dragging');
        navigator.vibrate?.(15);
    };
    grid.addEventListener('pointerdown', event => {
        const view = event.target.closest('.photo-card__view');
        if (!view || event.button > 0) return;
        press = { view, card: view.closest('.photo-card'), pointerId: event.pointerId, x: event.clientX, y: event.clientY, touch: event.pointerType === 'touch' };
        if (press.touch) press.timer = setTimeout(begin, PHOTO_HOLD_MS);
    });
    grid.addEventListener('pointermove', event => {
        if (!press || event.pointerId !== press.pointerId) return;
        if (!drag) {
            const distance = Math.hypot(event.clientX - press.x, event.clientY - press.y);
            if (press.touch) { if (distance > 10) { clearTimeout(press.timer); press = null; } return; }
            if (distance < 8) return;
            begin();
        }
        // Am Rand des Schrittbereichs mitscrollen, damit auch weit entfernte Plätze erreichbar sind.
        const viewport = $('#step-viewport').getBoundingClientRect();
        if (event.clientY < viewport.top + 40) $('#step-viewport').scrollBy(0, -12);
        if (event.clientY > viewport.bottom - 40) $('#step-viewport').scrollBy(0, 12);
        const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('.photo-card');
        if (!target || target === drag.card || target.parentElement !== grid) return;
        const cards = [...grid.children];
        grid.insertBefore(drag.card, cards.indexOf(target) > cards.indexOf(drag.card) ? target.nextSibling : target);
    });
    const finish = event => {
        if (!press || event.pointerId !== press.pointerId) return;
        clearTimeout(press.timer);
        press = null;
        if (!drag) return;
        const ids = [...grid.children].map(card => card.dataset.id);
        const changed = ids.join() !== drag.order;
        drag.card.classList.remove('is-dragging');
        drag = null;
        // Der click nach dem Loslassen soll nicht das Vollbild öffnen.
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 0);
        if (!changed) return;
        state.current.fotos.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
        state.current.fotos.forEach((photo, index) => { photo.order = index; });
        renderPhotos(); markEdited();
    };
    grid.addEventListener('pointerup', finish);
    grid.addEventListener('pointercancel', finish);
    // Während des Ziehens darf der Browser nicht scrollen; nach dem Gedrückthalten auch kein Bildmenü zeigen.
    grid.addEventListener('touchmove', event => { if (drag) event.preventDefault(); }, { passive: false });
    grid.addEventListener('contextmenu', event => { if (event.target.closest('.photo-card__view')) event.preventDefault(); });
    grid.addEventListener('click', event => { if (suppressClick) { event.preventDefault(); event.stopPropagation(); } }, true);
    grid.addEventListener('keydown', event => {
        const view = event.target.closest('.photo-card__view');
        const direction = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
        if (!view || !direction) return;
        event.preventDefault();
        movePhoto(view.dataset.id, direction);
        $(`#photos-grid .photo-card__view[data-id="${view.dataset.id}"]`)?.focus();
    });
}

// Erfasste Formularwerte eines Schritts als [Beschriftung, Anzeigetext]. Beschriftung und Optionstext
// kommen aus dem Formular selbst, damit die Zusammenfassung nie von den Feldern abweicht.
function stepFieldValues(stepNumber) {
    return $$(`.form-step[data-step="${stepNumber}"] [data-field]`).map(element => {
        const value = String(getPath(state.current, element.dataset.field) ?? '').trim();
        if (!value) return null;
        const label = element.closest('.segmented-field')?.querySelector('legend')?.textContent || element.closest('label')?.querySelector('span')?.textContent || '';
        const text = element.tagName === 'SELECT' ? element.selectedOptions[0]?.textContent || value : element.type === 'date' ? dateDisplay(value) : value;
        return [label, text];
    }).filter(Boolean);
}

function reviewList(rows) {
    return `<dl class="review-list">${rows.map(([label, text]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(text)}</dd>`).join('')}</dl>`;
}

function reviewStepBody(step) {
    const record = state.current;
    const fields = stepFieldValues(step.number);
    const parts = [];
    if (step.id === 'leitungen' && record.leitungen.length) {
        parts.push(`<ul class="review-lines">${record.leitungen.map(line => `<li><strong>${escapeHtml(line.nr || '–')}</strong> ${escapeHtml([line.richtung, line.tiefe && `${line.tiefe} m`, line.profil, line.material, line.nennweite && `NW ${line.nennweite}`, line.funktion].filter(Boolean).join(' · ') || 'Ohne Angaben')}</li>`).join('')}</ul>`);
    }
    if (step.id === 'zustand') {
        const groups = record.zustandspruefung?.gruppen || {};
        const rows = ZUSTAND_GRUPPEN.filter(([key]) => groups[key]?.length).map(([key, label]) => [label, groups[key].map(option => OPTION_LABELS[option] || option).join(', ')]);
        if (record.zustandspruefung?.schadenstufe) rows.push(['Schadenstufe', record.zustandspruefung.schadenstufe]);
        if (rows.length) parts.push(reviewList(rows));
    }
    if (fields.length) parts.push(reviewList(fields));
    if (step.id === 'skizze' && state.sketch.strokes.length) parts.push(`<div class="review-media"><img src="${state.sketch.canvas.toDataURL('image/png')}" alt="Skizze"></div>`);
    if (step.id === 'fotos' && record.fotos.length) {
        const shown = state.photoUrls.slice(0, 5).map((url, index) => `<img src="${url}" alt="Foto ${index + 1}">`).join('');
        const more = record.fotos.length - Math.min(5, state.photoUrls.length);
        parts.push(`<div class="review-media">${shown}${more > 0 ? `<span>+${more}</span>` : ''}</div>`);
    }
    return parts.join('') || '<p class="review-empty">Nichts erfasst.</p>';
}

function renderReview() {
    if (!state.current) return;
    const steps = activeSteps().filter(step => step.id !== 'kontrolle');
    const stepForField = field => steps.find(step => field.startsWith(`${step.id}.`));
    const hints = validationHints(state.current, state.records);
    $('#review-meta').textContent = `${STATUS_LABELS[state.current.status]} · zuletzt gespeichert ${formatDateTime(state.current.updatedAt)} · ${steps.length - 1} von 6 Bereichen aktiv`;
    $('#review-hints').innerHTML = hints.length ? hints.map(hint => {
        const step = stepForField(hint.field);
        return `<div class="review-hint"><span>${escapeHtml(hint.text)}</span>${step ? `<button type="button" class="button button--ghost" data-go-step="${step.number}">Zu «${escapeHtml(step.title)}»</button>` : ''}</div>`;
    }).join('') : '<div class="review-hint review-hint--ok">Keine Prüfhinweise.</div>';
    $('#review-content').innerHTML = steps.map(step => `<section class="review-card" aria-label="${escapeHtml(step.title)}"><div class="review-card__head"><h3>${escapeHtml(step.title)}</h3><button type="button" class="button button--ghost" data-go-step="${step.number}">Bearbeiten</button></div>${reviewStepBody(step)}</section>`).join('');
}

function openLineDialog(line = null) {
    $('#line-dialog-title').textContent = line ? 'Leitung bearbeiten' : 'Leitung erfassen';
    $('#line-id').value = line?.id || '';
    ['richtung', 'tiefe', 'profil', 'material', 'nennweite', 'funktion', 'art', 'betrieb', 'hydraulik', 'notiz'].forEach(key => { $(`#line-${key}`).value = line?.[key] || ''; });
    syncSegmented();
    $('#line-dialog').showModal();
}

function saveLine() {
    const id = $('#line-id').value || createId();
    const line = { id };
    ['richtung', 'tiefe', 'profil', 'material', 'nennweite', 'funktion', 'art', 'betrieb', 'hydraulik', 'notiz'].forEach(key => { line[key] = $(`#line-${key}`).value.trim(); });
    const index = state.current.leitungen.findIndex(item => item.id === id);
    if (index >= 0) state.current.leitungen[index] = line; else state.current.leitungen.push(line);
    state.current.leitungen = numberLines(state.current.leitungen);
    $('#line-dialog').close();
    renderLines();
    markEdited();
}

function deleteLine(id) {
    const nr = state.current.leitungen.find(line => line.id === id)?.nr;
    removeWithUndo('leitungen', id, `Leitung ${nr || 'ohne Richtung'} gelöscht.`, () => {
        state.current.leitungen = numberLines(state.current.leitungen);
        renderLines(); markEdited();
    });
}

function deletePhoto(id) {
    const position = state.current.fotos.findIndex(photo => photo.id === id) + 1;
    removeWithUndo('fotos', id, `Foto ${position} gelöscht.`, () => {
        state.current.fotos.forEach((photo, index) => { photo.order = index; });
        renderPhotos(); markEdited();
    });
}

async function addPhotoFiles(files) {
    const images = [...files].filter(file => file.type.startsWith('image/'));
    if (!images.length) { toast('Keine unterstützten Bilddateien ausgewählt.'); return; }
    for (const file of images) state.current.fotos.push({ id: createId(), name: file.name || `foto_${state.current.fotos.length + 1}`, type: file.type, order: state.current.fotos.length, blob: file });
    renderPhotos(); markEdited();
}

function movePhoto(id, direction) {
    const index = state.current.fotos.findIndex(photo => photo.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= state.current.fotos.length) return;
    [state.current.fotos[index], state.current.fotos[target]] = [state.current.fotos[target], state.current.fotos[index]];
    state.current.fotos.forEach((photo, itemIndex) => { photo.order = itemIndex; });
    renderPhotos(); markEdited();
}

// Ohne Auflösungsvorgabe liefern viele Android-Geräte nur 640×480. ideal statt min: Kameras mit
// weniger Auflösung starten trotzdem, mit ihrer höchsten möglichen.
const CAMERA_CONSTRAINTS = { video: { facingMode: { ideal: 'environment' }, width: { ideal: 4096 }, height: { ideal: 3072 } }, audio: false };

// iPadOS meldet sich wie ein Mac, unterscheidet sich aber durch Touchpunkte.
const isMobileDevice = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

function useSystemCamera() {
    return CAMERA_MODE === 'system' || (CAMERA_MODE === 'mobile-system' && isMobileDevice());
}

async function openCamera() {
    if (useSystemCamera()) { $('#camera-fallback').click(); return; }
    // getUserMedia gibt es nur in sicheren Kontexten (HTTPS, localhost); über http im LAN bleibt die Kamera-App des Systems.
    if (!navigator.mediaDevices?.getUserMedia) {
        if (window.isSecureContext === false) toast('Direkte Kamera nur über HTTPS – die Kamera-App des Geräts wird geöffnet.');
        $('#camera-fallback').click();
        return;
    }
    try {
        state.cameraStream = await navigator.mediaDevices.getUserMedia(CAMERA_CONSTRAINTS);
        $('#camera-video').srcObject = state.cameraStream;
        $('#camera-dialog').showModal();
    } catch (error) {
        console.warn('Kamera nicht direkt verfügbar:', error);
        $('#camera-fallback').click();
    }
}

// Der Kamera-Dialog sammelt eine Serie: Jede Aufnahme landet in der Leiste unten, erst «n Fotos einfügen»
// übernimmt sie in den Schacht. Schliessen ohne Einfügen verwirft die Serie.
function closeCamera() {
    state.cameraStream?.getTracks().forEach(track => track.stop());
    state.cameraStream = null;
    state.cameraShots.forEach(shot => URL.revokeObjectURL(shot.url));
    state.cameraShots = [];
    renderCameraShots();
    $('#camera-video').srcObject = null;
    if ($('#camera-dialog').open) $('#camera-dialog').close();
}

function renderCameraShots() {
    const shots = state.cameraShots;
    $('#camera-shots').hidden = shots.length === 0;
    $('#camera-shots').innerHTML = shots.map((shot, index) => `<button type="button" class="camera-shot" data-camera-shot="${index}" aria-label="Foto ${index + 1} verwerfen" title="Verwerfen"><img src="${shot.url}" alt=""></button>`).join('');
    $('#camera-done').disabled = shots.length === 0;
    $('#camera-done').textContent = shots.length ? `${shots.length} ${shots.length === 1 ? 'Foto' : 'Fotos'} einfügen` : 'Einfügen';
}

async function cancelCamera() {
    const count = state.cameraShots.length;
    if (count && !await askConfirmation({ title: 'Aufnahmen verwerfen', message: `${count} ${count === 1 ? 'Foto wird' : 'Fotos werden'} nicht eingefügt.`, confirmLabel: 'Verwerfen' })) return;
    closeCamera();
}

async function finishCamera() {
    const files = state.cameraShots.map(shot => shot.file);
    closeCamera();
    if (files.length) await addPhotoFiles(files);
}

async function capturePhoto() {
    const track = state.cameraStream?.getVideoTracks()[0];
    if (!track || state.capturing) return;
    // takePhoto braucht auf Android bis zu einer Sekunde; ein zweites Auslösen in dieser Zeit wird ignoriert.
    state.capturing = true;
    $('#camera-shutter').disabled = true;
    $('#camera-flash').classList.remove('is-flashing');
    void $('#camera-flash').offsetWidth;
    $('#camera-flash').classList.add('is-flashing');
    try { await takeCameraShot(track); } finally { state.capturing = false; $('#camera-shutter').disabled = false; }
}

async function takeCameraShot(track) {
    let blob;
    if ('ImageCapture' in window) {
        try { blob = await new ImageCapture(track).takePhoto(); } catch (error) { console.warn('ImageCapture-Fallback:', error); }
    }
    if (!blob) {
        const video = $('#camera-video');
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth; canvas.height = video.videoHeight;
        canvas.getContext('2d').drawImage(video, 0, 0);
        blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .95));
    }
    if (!blob || !state.cameraStream) return;
    const file = new File([blob], `kamera_${Date.now()}.${blob.type.includes('png') ? 'png' : 'jpg'}`, { type: blob.type });
    state.cameraShots.push({ file, url: URL.createObjectURL(file) });
    renderCameraShots();
}

async function importNextRecord(raw, { projectId = raw?.projectId, preserveId = false } = {}) {
    const copy = structuredClone(raw);
    copy.id = preserveId && copy.id ? copy.id : createId();
    copy.projectId = projectId;
    if (!preserveId) { copy.status = STATUS.EDITING; copy.lastExportedAt = null; }
    if (typeof copy.skizze?.image === 'string') copy.skizze.image = dataUrlToBlob(copy.skizze.image);
    copy.fotos = (copy.fotos || []).map((photo, index) => {
        const blob = photo.blob instanceof Blob ? photo.blob : dataUrlToBlob(photo.data);
        return blob ? { id: preserveId && photo.id ? photo.id : createId(), name: photo.name || `foto_${index + 1}`, type: photo.type || blob.type, order: index, blob } : null;
    }).filter(Boolean);
    return normaliseRecord(copy);
}

async function importJson(file) {
    if (!file) return;
    clearError();
    const payload = JSON.parse(await file.text());
    const projectAware = payload?.app === 'schachtprotokoll-next' && Number(payload.schema_version) >= 2 && Array.isArray(payload.projects);
    if (projectAware) {
        const projects = payload.projects.map(normaliseProject);
        const records = await Promise.all((payload.records || []).map(raw => importNextRecord(raw, { preserveId: true })));
        if (!projects.length) throw new Error('Die Datei enthält keine Projekte.');
        const importedIds = new Set(projects.map(project => project.id));
        if (records.some(record => !record.projectId || (!importedIds.has(record.projectId) && !state.projects.some(project => project.id === record.projectId)))) {
            throw new Error('Mindestens ein Schacht verweist auf ein nicht vorhandenes Projekt.');
        }
        const projectPool = [...state.projects.filter(existing => !importedIds.has(existing.id)), ...projects];
        const projectHints = projects.flatMap(project => validationHintsProject(project, projectPool, state.projectTrash));
        if (projectHints.length) throw new Error(projectHints.map(hint => hint.text).join(' '));
        const importedRecordIds = new Set(records.map(record => record.id));
        const mergedRecords = [...state.records.filter(record => !importedRecordIds.has(record.id)), ...records];
        for (const record of records) {
            const number = String(record.allgemein?.nummer || '').trim().toLocaleLowerCase('de-CH');
            if (!number) continue;
            if (mergedRecords.some(other => other.id !== record.id && other.projectId === record.projectId && String(other.allgemein?.nummer || '').trim().toLocaleLowerCase('de-CH') === number)) {
                throw new Error(`Doppelte Schacht-Nummer im Import: ${record.allgemein.nummer}.`);
            }
        }
        await importProjectData(projects, records);
        if (projects.length === 1) await openProject(projects[0].id);
        else { await refreshData(); renderProjects(); view('projects'); }
        toast(`${projects.length} ${projects.length === 1 ? 'Projekt' : 'Projekte'} und ${records.length} ${records.length === 1 ? 'Schacht' : 'Schächte'} wiederhergestellt.`);
        return;
    }
    // Ältere Dateien kennen keine Projekte: Sie werden in ein neues Projekt mit dem Dateinamen importiert.
    const legacyBackup = Array.isArray(payload) || Array.isArray(payload?.records) || ['nummer', 'gemeinde', 'strasse', 'aufnahmedatum'].some(key => key in Object(payload));
    if (payload?.app !== 'schachtprotokoll-next' && !legacyBackup) throw new Error('Die Datei ist kein Schachtprotokoll-Backup.');
    const project = newProject({ name: file.name.replace(/\.json$/i, '').trim() || `Import ${dateStamp()}` });
    let records;
    if (payload?.app === 'schachtprotokoll-next') records = await Promise.all((payload.records || []).map(raw => importNextRecord(raw, { projectId: project.id })));
    else records = legacyPayloadRecords(payload).map(raw => migrateLegacyRecord(raw, { projectId: project.id }));
    if (!records.length) throw new Error('Die Datei enthält keine Datensätze.');
    await importProjectData([project], records);
    await openProject(project.id);
    toast(`${records.length} ${records.length === 1 ? 'Schacht' : 'Schächte'} in das neue Projekt «${project.name}» importiert. Altkoordinaten wurden verworfen.`);
}

// Exporte aus der Übersicht betreffen die Auswahl, ohne Auswahl das ganze Projekt.
function exportRecords(mode) {
    if (mode.startsWith('current-')) return state.current ? [state.current] : [];
    if (mode === 'backup-zip') return projectRecords();
    return state.selected.size ? state.records.filter(record => state.selected.has(record.id)) : projectRecords();
}

function openExportDialog() {
    const count = exportRecords('').length;
    $('#export-scope').textContent = `${state.selected.size ? 'Auswahl' : 'Ganzes Projekt'} · ${count} ${count === 1 ? 'Schacht' : 'Schächte'}`;
    $('#export-dialog').showModal();
}

async function markExported(records) {
    const timestamp = new Date().toISOString();
    const ids = new Set(records.map(record => record.id));
    const updated = state.records.filter(record => ids.has(record.id)).map(record => ({ ...record, status: STATUS.EXPORTED, lastExportedAt: timestamp, updatedAt: timestamp }));
    await recordsPutMany(updated);
    state.records = state.records.map(record => updated.find(item => item.id === record.id) || record);
    if (state.current && ids.has(state.current.id)) {
        state.current.status = STATUS.EXPORTED; state.current.lastExportedAt = timestamp; state.current.updatedAt = timestamp;
        $('#record-status').value = STATUS.EXPORTED;
    }
}

async function previewPdf(records) {
    const blob = await pdfBlob(state.currentProject, records);
    if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
    state.previewBlob = blob;
    state.previewFilename = projectFilename(state.currentProject, 'Schachtprotokolle', 'pdf');
    state.previewUrl = URL.createObjectURL(blob);
    // ?pdfjs erzwingt die Canvas-Vorschau zum Prüfen am Desktop.
    const inline = navigator.pdfViewerEnabled !== false && !new URLSearchParams(location.search).has('pdfjs');
    $('#pdf-frame').hidden = !inline;
    $('#pdf-pages').hidden = inline;
    $('#pdf-dialog').showModal();
    if (inline) { $('#pdf-frame').src = state.previewUrl; return; }
    $('#pdf-pages').textContent = 'Vorschau wird erstellt …';
    const { renderPdfPages } = await import('./pdf-preview.js');
    await renderPdfPages(blob, $('#pdf-pages'));
}

function closePdfPreview() {
    if ($('#pdf-dialog').open) $('#pdf-dialog').close();
    $('#pdf-frame').src = 'about:blank';
    $('#pdf-pages').replaceChildren();
    if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
    state.previewUrl = null;
}

async function runExport(mode) {
    clearError();
    if ($('#export-dialog').open) $('#export-dialog').close();
    await saveCurrent();
    const records = exportRecords(mode);
    if (!records.length) { toast('Keine Schächte für den Export ausgewählt.'); return; }
    if (mode.includes('preview')) { await previewPdf(records); return; }
    let blob, filename;
    if (mode === 'current-pdf') { blob = await pdfBlob(state.currentProject, records); filename = recordFilename(records[0], 'pdf', state.currentProject); }
    else if (mode === 'pdf-combined') { blob = await pdfBlob(state.currentProject, records); filename = projectFilename(state.currentProject, `Schachtprotokolle_${dateStamp()}`, 'pdf'); }
    else if (mode === 'pdf-separate') { blob = await separatePdfZipBlob(state.currentProject, records); filename = projectFilename(state.currentProject, `PDF_einzeln_${dateStamp()}`, 'zip'); }
    else if (mode === 'xlsx') { blob = xlsxBlob(state.currentProject, records); filename = projectFilename(state.currentProject, `Schachtübersicht_${dateStamp()}`, 'xlsx'); }
    else if (mode === 'json') { blob = await jsonBlob(state.currentProject, records, true); filename = projectFilename(state.currentProject, `Backup_${dateStamp()}`, 'json'); }
    else if (mode === 'zip' || mode === 'backup-zip') { blob = await completeZipBlob(state.currentProject, records); filename = projectFilename(state.currentProject, `Komplett_${dateStamp()}`, 'zip'); }
    else return;
    downloadBlob(blob, filename);
    await markExported(records);
    // Nur ein vollständiges Projekt-Backup (ZIP oder JSON, nicht eine Auswahl) setzt die Erinnerung zurück.
    if (['zip', 'backup-zip', 'json'].includes(mode) && records.length === projectRecords().length) {
        state.backups = { ...state.backups, [state.currentProject.id]: new Date().toISOString() };
        await settingSet('backups', state.backups);
    }
    renderOverview(); renderForm();
    toast(`${records.length} ${records.length === 1 ? 'Schacht' : 'Schächte'} exportiert.`);
}

async function deleteRecord(id) {
    const record = state.records.find(item => item.id === id);
    if (!record || !await askConfirmation({ title: 'Schacht löschen', message: `Schacht ${record.allgemein?.nummer || 'ohne Nummer'} in den Papierkorb verschieben?`, confirmLabel: 'In Papierkorb verschieben' })) return;
    await moveRecordToTrash(id);
    state.selected.delete(id);
    if (state.current?.id === id) state.current = null;
    await refreshData(); renderOverview(); toast('Schacht in den Papierkorb verschoben.');
}

async function restoreRecord(id) {
    const record = state.trash.find(item => item.id === id);
    const number = String(record?.allgemein?.nummer || '').trim().toLocaleLowerCase('de-CH');
    const duplicate = number && state.records.some(item => item.projectId === record?.projectId && String(item.allgemein?.nummer || '').trim().toLocaleLowerCase('de-CH') === number);
    if (duplicate) { showError(new Error('Die Schacht-Nummer ist im zugehörigen Projekt bereits vorhanden.')); return; }
    await restoreTrashRecord(id); await refreshData(); renderTrash(); toast('Schacht wiederhergestellt.');
}

async function purgeRecord(id) {
    if (!await askConfirmation({ title: 'Schacht endgültig löschen', message: 'Dieser Vorgang kann nicht rückgängig gemacht werden.', confirmLabel: 'Endgültig löschen' })) return;
    await trashDelete(id); await refreshData(); renderTrash(); toast('Schacht endgültig gelöscht.');
}

async function restoreProject(id) {
    await restoreTrashProject(id); await refreshData(); renderTrash(); toast('Projekt wiederhergestellt.');
}

async function purgeProject(id) {
    if (!await askConfirmation({ title: 'Projekt endgültig löschen', message: 'Projekt und zugehörige Schächte werden endgültig gelöscht. Dieser Vorgang kann nicht rückgängig gemacht werden.', confirmLabel: 'Endgültig löschen' })) return;
    await purgeTrashProject(id); await refreshData(); renderTrash(); toast('Projekt und zugehörige Schächte endgültig gelöscht.');
}

// Öffnen von Projekten, Schächten und Leitungen: Mit der Maus markiert ein Klick und ein Doppelklick
// öffnet; Touch und Stift öffnen mit einem Tippen, die Tastatur (Enter, detail 0) ebenfalls direkt.
let lastPointerType = '';

// Das Element mit data-open unter dem Ziel – ausser das Ziel ist ein eigenes Bedienelement darin
// (Checkbox, Aktions-Icon); data-open-trigger markiert den Button, der das Öffnen selbst auslöst.
function openTarget(target) {
    const item = target.closest('[data-open]');
    if (!item) return null;
    const control = target.closest('input, select, textarea, label, button, a');
    if (control && control !== item && item.contains(control) && !control.matches('[data-open-trigger]')) return null;
    return item;
}

function openItem(item) {
    const { open, id } = item.dataset;
    if (open === 'project') return openProject(id);
    if (open === 'record') return openRecord(id);
    if (open === 'line') return openLineDialog(state.current.leitungen.find(line => line.id === id));
}

function highlightItem(item) {
    item.parentElement.closest('.projects-grid, tbody')?.querySelectorAll('.is-highlighted').forEach(element => element.classList.remove('is-highlighted'));
    item.classList.add('is-highlighted');
}

// Kontrastmodus ist eine Geräteeinstellung (Sonne auf diesem Tablet), deshalb localStorage statt Datenbank;
// das Inline-Skript im <head> setzt ihn vor dem ersten Zeichnen.
const CONTRAST_KEY = 'schachtprotokoll.kontrast';

function renderContrast() {
    const high = document.documentElement.dataset.contrast === 'hoch';
    $$('[data-action="toggle-contrast"]').forEach(button => button.setAttribute('aria-pressed', String(high)));
}

function toggleContrast() {
    const high = document.documentElement.dataset.contrast !== 'hoch';
    if (high) document.documentElement.dataset.contrast = 'hoch'; else delete document.documentElement.dataset.contrast;
    try { localStorage.setItem(CONTRAST_KEY, high ? 'hoch' : 'normal'); } catch { /* gilt dann nur bis zum Neuladen */ }
    renderContrast();
}

// Tastaturkürzel für die Büroarbeit am Desktop. Einzeltasten wirken nur ausserhalb von Eingabefeldern und
// ohne offenen Dialog; Strg/⌘+S ersetzt überall den Speichern-Dialog des Browsers.
const isTyping = target => Boolean(target.closest?.('input, textarea, select, [contenteditable="true"]'));

async function saveNow() {
    if (!state.current) return;
    state.dirty = true;
    await saveCurrent();
    if (!state.dirty) toast('Gespeichert.');
}

function handleShortcut(event) {
    if (event.defaultPrevented || event.isComposing) return;
    const modifier = event.ctrlKey || event.metaKey;
    if (modifier && !event.altKey && event.key.toLowerCase() === 's') { event.preventDefault(); saveNow(); return; }
    if (modifier || event.altKey || document.querySelector('dialog[open]')) return;
    const typing = isTyping(event.target);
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
    if (event.key === '/' && search) { event.preventDefault(); $(search).focus(); return; }
    if (event.key.toLowerCase() === 'n') {
        if (state.view === 'overview') { event.preventDefault(); createRecord(); }
        if (state.view === 'projects') { event.preventDefault(); openProjectDialog(null, false); }
    }
}

function bindEvents() {
    document.addEventListener('keydown', handleShortcut);
    document.addEventListener('pointerdown', event => { lastPointerType = event.pointerType; }, true);
    document.addEventListener('dblclick', event => {
        const item = openTarget(event.target);
        if (item) { window.getSelection?.()?.removeAllRanges(); openItem(item); }
    });
    $('#confirm-form').addEventListener('submit', event => {
        event.preventDefault();
        resolveConfirmation(event.submitter?.value === 'confirm');
    });
    $('#confirm-dialog').addEventListener('cancel', event => {
        event.preventDefault();
        resolveConfirmation(false);
    });
    $('#camera-dialog').addEventListener('close', closeCamera);
    // Esc bzw. Zurück-Geste: Mit Aufnahmen in der Leiste erst nachfragen statt sie stillschweigend zu verwerfen.
    $('#camera-dialog').addEventListener('cancel', event => { if (state.cameraShots.length) { event.preventDefault(); cancelCamera(); } });
    document.addEventListener('click', async event => {
        // Ein Tap auf das bereits gewählte Segment hebt die Auswahl auf (wie «–» in der Auswahlliste).
        // Der click läuft vor change: Das select hält hier noch den bisherigen Wert.
        if (event.target.matches('input[data-segmented-option]')) {
            if (segmentedSelect(event.target).value === event.target.value) { event.target.checked = false; setSegmentedValue(event.target, ''); }
            return;
        }
        const action = event.target.closest('[data-action]')?.dataset.action;
        if (action === 'new-record') return createRecord();
        if (action === 'next-record') return createNextRecord();
        if (action === 'new-project') return openProjectDialog(null, false);
        if (action === 'show-projects') return navigateUp('#/', showProjects);
        if (action === 'show-overview') return navigateUp(routeFor('overview'), showOverview);
        if (action === 'show-trash') return showTrash();
        if (action === 'edit-current-project' && state.currentProject) return openProjectDialog(state.currentProject, false);
        if (action === 'import-json') return $('#import-input').click();
        if (action === 'open-export') return openExportDialog();
        if (action === 'close-export') return $('#export-dialog').close();
        if (action === 'reset-filters') return resetFilters();
        if (action === 'dismiss-error') return clearError();
        if (action === 'toast-action') return runToastAction();
        if (action === 'toggle-contrast') return toggleContrast();
        if (action === 'close-shortcuts') return $('#shortcuts-dialog').close();
        if (action === 'photo-prev') return showViewerPhoto(state.viewerIndex - 1);
        if (action === 'photo-next') return showViewerPhoto(state.viewerIndex + 1);
        if (action === 'close-photo-viewer') return $('#photo-viewer').close();
        if (action === 'persist-storage') return requestPersistentStorage({ announce: true });
        const statusChip = event.target.closest('[data-status-chip]');
        if (statusChip) { state.statusFilter = statusChip.dataset.statusChip; return renderOverview(); }
        if (action === 'toggle-filters') { $('#filter-panel').hidden = !$('#filter-panel').hidden; return renderFilterToggle(); }
        if (action === 'move-selected') return openMoveDialog([...state.selected]);
        if (action === 'close-project-dialog') { state.createAfterProjectSave = false; return $('#project-dialog').close(); }
        if (action === 'close-move-dialog') { state.moveIds = []; return $('#move-dialog').close(); }
        if (action === 'close-record-project-dialog') return $('#record-project-dialog').close();
        if (action === 'previous-step') return adjacentStep(-1);
        if (action === 'next-step') return adjacentStep(1);
        if (action === 'clear-selection') { state.selected.clear(); renderOverview(); return; }
        if (action === 'add-line') return openLineDialog();
        if (action === 'close-line-dialog') return $('#line-dialog').close();
        if (action === 'open-gallery') return $('#gallery-input').click();
        if (action === 'open-camera') return openCamera();
        if (action === 'close-camera') return cancelCamera();
        if (action === 'camera-done') return finishCamera();
        if (action === 'capture-photo') return capturePhoto();
        if (action === 'close-pdf-preview') return closePdfPreview();
        if (action === 'download-preview-pdf' && state.previewBlob) { downloadBlob(state.previewBlob, state.previewFilename || `Schachtprotokolle_${dateStamp()}.pdf`); return; }
        const step = event.target.closest('[data-go-step]')?.dataset.goStep;
        if (step) return goToStep(Number(step));
        const exportButton = event.target.closest('[data-export]');
        if (exportButton) return runExport(exportButton.dataset.export);
        const openable = openTarget(event.target);
        if (openable) {
            if (event.detail === 0 || lastPointerType !== 'mouse') return openItem(openable);
            return highlightItem(openable);
        }
        const recordButton = event.target.closest('[data-record-action]');
        if (recordButton?.dataset.recordAction === 'move') return openMoveDialog([recordButton.dataset.id]);
        if (recordButton?.dataset.recordAction === 'delete') return deleteRecord(recordButton.dataset.id);
        const projectButton = event.target.closest('[data-project-action]');
        if (projectButton?.dataset.projectAction === 'edit') return openProjectDialog(state.projects.find(project => project.id === projectButton.dataset.id), false);
        if (projectButton?.dataset.projectAction === 'delete') return deleteProject(projectButton.dataset.id);
        const trashButton = event.target.closest('[data-trash-action]');
        if (trashButton?.dataset.trashAction === 'restore') return restoreRecord(trashButton.dataset.id);
        if (trashButton?.dataset.trashAction === 'purge') return purgeRecord(trashButton.dataset.id);
        const projectTrashButton = event.target.closest('[data-project-trash-action]');
        if (projectTrashButton?.dataset.projectTrashAction === 'restore') return restoreProject(projectTrashButton.dataset.id);
        if (projectTrashButton?.dataset.projectTrashAction === 'purge') return purgeProject(projectTrashButton.dataset.id);
        const lineButton = event.target.closest('[data-line-action]');
        if (lineButton?.dataset.lineAction === 'edit') return openLineDialog(state.current.leitungen.find(line => line.id === lineButton.dataset.id));
        if (lineButton?.dataset.lineAction === 'delete') return deleteLine(lineButton.dataset.id);
        const photoButton = event.target.closest('[data-photo-action]');
        if (photoButton?.dataset.photoAction === 'delete') return deletePhoto(photoButton.dataset.id);
        const photoView = event.target.closest('[data-photo-view]');
        if (photoView) return openPhotoViewer(Number(photoView.dataset.photoView));
        const cameraShot = event.target.closest('[data-camera-shot]');
        if (cameraShot) {
            const [shot] = state.cameraShots.splice(Number(cameraShot.dataset.cameraShot), 1);
            if (shot) URL.revokeObjectURL(shot.url);
            return renderCameraShots();
        }
        const sketchTool = event.target.closest('[data-sketch-tool]');
        if (sketchTool) {
            $$('[data-sketch-tool]').forEach(button => { button.classList.toggle('is-active', button === sketchTool); button.setAttribute('aria-pressed', String(button === sketchTool)); });
            state.sketch.setTool(sketchTool.dataset.sketchTool, sketchTool.dataset.color); return;
        }
        const sketchAction = event.target.closest('[data-sketch-action]')?.dataset.sketchAction;
        if (sketchAction === 'undo') state.sketch.undo();
        if (sketchAction === 'redo') state.sketch.redo();
        if (sketchAction === 'clear' && await askConfirmation({ title: 'Skizze zurücksetzen', message: 'Die aktuelle Skizze wird gelöscht und neu begonnen.', confirmLabel: 'Skizze zurücksetzen' })) state.sketch.clear();
    });

    document.addEventListener('input', event => {
        if (!state.current || !event.target.matches('[data-field]')) return;
        setPath(state.current, event.target.dataset.field, event.target.value);
        if (event.target.dataset.field === 'allgemein.nummer') updateNumberHint();
        renderForm(); markEdited();
    });

    document.addEventListener('change', async event => {
        if (event.target.matches('[data-segmented-option]')) { if (event.target.checked) setSegmentedValue(event.target, event.target.value); return; }
        if (event.target === $('#step-picker')) { await goToStep(Number(event.target.value)); return; }
        if (event.target.matches('[data-field]') && state.current) {
            setPath(state.current, event.target.dataset.field, event.target.value); renderForm(); markEdited(); return;
        }
        if (event.target === $('#record-status') && state.current) { state.current.status = event.target.value; state.dirty = true; await saveCurrent(); renderForm(); return; }
        if (event.target.matches('[data-section-toggle]') && state.current) {
            state.current.enabledSections[event.target.dataset.sectionToggle] = event.target.checked;
            if (!activeSteps().some(step => step.number === state.currentStep)) state.currentStep = 1;
            markEdited(); renderStepNavigation(); return;
        }
        if (event.target.matches('[data-condition-group]') && state.current) {
            const group = event.target.dataset.conditionGroup;
            const checked = $$(`[data-condition-group="${group}"]:checked`).map(input => input.value);
            if (event.target.checked && event.target.value === 'keine_mangel') $$(`[data-condition-group="${group}"]`).forEach(input => { if (input.value !== 'keine_mangel') input.checked = false; });
            if (event.target.checked && event.target.value !== 'keine_mangel') $$(`[data-condition-group="${group}"][value="keine_mangel"]`).forEach(input => { input.checked = false; });
            state.current.zustandspruefung.gruppen[group] = $$(`[data-condition-group="${group}"]:checked`).map(input => input.value);
            markEdited(); return;
        }
        if (event.target.matches('input[name="damage-level"]') && state.current) { state.current.zustandspruefung.schadenstufe = event.target.value; markEdited(); return; }
        if (event.target === $('#sketch-grid')) { state.sketch.setGrid(event.target.checked); return; }
        if (event.target === $('#gallery-input')) { await addPhotoFiles(event.target.files); event.target.value = ''; return; }
        // Die Kamera-App liefert ein Foto pro Aufruf; «Weiteres Foto» öffnet sie direkt wieder.
        if (event.target === $('#camera-fallback')) {
            const before = state.current.fotos.length;
            if (event.target.files.length) await addPhotoFiles(event.target.files);
            event.target.value = '';
            if (state.current.fotos.length > before) toast(`Foto ${state.current.fotos.length} eingefügt.`, { action: { label: 'Weiteres Foto', run: () => $('#camera-fallback').click() } });
            return;
        }
        if (event.target.matches('[data-select-id]')) { event.target.checked ? state.selected.add(event.target.dataset.selectId) : state.selected.delete(event.target.dataset.selectId); renderSelectionBar(); return; }
        if (event.target === $('#select-all')) { state.filteredRecords.forEach(record => event.target.checked ? state.selected.add(record.id) : state.selected.delete(record.id)); renderOverview(); return; }
        if (FILTER_SELECTS.some(selector => event.target.matches(selector))) renderOverview();
        if (event.target === $('#list-sort')) { await settingSet('listSort', event.target.value); renderOverview(); }
        if (event.target === $('#import-input')) { const file = event.target.files[0]; event.target.value = ''; await importJson(file); }
    });

    $('#filter-search').addEventListener('input', renderOverview);
    $('#project-search').addEventListener('input', renderProjects);
    $('#line-form').addEventListener('submit', event => { event.preventDefault(); saveLine(); });
    $('#project-form').addEventListener('submit', event => { event.preventDefault(); saveProjectForm(); });
    $('#move-form').addEventListener('submit', event => { event.preventDefault(); submitMove(); });
    $('#record-project-form').addEventListener('submit', event => { event.preventDefault(); submitRecordProject(); });

    const stepViewport = $('#step-viewport');
    let swipeStart = null;
    stepViewport.addEventListener('pointerdown', event => {
        swipeStart = null;
        if (event.target.closest('input, select, textarea, button, canvas, table, dialog')) return;
        swipeStart = { x: event.clientX, y: event.clientY };
    });
    // Übernimmt der Browser die Geste (Scrollen im Viewport), kommt pointercancel statt pointerup –
    // ein stehengebliebener Startpunkt würde sonst beim nächsten Tippen eine Wischgeste vortäuschen.
    stepViewport.addEventListener('pointercancel', () => { swipeStart = null; });
    stepViewport.addEventListener('pointerup', event => {
        if (!swipeStart) return;
        const dx = event.clientX - swipeStart.x, dy = event.clientY - swipeStart.y;
        swipeStart = null;
        if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
        adjacentStep(dx < 0 ? 1 : -1);
    });

    bindViewportReset();
    bindPhotoViewer();
    bindPhotoDrag();
    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
    window.addEventListener('beforeunload', event => { if (state.dirty) { event.preventDefault(); event.returnValue = ''; } });
    // Fehler aus Listenern landen hier: synchrone Würfe als error, verworfene Rückgabewerte
    // async-Aktionen als unhandledrejection. Beides zeigt der Banner, ohne Hülle pro Listener.
    window.addEventListener('error', event => showError(event.error || event.message));
    window.addEventListener('unhandledrejection', event => { event.preventDefault(); showError(event.reason); });
}

function updateOnlineStatus() { $('#offline-banner').hidden = navigator.onLine; }

// iPad/iOS Safari verschiebt bei eingeblendeter Bildschirmtastatur das Fenster, um ein Feld
// freizulegen – auch wenn html/body nicht scrollen. Nach dem Schliessen der Tastatur kann die
// Seite versetzt stehen bleiben (leerer Streifen unten, Fusszeile abgeschnitten). Nur im festen
// Layout (html overflow:hidden) zurücksetzen; im Telefon-Layout scrollt das Dokument regulär.
// Android Chrome verkleinert mit interactive-widget=resizes-content stattdessen das Layout; das
// fokussierte Feld kann dann unter dem neuen unteren Rand liegen und wird in die Mitte geholt.
function bindViewportReset() {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const revealFocus = () => {
        const field = document.activeElement;
        if (!field?.matches?.('input, select, textarea') || !field.closest('.view-scroll, dialog')) return;
        const { top, bottom } = field.getBoundingClientRect();
        if (top < 0 || bottom > viewport.height) field.scrollIntoView({ block: 'center', behavior: 'smooth' });
    };
    viewport.addEventListener('resize', () => {
        revealFocus();
        const keyboardClosed = viewport.height + 1 >= window.innerHeight;
        if (keyboardClosed && window.scrollY !== 0 && getComputedStyle(document.documentElement).overflow === 'hidden') window.scrollTo(0, 0);
    });
    // Die Tastatur erscheint erst nach dem Fokus; ein zweiter Blick nach dem Umbau des Layouts.
    document.addEventListener('focusin', () => setTimeout(revealFocus, 300));
}

async function registerServiceWorker() {
    // Unter «astro dev» kein Service Worker: Er würde den Entwicklungsstand cachen und es gibt keinen Build-Manifest.
    if (!('serviceWorker' in navigator) || location.protocol === 'file:' || import.meta.env?.DEV) return;
    try {
        // Entwicklung ohne Cache: index.html?nosw entfernt eine bestehende Registrierung,
        // damit kein veralteter Cache-Stand weiter ausgeliefert wird.
        if (new URLSearchParams(location.search).has('nosw')) {
            const registrations = await navigator.serviceWorker.getRegistrations();
            await Promise.all(registrations.map(registration => registration.unregister()));
            return;
        }
        // hadController: bei der Erstinstallation löst clients.claim() ebenfalls controllerchange aus – kein Reload.
        const hadController = Boolean(navigator.serviceWorker.controller);
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (hadController && !state.dirty && !state.current) location.reload();
        });
        await navigator.serviceWorker.register('./service-worker.js');
    } catch (error) { console.warn('Service Worker konnte nicht registriert werden:', error); }
}

async function init() {
    try {
        await openDatabase();
        const removed = await cleanupTrash();
        await refreshData();
        $('#list-sort').value = await settingGet('listSort', 'updatedAt-desc');
        state.backups = await settingGet('backups', {});
        state.sketch = new SketchPad($('#sketch-canvas'), markEdited);
        state.sketch.fitInto($('#sketch-stage'));
        bindEvents();
        updateOnlineStatus();
        renderContrast();
        $('#insecure-banner').hidden = window.isSecureContext !== false;
        renderProjects();
        await applyRoute();
        window.addEventListener('popstate', () => applyRoute());
        renderStorageStatus();
        registerServiceWorker();
        if (removed) toast(`${removed} abgelaufene ${removed === 1 ? 'Papierkorb-Eintrag' : 'Papierkorb-Einträge'} endgültig gelöscht.`);
        console.info(`Schachtprotokoll Next ${APP_VERSION} bereit.`);
    } catch (error) { showError(error); }
    // Signal für Tests und Werkzeuge: init ist durch – Oberfläche bedienbar oder Fehlerbanner sichtbar.
    finally { document.documentElement.dataset.appReady = 'true'; }
}

init();
