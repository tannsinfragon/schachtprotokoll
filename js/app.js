import { APP_VERSION, OPTION_LABELS, SECTION_DEFAULTS, STATUS, STATUS_LABELS, STEPS, TRASH_RETENTION_DAYS, ZUSTAND_GRUPPEN } from './config.js';
import {
    cleanupTrash, importProjectData, moveProjectToTrash, moveRecordsToProject, moveRecordToTrash, openDatabase,
    projectPut, projectsAll, projectTrashAll, purgeTrashProject, recordPut, recordsAll, recordsPutMany,
    restoreTrashProject, restoreTrashRecord, settingGet, settingSet, trashAll, trashDelete
} from './db.js';
import {
    dataUrlToBlob, legacyPayloadRecords, migrateLegacyRecord, newProject, newRecord, nextShaftNumber,
    normaliseProject, normaliseRecord, suggestionsFromRecord, validationHints, validationHintsProject
} from './model.js';
import { SketchPad } from './sketch.js';
import {
    completeZipBlob, downloadBlob, jsonBlob, pdfBlob, projectFilename, recordFilename,
    separatePdfZipBlob, xlsxBlob
} from './export.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => Array.from(document.querySelectorAll(selector));
const state = {
    projects: [], projectTrash: [], records: [], trash: [], currentProject: null, current: null,
    currentStep: 1, selected: new Set(), moveIds: [], createAfterProjectSave: false,
    autosaveTimer: null, dirty: false, saving: null, sketch: null, photoUrls: [],
    cameraStream: null, previewBlob: null, previewUrl: null, previewFilename: '', filteredRecords: [], toastTimer: null,
    confirmResolve: null,
    projectViewMode: 'cards'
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

function toast(message) {
    const element = $('#toast');
    element.textContent = message;
    element.classList.add('is-visible');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => element.classList.remove('is-visible'), 3200);
}

function showError(error) {
    console.error(error);
    const banner = $('#error-banner');
    banner.textContent = `Fehler: ${error?.message || error}`;
    banner.hidden = false;
}

function clearError() { $('#error-banner').hidden = true; }

// Event-Listener verwerfen den Rückgabewert. Ohne diese Hülle scheitert eine
// async-Aktion lautlos: keine Meldung, keine Ansichtsänderung, nichts passiert.
const guarded = handler => event => { Promise.resolve(handler(event)).catch(showError); };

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

function view(name) {
    $('#projects-view').hidden = name !== 'projects';
    $('#overview-view').hidden = name !== 'overview';
    $('#trash-view').hidden = name !== 'trash';
    $('#form-view').hidden = name !== 'form';
    window.scrollTo({ top: 0, behavior: 'instant' });
}

async function showProjects() {
    await saveCurrent();
    await refreshData();
    state.current = null;
    state.currentProject = null;
    state.selected.clear();
    renderProjects();
    view('projects');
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
        enabledSections: preset, nummer: nextShaftNumber(state.records, state.currentProject.id)
    });
    await recordPut(record);
    state.records.push(record);
    openRecord(record.id);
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

