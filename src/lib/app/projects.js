// Projektübersicht und Projektdialoge.
import { moveProjectToTrash, projectPut, restoreTrashProject } from '../db.js';
import { createId, newProject, normaliseProject, validationHintsProject } from '../model.js';
import { state } from './state.js';
import { escapeHtml, optional, setOptionalText, statusTag, $ } from './dom.js';
import { requestPersistentStorage, showError, toast } from './feedback.js';
import { prepareNavigation, projectBackupStatus, refreshData, view } from './navigation.js';
import { createRecord } from './form.js';
import { FILTER_SELECTS, renderOverview } from './overview.js';

let projectBeingEdited = null;

export function filteredProjects() {
    const search = ($('#project-search').value || '').trim().toLocaleLowerCase('de-CH');
    return [...state.projects].filter(project => !search || [project.name, project.nummer, project.auftraggeber, project.gemeinde]
        .some(value => String(value || '').toLocaleLowerCase('de-CH').includes(search)))
        .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export function renderProjects() {
    const projects = filteredProjects();
    // Ein Durchlauf über alle Schächte statt einer Suche pro Projekt – renderProjects läuft bei jedem Tastendruck der Suche.
    const counts = new Map();
    const trash = new Map();
    for (const record of state.trash) {
        if (!trash.has(record.projectId)) trash.set(record.projectId, []);
        trash.get(record.projectId).push(record);
    }
    for (const record of state.records) {
        const count = counts.get(record.projectId) || { total: 0, records: [] };
        count.total += 1;
        count.records.push(record);
        counts.set(record.projectId, count);
    }
    $('#projects-empty').hidden = state.projects.length > 0;
    // Wie im leeren Projekt: ohne Projekte steht «Projekt erstellen» nur gross in der Mitte.
    $('#new-project-top').hidden = state.projects.length === 0;
    $('#projects-grid').hidden = state.projects.length === 0;
    $('#projects-grid').innerHTML = projects.map(project => {
        const { total, records = [] } = counts.get(project.id) || { total: 0 };
        const backupDue = projectBackupStatus(project, records, trash.get(project.id) || []).due;
        const name = escapeHtml(project.name);
        const metaLines = [project.auftraggeber, project.gemeinde].filter(Boolean);
        const metaHtml = (metaLines.length ? metaLines : ['Keine weiteren Angaben'])
            .map(line => `<span class="truncate">${escapeHtml(line)}</span>`).join('');
        return `<article class="project-card">
            <button class="project-card__open" data-open="project" data-id="${escapeHtml(project.id)}" type="button" aria-label="Projekt ${name} öffnen">
                <span class="project-card__number truncate">${escapeHtml(project.nummer || 'Ohne Projektnummer')}</span>
                <h2 class="truncate">${name}</h2>
                <span class="project-card__meta">${metaHtml}</span>
                <span class="project-card__stats"><span class="project-stat-total">${total} Schächte</span>${backupDue ? statusTag('Backup fällig', 'alert') : ''}</span>
            </button>
            <div class="project-card__actions">
                <bkw-button variant="ghost" class="button--danger" data-project-action="delete" data-id="${escapeHtml(project.id)}" icon="trash" hide-label>Projekt ${name} löschen</bkw-button>
            </div>
        </article>`;
    }).join('');
}

export async function openProject(id) {
    if (!await prepareNavigation(id)) return;
    const project = state.projects.find(item => item.id === id);
    if (!project) { toast('Projekt wurde nicht gefunden.'); return; }
    state.currentProject = project;
    state.current = null;
    state.selected.clear();
    // Filter gelten pro Besuch: zugeklappt würde ein alter Filter das neue Projekt unbemerkt leer zeigen.
    FILTER_SELECTS.forEach(selector => { $(selector).value = ''; });
    $('#filter-panel').hidden = true;
    renderOverview();
    view('overview');
    return true;
}

export function openProjectDialog(project = null, createRecordAfter = false) {
    state.createAfterProjectSave = createRecordAfter;
    projectBeingEdited = project ? { ...project } : null;
    const item = project || newProject();
    setOptionalText('#project-dialog-title', project ? 'Projekt bearbeiten' : 'Projekt erstellen');
    $('#project-id').value = item.id;
    ['name', 'nummer', 'auftraggeber', 'gemeinde', 'beschreibung', 'startdatum', 'enddatum'].forEach(key => { $(`#project-${key}`).value = item[key] || ''; });
    const errors = optional('#project-form-errors');
    if (errors) { errors.hidden = true; errors.innerHTML = ''; }
    ['name', 'nummer', 'auftraggeber', 'gemeinde', 'beschreibung', 'startdatum', 'enddatum'].forEach(key => $(`#project-${key}`).removeAttribute('aria-invalid'));
    $('#project-dialog').showModal();
}

function showProjectErrors(hints) {
    const errors = optional('#project-form-errors');
    if (errors) {
        errors.hidden = false;
        errors.innerHTML = hints.map(hint => `<bkw-banner class="review-hint" variant="inline" semantic="warning" headline="${escapeHtml(hint.text)}"></bkw-banner>`).join('');
    } else showError(new Error(hints.map(hint => hint.text).join(' ')));
    for (const hint of hints) {
        if (hint.field) $(`#project-${hint.field}`)?.setAttribute('aria-invalid', 'true');
    }
}

export async function saveProjectForm() {
    const existing = projectBeingEdited;
    const project = normaliseProject({
        ...(existing || {}), id: existing?.id || $('#project-id').value || createId(),
        name: $('#project-name').value, nummer: $('#project-nummer').value,
        auftraggeber: $('#project-auftraggeber').value, gemeinde: $('#project-gemeinde').value,
        beschreibung: $('#project-beschreibung').value, startdatum: $('#project-startdatum').value,
        enddatum: $('#project-enddatum').value, createdAt: existing?.createdAt,
        updatedAt: new Date().toISOString()
    });
    const hints = validationHintsProject(project, state.projects, state.projectTrash);
    if (hints.length) {
        showProjectErrors(hints);
        return;
    }
    try {
        await projectPut(project, { requireCurrent: Boolean(existing) });
    } catch (error) {
        showProjectErrors([{ text: error.message }]);
        return;
    }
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
    if (state.currentProject?.id === project.id) renderOverview();
    else renderProjects();
    toast(existing ? 'Projekt aktualisiert.' : 'Projekt erstellt.');
    if (!existing) requestPersistentStorage();
}

export function openRecordProjectDialog() {
    $('#record-project').innerHTML = state.projects
        .map(project => `<option value="${escapeHtml(project.id)}">${escapeHtml([project.nummer, project.name].filter(Boolean).join(' · '))}</option>`).join('');
    $('#record-project-dialog').showModal();
}

export async function submitRecordProject() {
    const projectId = $('#record-project').value;
    $('#record-project-dialog').close();
    if (await openProject(projectId)) await createRecord();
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
