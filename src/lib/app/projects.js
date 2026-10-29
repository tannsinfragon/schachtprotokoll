// Projektübersicht und Projektdialoge.
import { STATUS } from '../config.js';
import { moveProjectToTrash, projectPut, restoreTrashProject } from '../db.js';
import { backupStatus, createId, newProject, normaliseProject, validationHintsProject } from '../model.js';
import { state } from './state.js';
import { escapeHtml, ICON_DELETE, ICON_EDIT, $ } from './dom.js';
import { requestPersistentStorage, toast } from './feedback.js';
import { refreshData, view } from './navigation.js';
import { createRecord, saveCurrent } from './form.js';
import { FILTER_SELECTS, renderOverview } from './overview.js';

export function filteredProjects() {
    const search = $('#project-search').value.trim().toLocaleLowerCase('de-CH');
    return [...state.projects].filter(project => !search || [project.name, project.nummer, project.auftraggeber, project.gemeinde]
        .some(value => String(value || '').toLocaleLowerCase('de-CH').includes(search)))
        .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export function renderProjects() {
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

export async function openProject(id) {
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

export function openProjectDialog(project = null, createRecordAfter = false) {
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

export async function saveProjectForm() {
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

export function openRecordProjectDialog() {
    $('#record-project').innerHTML = state.projects
        .map(project => `<option value="${project.id}">${escapeHtml([project.nummer, project.name].filter(Boolean).join(' · '))}</option>`).join('');
    $('#record-project-dialog').showModal();
}

export async function submitRecordProject() {
    const projectId = $('#record-project').value;
    $('#record-project-dialog').close();
    await openProject(projectId);
    await createRecord();
}

// Wie bei Schächten: ohne Rückfrage in den Papierkorb, «Rückgängig» stellt Projekt und seine aktiven Schächte wieder her.
export async function deleteProject(id) {
    const project = state.projects.find(item => item.id === id);
    if (!project) return;
    await moveProjectToTrash(id);
    await refreshData(); renderProjects();
    toast(`Projekt «${project.name}» in den Papierkorb verschoben.`, {
        undo: async () => {
            await restoreTrashProject(id);
            await refreshData();
            if (state.view === 'projects') renderProjects();
        }
    });
}