function renderStepNavigation() {
    const steps = activeSteps();
    if (!steps.some(step => step.number === state.currentStep)) state.currentStep = steps[0].number;
    $$('.form-step').forEach(section => { section.hidden = Number(section.dataset.step) !== state.currentStep; });
    $('#step-counter').textContent = `Schritt ${state.currentStep} von 8`;
    $('#progress-bar').style.width = `${state.currentStep / 8 * 100}%`;
    $('#step-list').innerHTML = steps.map(step => `<li><button type="button" data-go-step="${step.number}" class="${step.number === state.currentStep ? 'is-active' : ''}"><span class="step-number">${String(step.number).padStart(2, '0')}</span><span class="step-label">${escapeHtml(step.title)}</span></button></li>`).join('');
    $('#step-position').innerHTML = steps.map(step => `<span class="${step.number === state.currentStep ? 'is-active' : ''}"></span>`).join('');
    const index = steps.findIndex(step => step.number === state.currentStep);
    $('#previous-step').disabled = index <= 0;
    $('#next-step').hidden = index >= steps.length - 1;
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
    $('#step-viewport').scrollIntoView({ block: 'start', behavior: 'smooth' });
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

function projectStats(project) {
    const records = projectRecords(project.id);
    return {
        total: records.length,
        new: records.filter(record => record.status === STATUS.NEW).length,
        editing: records.filter(record => record.status === STATUS.EDITING).length,
        exported: records.filter(record => record.status === STATUS.EXPORTED).length
    };
}

function filteredProjects() {
    const search = $('#project-search').value.trim().toLocaleLowerCase('de-CH');
    return [...state.projects].filter(project => !search || [project.name, project.nummer, project.auftraggeber, project.gemeinde]
        .some(value => String(value || '').toLocaleLowerCase('de-CH').includes(search)))
        .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

function renderProjects() {
    const projects = filteredProjects();
    const listMode = state.projectViewMode === 'list';
    $('#project-view-cards').setAttribute('aria-pressed', String(!listMode));
    $('#project-view-list').setAttribute('aria-pressed', String(listMode));
    $('#projects-summary').textContent = `${projects.length} von ${state.projects.length} ${state.projects.length === 1 ? 'Projekt' : 'Projekten'}`;
    $('#projects-empty').hidden = state.projects.length > 0;
    $('#projects-grid').hidden = state.projects.length === 0;
    $('#projects-grid').classList.toggle('projects-grid--list', listMode);
    $('#projects-grid').innerHTML = projects.map(project => {
        const stats = projectStats(project);
        return `<article class="project-card">
            <button class="project-card__open" data-project-action="open" data-id="${project.id}" type="button" aria-label="Projekt ${escapeHtml(project.name)} öffnen">
                <div class="project-card__content"><div class="project-card__number">${escapeHtml(project.nummer || 'Ohne Projektnummer')}</div><h2>${escapeHtml(project.name)}</h2>
                <p class="project-card__meta">${escapeHtml([project.auftraggeber, project.gemeinde].filter(Boolean).join(' · ') || 'Keine weiteren Angaben')}</p>
                ${project.beschreibung ? `<p class="project-card__description">${escapeHtml(project.beschreibung)}</p>` : ''}</div>
                <div class="project-card__stats"><span class="project-stat">${stats.total} Schächte</span><span class="project-stat">${stats.new} neu</span><span class="project-stat">${stats.editing} in Bearbeitung</span><span class="project-stat">${stats.exported} exportiert</span></div>
            </button>
            <details class="project-card__menu">
                <summary class="icon-button" aria-label="Aktionen für ${escapeHtml(project.name)}">⋯</summary>
                <div class="project-card__menu-panel">
                    <button class="button button--quiet" data-project-action="edit" data-id="${project.id}" type="button">Bearbeiten</button>
                    <button class="button button--danger" data-project-action="delete" data-id="${project.id}" type="button">Löschen</button>
                </div>
            </details>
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
        ...(existing || {}), id: $('#project-id').value || crypto.randomUUID(),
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
    try {
        await moveProjectToTrash(id);
        await refreshData(); renderProjects(); toast('Projekt in den Papierkorb verschoben.');
    } catch (error) { showError(error); }
}

function filteredRecords() {
    const search = $('#filter-search').value.trim().toLocaleLowerCase('de-CH');
    const gemeinde = $('#filter-gemeinde').value;
    const strasse = $('#filter-strasse').value;
    const status = $('#filter-status').value;
    const sort = $('#list-sort').value;
    const records = projectRecords().filter(record => {
        const data = record.allgemein || {};
        return (!search || String(data.nummer || '').toLocaleLowerCase('de-CH').includes(search)) &&
            (!gemeinde || data.gemeinde === gemeinde) && (!strasse || data.strasse === strasse) && (!status || record.status === status);
    });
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

function fillFilterOptions() {
    const records = projectRecords();
    const gemeinden = [...new Set(records.map(record => record.allgemein?.gemeinde).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de-CH'));
    const strassen = [...new Set(records.map(record => record.allgemein?.strasse).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de-CH'));
    const currentGemeinde = $('#filter-gemeinde').value;
    const currentStrasse = $('#filter-strasse').value;
    $('#filter-gemeinde').innerHTML = '<option value="">Alle Gemeinden</option>' + gemeinden.map(item => `<option ${item === currentGemeinde ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('');
    $('#filter-strasse').innerHTML = '<option value="">Alle Strassen</option>' + strassen.map(item => `<option ${item === currentStrasse ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('');
}

function renderOverview() {
    if (!state.currentProject) return;
    const records = projectRecords();
    fillFilterOptions();
    state.filteredRecords = filteredRecords();
    state.selected.forEach(id => { if (!records.some(record => record.id === id)) state.selected.delete(id); });
    $('#overview-title').textContent = state.currentProject.name;
    $('#project-context').textContent = [state.currentProject.nummer, state.currentProject.auftraggeber, state.currentProject.gemeinde].filter(Boolean).join(' · ') || 'Projekt';
    $('#overview-summary').textContent = `${state.filteredRecords.length} von ${records.length} ${records.length === 1 ? 'Schacht' : 'Schächten'}`;
    $('#records-empty').hidden = records.length > 0;
    $('#records-table-wrap').hidden = records.length === 0;
    $('#project-export-bar').hidden = records.length === 0;
    $('#records-body').innerHTML = state.filteredRecords.map(record => {
        const data = record.allgemein || {};
        return `<tr><td><input type="checkbox" data-select-id="${record.id}" ${state.selected.has(record.id) ? 'checked' : ''} aria-label="Schacht ${escapeHtml(data.nummer || 'ohne Nummer')} auswählen"></td><td><strong class="record-number">${escapeHtml(data.nummer || 'Ohne Nummer')}</strong><span class="record-meta">${escapeHtml(data.aufnahmedatum || 'Kein Aufnahmedatum')}</span></td><td>${escapeHtml([data.gemeinde, data.strasse].filter(Boolean).join(' · ') || '–')}</td><td><span class="status-badge status-badge--${record.status}">${escapeHtml(STATUS_LABELS[record.status])}</span></td><td>${escapeHtml(formatDateTime(record.updatedAt))}</td><td><div class="record-actions"><button class="button button--quiet" type="button" data-record-action="open" data-id="${record.id}">Öffnen</button><button class="button button--quiet" type="button" data-record-action="move" data-id="${record.id}">Verschieben</button><button class="button button--danger" type="button" data-record-action="delete" data-id="${record.id}">Löschen</button></div></td></tr>`;
    }).join('');
    $('#select-all').checked = state.filteredRecords.length > 0 && state.filteredRecords.every(record => state.selected.has(record.id));
    renderSelectionBar();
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
    $('#lines-body').innerHTML = lines.map((line, index) => `<tr><td>${index + 1}</td><td>${escapeHtml(line.richtung)}</td><td>${escapeHtml(line.tiefe)}</td><td>${escapeHtml(line.profil)}</td><td>${escapeHtml(line.material)}</td><td>${escapeHtml(line.nennweite)}</td><td>${escapeHtml(line.funktion)}</td><td><div class="record-actions"><button type="button" class="button button--quiet" data-line-action="edit" data-id="${line.id}">Bearbeiten</button><button type="button" class="button button--danger" data-line-action="delete" data-id="${line.id}">Löschen</button></div></td></tr>`).join('');
}

function renderConditions() {
    if (!$('#condition-groups').children.length) {
        $('#condition-groups').innerHTML = ZUSTAND_GRUPPEN.map(([key, label, options]) => `<section class="condition-group"><h3>${escapeHtml(label)}</h3><div class="condition-options">${options.map(option => `<label><input type="checkbox" data-condition-group="${key}" value="${option}"> ${escapeHtml(OPTION_LABELS[option] || option)}</label>`).join('')}</div></section>`).join('');
    }
    $$('[data-condition-group]').forEach(input => { input.checked = (state.current?.zustandspruefung?.gruppen?.[input.dataset.conditionGroup] || []).includes(input.value); });
    $$('input[name="damage-level"]').forEach(input => { input.checked = input.value === (state.current?.zustandspruefung?.schadenstufe || ''); });
}

function revokePhotoUrls() { state.photoUrls.forEach(url => URL.revokeObjectURL(url)); state.photoUrls = []; }

function renderPhotos() {
    revokePhotoUrls();
    const photos = state.current?.fotos || [];
    $('#photos-empty').hidden = photos.length > 0;
    $('#photos-grid').innerHTML = photos.map((photo, index) => {
        const url = URL.createObjectURL(photo.blob); state.photoUrls.push(url);
        return `<figure class="photo-card"><img src="${url}" alt="Foto ${index + 1}"><figcaption class="photo-card__footer"><span>${escapeHtml(photo.name || `Foto ${index + 1}`)}</span><div class="photo-card__actions"><button type="button" data-photo-action="left" data-id="${photo.id}" aria-label="Nach links">←</button><button type="button" data-photo-action="right" data-id="${photo.id}" aria-label="Nach rechts">→</button><button type="button" data-photo-action="delete" data-id="${photo.id}" aria-label="Foto löschen">×</button></div></figcaption></figure>`;
    }).join('');
}

function renderReview() {
    if (!state.current) return;
    const hints = validationHints(state.current, state.records);
    $('#review-hints').innerHTML = hints.length ? hints.map(hint => `<div class="review-hint">${escapeHtml(hint.text)}</div>`).join('') : '<div class="review-hint review-hint--ok">Keine Prüfhinweise.</div>';
    const data = state.current.allgemein;
    const cards = [
        ['Schacht-Nummer', data.nummer || '–'], ['Gemeinde', data.gemeinde || '–'], ['Strasse', data.strasse || '–'],
        ['Status', STATUS_LABELS[state.current.status]], ['Aktive Bereiche', `${activeSteps().length - 2} von 6`],
        ['Medien', `${state.current.fotos.length} Fotos · ${state.current.skizze.strokes.length} Skizzenstriche`],
        ['Leitungen', String(state.current.leitungen.length)], ['Letzte Speicherung', formatDateTime(state.current.updatedAt)]
    ];
    $('#review-content').innerHTML = cards.map(([label, item]) => `<div class="review-card"><span>${escapeHtml(label)}</span><strong>${escapeHtml(item)}</strong></div>`).join('');
}

function openLineDialog(line = null) {
    $('#line-dialog-title').textContent = line ? 'Leitung bearbeiten' : 'Leitung erfassen';
    $('#line-id').value = line?.id || '';
    ['richtung', 'tiefe', 'profil', 'material', 'nennweite', 'funktion', 'art', 'betrieb', 'hydraulik', 'notiz'].forEach(key => { $(`#line-${key}`).value = line?.[key] || ''; });
    $('#line-dialog').showModal();
}

function saveLine() {
    const id = $('#line-id').value || crypto.randomUUID();
    const line = { id };
    ['richtung', 'tiefe', 'profil', 'material', 'nennweite', 'funktion', 'art', 'betrieb', 'hydraulik', 'notiz'].forEach(key => { line[key] = $(`#line-${key}`).value.trim(); });
    const index = state.current.leitungen.findIndex(item => item.id === id);
    if (index >= 0) state.current.leitungen[index] = line; else state.current.leitungen.push(line);
    state.current.leitungen.forEach((item, itemIndex) => { item.nr = String(itemIndex + 1); });
    $('#line-dialog').close();
    renderLines();
    markEdited();
}

async function deleteLine(id) {
    if (!await askConfirmation({ title: 'Leitung löschen', message: 'Die Leitung wird aus diesem Schacht entfernt.', confirmLabel: 'Leitung löschen' })) return;
    state.current.leitungen = state.current.leitungen.filter(line => line.id !== id);
    state.current.leitungen.forEach((line, index) => { line.nr = String(index + 1); });
    renderLines(); markEdited();
}

async function addPhotoFiles(files) {
    const images = [...files].filter(file => file.type.startsWith('image/'));
    if (!images.length) { toast('Keine unterstützten Bilddateien ausgewählt.'); return; }
    for (const file of images) state.current.fotos.push({ id: crypto.randomUUID(), name: file.name || `foto_${state.current.fotos.length + 1}`, type: file.type, order: state.current.fotos.length, blob: file });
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

async function openCamera() {
    if (!navigator.mediaDevices?.getUserMedia) { $('#camera-fallback').click(); return; }
    try {
        state.cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        $('#camera-video').srcObject = state.cameraStream;
        $('#camera-dialog').showModal();
    } catch (error) {
        console.warn('Kamera nicht direkt verfügbar:', error);
        $('#camera-fallback').click();
    }
}

function closeCamera() {
    state.cameraStream?.getTracks().forEach(track => track.stop());
    state.cameraStream = null;
    $('#camera-video').srcObject = null;
    if ($('#camera-dialog').open) $('#camera-dialog').close();
}

async function capturePhoto() {
    const track = state.cameraStream?.getVideoTracks()[0];
    if (!track) return;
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
    if (blob) await addPhotoFiles([new File([blob], `kamera_${Date.now()}.${blob.type.includes('png') ? 'png' : 'jpg'}`, { type: blob.type })]);
    closeCamera();
}

async function importNextRecord(raw, { projectId = raw?.projectId, preserveId = false } = {}) {
    const copy = structuredClone(raw);
    copy.id = preserveId && copy.id ? copy.id : crypto.randomUUID();
    copy.projectId = projectId;
    if (!preserveId) { copy.status = STATUS.EDITING; copy.lastExportedAt = null; }
    if (typeof copy.skizze?.image === 'string') copy.skizze.image = dataUrlToBlob(copy.skizze.image);
    copy.fotos = (copy.fotos || []).map((photo, index) => {
        const blob = photo.blob instanceof Blob ? photo.blob : dataUrlToBlob(photo.data);
        return blob ? { id: preserveId && photo.id ? photo.id : crypto.randomUUID(), name: photo.name || `foto_${index + 1}`, type: photo.type || blob.type, order: index, blob } : null;
    }).filter(Boolean);
    return normaliseRecord(copy);
}

async function importJson(file) {
    if (!file) return;
    clearError();
    try {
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
            await refreshData();
            state.currentProject = projects.length === 1 ? state.projects.find(project => project.id === projects[0].id) || null : null;
            if (state.currentProject) { state.selected.clear(); renderOverview(); view('overview'); }
            else { renderProjects(); view('projects'); }
            toast(`${projects.length} ${projects.length === 1 ? 'Projekt' : 'Projekte'} und ${records.length} ${records.length === 1 ? 'Schacht' : 'Schächte'} wiederhergestellt.`);
            return;
        }
        if (!state.currentProject) throw new Error('Ältere JSON-Dateien können nur in ein geöffnetes Projekt importiert werden.');
        let records;
        if (payload?.app === 'schachtprotokoll-next') records = await Promise.all((payload.records || []).map(raw => importNextRecord(raw, { projectId: state.currentProject.id })));
        else records = legacyPayloadRecords(payload).map(raw => migrateLegacyRecord(raw, { projectId: state.currentProject.id }));
        if (!records.length) throw new Error('Die Datei enthält keine Datensätze.');
        await recordsPutMany(records);
        await refreshData();
        renderOverview();
        toast(`${records.length} ${records.length === 1 ? 'Schacht' : 'Schächte'} importiert. Altkoordinaten wurden verworfen.`);
    } catch (error) { showError(error); }
}

function exportRecords(mode) {
    if (mode.startsWith('current-')) return state.current ? [state.current] : [];
    if (mode.startsWith('project-')) return projectRecords();
    return state.records.filter(record => state.selected.has(record.id));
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
    $('#pdf-frame').src = state.previewUrl;
    $('#pdf-dialog').showModal();
}

function closePdfPreview() {
    if ($('#pdf-dialog').open) $('#pdf-dialog').close();
    $('#pdf-frame').src = 'about:blank';
    if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
    state.previewUrl = null;
}

async function runExport(mode) {
    clearError();
    try {
        await saveCurrent();
        const records = exportRecords(mode);
        if (!records.length) { toast('Keine Schächte für den Export ausgewählt.'); return; }
        if (mode.includes('preview')) { await previewPdf(records); return; }
        const exportMode = mode.startsWith('project-') ? mode.slice('project-'.length) : mode;
        let blob, filename;
        if (exportMode === 'current-pdf') { blob = await pdfBlob(state.currentProject, records); filename = recordFilename(records[0], 'pdf', state.currentProject); }
        else if (exportMode === 'pdf-combined') { blob = await pdfBlob(state.currentProject, records); filename = projectFilename(state.currentProject, `Schachtprotokolle_${dateStamp()}`, 'pdf'); }
        else if (exportMode === 'pdf-separate') { blob = await separatePdfZipBlob(state.currentProject, records); filename = projectFilename(state.currentProject, `PDF_einzeln_${dateStamp()}`, 'zip'); }
        else if (exportMode === 'xlsx') { blob = xlsxBlob(state.currentProject, records); filename = projectFilename(state.currentProject, `Schachtübersicht_${dateStamp()}`, 'xlsx'); }
        else if (exportMode === 'json') { blob = await jsonBlob(state.currentProject, records, true); filename = projectFilename(state.currentProject, `Backup_${dateStamp()}`, 'json'); }
        else if (exportMode === 'zip') { blob = await completeZipBlob(state.currentProject, records); filename = projectFilename(state.currentProject, `Komplett_${dateStamp()}`, 'zip'); }
        else return;
        downloadBlob(blob, filename);
        await markExported(records);
        renderOverview(); renderForm();
        toast(`${records.length} ${records.length === 1 ? 'Schacht' : 'Schächte'} exportiert.`);
    } catch (error) { showError(error); }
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

function bindEvents() {
    $('#confirm-form').addEventListener('submit', event => {
        event.preventDefault();
        resolveConfirmation(event.submitter?.value === 'confirm');
    });
    $('#confirm-dialog').addEventListener('cancel', event => {
        event.preventDefault();
        resolveConfirmation(false);
    });
    $('#camera-dialog').addEventListener('close', closeCamera);
    document.addEventListener('click', guarded(async event => {
        const action = event.target.closest('[data-action]')?.dataset.action;
        if (action === 'new-record') return createRecord();
        if (action === 'new-project') return openProjectDialog(null, false);
        if (action === 'set-project-view') {
            state.projectViewMode = event.target.closest('[data-view-mode]')?.dataset.viewMode === 'list' ? 'list' : 'cards';
            return renderProjects();
        }
        if (action === 'show-projects') return showProjects();
        if (action === 'show-overview') return showOverview();
        if (action === 'show-trash') return showTrash();
        if (action === 'edit-current-project' && state.currentProject) return openProjectDialog(state.currentProject, false);
        if (action === 'import-json' || action === 'import-json-project') return $('#import-input').click();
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
        if (action === 'close-camera') return closeCamera();
        if (action === 'capture-photo') return capturePhoto();
        if (action === 'close-pdf-preview') return closePdfPreview();
        if (action === 'download-preview-pdf' && state.previewBlob) { downloadBlob(state.previewBlob, state.previewFilename || `Schachtprotokolle_${dateStamp()}.pdf`); return; }
        const step = event.target.closest('[data-go-step]')?.dataset.goStep;
        if (step) return goToStep(Number(step));
        const recordButton = event.target.closest('[data-record-action]');
        if (recordButton?.dataset.recordAction === 'open') return openRecord(recordButton.dataset.id);
        if (recordButton?.dataset.recordAction === 'move') return openMoveDialog([recordButton.dataset.id]);
        if (recordButton?.dataset.recordAction === 'delete') return deleteRecord(recordButton.dataset.id);
        const projectButton = event.target.closest('[data-project-action]');
        if (projectButton?.dataset.projectAction === 'open') return openProject(projectButton.dataset.id);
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
        if (photoButton?.dataset.photoAction === 'left') return movePhoto(photoButton.dataset.id, -1);
        if (photoButton?.dataset.photoAction === 'right') return movePhoto(photoButton.dataset.id, 1);
        if (photoButton?.dataset.photoAction === 'delete') {
            if (await askConfirmation({ title: 'Foto löschen', message: 'Das Foto wird aus diesem Schacht entfernt.', confirmLabel: 'Foto löschen' })) {
                state.current.fotos = state.current.fotos.filter(photo => photo.id !== photoButton.dataset.id);
                renderPhotos(); markEdited();
            }
            return;
        }
        const sketchTool = event.target.closest('[data-sketch-tool]');
        if (sketchTool) {
            $$('[data-sketch-tool]').forEach(button => button.classList.remove('is-active'));
            sketchTool.classList.add('is-active'); state.sketch.setTool(sketchTool.dataset.sketchTool, sketchTool.dataset.color); return;
        }
        const sketchAction = event.target.closest('[data-sketch-action]')?.dataset.sketchAction;
        if (sketchAction === 'undo') state.sketch.undo();
        if (sketchAction === 'redo') state.sketch.redo();
        if (sketchAction === 'clear' && await askConfirmation({ title: 'Skizze zurücksetzen', message: 'Die aktuelle Skizze wird gelöscht und neu begonnen.', confirmLabel: 'Skizze zurücksetzen' })) state.sketch.clear();
    }));

    document.addEventListener('input', event => {
        if (!state.current || !event.target.matches('[data-field]')) return;
        setPath(state.current, event.target.dataset.field, event.target.value);
        if (event.target.dataset.field === 'allgemein.nummer') updateNumberHint();
        renderForm(); markEdited();
    });

    document.addEventListener('change', guarded(async event => {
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
        if (event.target === $('#gallery-input') || event.target === $('#camera-fallback')) { await addPhotoFiles(event.target.files); event.target.value = ''; return; }
        if (event.target.matches('[data-select-id]')) { event.target.checked ? state.selected.add(event.target.dataset.selectId) : state.selected.delete(event.target.dataset.selectId); renderSelectionBar(); return; }
        if (event.target === $('#select-all')) { state.filteredRecords.forEach(record => event.target.checked ? state.selected.add(record.id) : state.selected.delete(record.id)); renderOverview(); return; }
        if (['filter-gemeinde', 'filter-strasse', 'filter-status'].includes(event.target.id)) renderOverview();
        if (event.target === $('#list-sort')) { await settingSet('listSort', event.target.value); renderOverview(); }
        if (event.target === $('#import-input')) { await importJson(event.target.files[0]); event.target.value = ''; }
    }));

    $('#filter-search').addEventListener('input', renderOverview);
    $('#project-search').addEventListener('input', renderProjects);
    $('#line-form').addEventListener('submit', event => { event.preventDefault(); saveLine(); });
    $('#project-form').addEventListener('submit', event => { event.preventDefault(); saveProjectForm().catch(showError); });
    $('#move-form').addEventListener('submit', event => { event.preventDefault(); submitMove().catch(showError); });
    $('#record-project-form').addEventListener('submit', event => { event.preventDefault(); submitRecordProject().catch(showError); });
    $$('[data-export]').forEach(button => button.addEventListener('click', () => runExport(button.dataset.export).catch(showError)));

    let swipeStart = null;
    $('#step-viewport').addEventListener('pointerdown', event => {
        if (event.target.closest('input, select, textarea, button, canvas, table, dialog')) return;
        swipeStart = { x: event.clientX, y: event.clientY };
    });
    $('#step-viewport').addEventListener('pointerup', event => {
        if (!swipeStart) return;
        const dx = event.clientX - swipeStart.x, dy = event.clientY - swipeStart.y;
        swipeStart = null;
        if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
        adjacentStep(dx < 0 ? 1 : -1);
    });

    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
    window.addEventListener('beforeunload', event => { if (state.dirty) { event.preventDefault(); event.returnValue = ''; } });
    window.addEventListener('unhandledrejection', event => { event.preventDefault(); showError(event.reason); });
}

function updateOnlineStatus() { $('#offline-banner').hidden = navigator.onLine; }

async function registerServiceWorker() {
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
    try { await navigator.serviceWorker.register('./service-worker.js'); } catch (error) { console.warn('Service Worker konnte nicht registriert werden:', error); }
}

async function init() {
    try {
        await openDatabase();
        const removed = await cleanupTrash();
        await refreshData();
        $('#list-sort').value = await settingGet('listSort', 'updatedAt-desc');
        state.sketch = new SketchPad($('#sketch-canvas'), markEdited);
        bindEvents();
        updateOnlineStatus();
        renderProjects();
        view('projects');
        registerServiceWorker();
        if (removed) toast(`${removed} abgelaufene ${removed === 1 ? 'Papierkorb-Eintrag' : 'Papierkorb-Einträge'} endgültig gelöscht.`);
        console.info(`Schachtprotokoll Next ${APP_VERSION} bereit.`);
    } catch (error) { showError(error); }
}

init();
