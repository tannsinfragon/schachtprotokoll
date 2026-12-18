// Daten laden, Ansichten wechseln und Hash-Routing.
import { projectBackupChangeTimes, projectsAll, projectTrashAll, recordSummaries, settingGet } from '../db.js';
import { backupStatus, createId, normaliseProject } from '../model.js';
import { RETENTION_KEY } from '../backup/constants.js';
import { state } from './state.js';
import { optional, $, $$ } from './dom.js';
import { renderStorageStatus } from './feedback.js';
import { openRecord, saveCurrent } from './form.js';
import { openProject, renderProjects } from './projects.js';
import { renderOverview } from './overview.js';
import { renderTrash } from './trash.js';
import { clearPhotoPreviews } from './photos.js';

export async function refreshData(projectId = null) {
    const [projects, projectTrash, records, trash, changes, backups, retention] = await Promise.all([
        projectsAll(), projectTrashAll(), recordSummaries('records', projectId), recordSummaries('trash', projectId),
        projectBackupChangeTimes(), settingGet('backups', {}), projectId ? null : settingGet(RETENTION_KEY, {})
    ]);
    state.projects = (Array.isArray(projects) ? projects : []).map(normaliseProject);
    state.projectTrash = (Array.isArray(projectTrash) ? projectTrash : []).map(item => ({ ...normaliseProject(item), deletedAt: item.deletedAt }));
    state.records = records;
    state.backupChanges = changes;
    state.backups = backups;
    if (retention) state.trashRetention = retention;
    state.trash = (Array.isArray(trash) ? trash : []).filter(record => record && typeof record === 'object');
    if (state.currentProject) state.currentProject = state.projects.find(project => project.id === state.currentProject.id) || null;
    const trashCount = state.trash.length + state.projectTrash.length;
    const badge = optional('#trash-count');
    if (!projectId && badge) { badge.textContent = String(trashCount); badge.hidden = trashCount === 0; }
}

export function projectBackupStatus(project, records, trash) {
    return backupStatus([...records, ...trash], state.backups[project.id] || null, undefined, undefined,
        { project, removedAt: state.backupChanges.get(project.id) });
}

export function projectRecords(projectId = state.currentProject?.id) {
    return projectId ? state.records.filter(record => record.projectId === projectId) : [];
}

// Im festen Layout scrollen die .view-scroll-Container, im Telefon-Layout das Dokument – beides zurücksetzen.
export function scrollToTop(behavior) {
    window.scrollTo({ top: 0, behavior });
    $$('.view-scroll').forEach(element => element.scrollTo({ top: 0, behavior }));
}

// Kennung dieses Dokuments: Ein Verlaufseintrag aus der Zeit vor einem Reload gehört zu einem anderen Dokument.
export const DOCUMENT_ID = createId();

// Jede Ansicht hat eine Adresse, damit Zurück-Geste und Reload in der App bleiben statt sie zu verlassen.
export function routeFor(name) {
    if (name === 'trash') return '#/papierkorb';
    if (name === 'overview' && state.currentProject) return `#/projekt/${encodeURIComponent(state.currentProject.id)}`;
    if (name === 'form' && state.currentProject && state.current) return `#/projekt/${encodeURIComponent(state.currentProject.id)}/schacht/${encodeURIComponent(state.current.id)}`;
    return '#/';
}

export function view(name) {
    if (state.view === 'form' && name !== 'form') {
        const viewer = $('#photo-viewer');
        if (viewer.open) viewer.close();
        clearPhotoPreviews();
    }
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

export async function applyRoute() {
    const [, kind, projectId, sub, recordId] = location.hash.split('/').map(segment => {
        try { return decodeURIComponent(segment); } catch { return segment; }
    });
    state.routing = true;
    try {
        if (kind === 'papierkorb') await showTrash();
        else if (kind === 'projekt' && projectId) {
            if (state.currentProject?.id !== projectId) await openProject(projectId);
            else if (!recordId) await showOverview();
            if (state.currentProject?.id !== projectId) {
                if (!state.dirty) await showProjects();
            }
            else if (sub === 'schacht' && recordId) await openRecord(recordId);
        } else await showProjects();
        // Gelöschtes Projekt oder gelöschter Schacht: Adresse an die tatsächlich gezeigte Ansicht angleichen.
        const actual = routeFor(state.view);
        if (location.hash !== actual) history.replaceState(history.state, '', actual);
    } finally { state.routing = false; }
}

// Zurück zur Herkunftsansicht über den Browserverlauf, damit die Zurück-Geste danach nicht wieder hinführt.
// Nur innerhalb desselben Dokuments: Nach einem Reload würde history.back() die App komplett neu laden.
export function navigateUp(target, fallback) {
    if (history.state?.from === target && history.state.document === DOCUMENT_ID) { history.back(); return; }
    return fallback();
}

export async function prepareNavigation(projectId = null) {
    await saveCurrent();
    if (state.dirty) return false;
    await refreshData(projectId);
    return !state.dirty;
}

export async function showProjects() {
    if (!await prepareNavigation()) return;
    state.current = null;
    state.currentProject = null;
    state.selected.clear();
    renderProjects();
    view('projects');
    renderStorageStatus();
}

export async function showOverview() {
    if (!await prepareNavigation(state.currentProject?.id)) return;
    if (!state.currentProject) return showProjects();
    renderOverview();
    view('overview');
}

export async function showTrash() {
    if (!await prepareNavigation()) return;
    renderTrash();
    view('trash');
}
