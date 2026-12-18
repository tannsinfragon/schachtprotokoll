// Papierkorb: Wiederherstellen und endgültiges Löschen.
import { TRASH_RETENTION_DAYS } from '../config.js';
import { purgeTrashProject, restoreTrashProject, restoreTrashRecord, trashDelete, trashExpiry } from '../db.js';
import { state } from './state.js';
import { escapeHtml, setOptionalText, $ } from './dom.js';
import { askConfirmation, showError, toast } from './feedback.js';
import { refreshData } from './navigation.js';

export function renderTrash() {
    const trashedProjectIds = new Set(state.projectTrash.map(project => project.id));
    const standaloneRecords = state.trash.filter(record => !trashedProjectIds.has(record.projectId));
    const empty = state.trash.length === 0 && state.projectTrash.length === 0;
    setOptionalText('#trash-retention', `${TRASH_RETENTION_DAYS} Tage Aufbewahrung`);
    $('#trash-empty').hidden = !empty;
    $('#trash-projects-section').hidden = state.projectTrash.length === 0;
    $('#trash-records-section').hidden = standaloneRecords.length === 0;
    $('#project-trash-list').innerHTML = state.projectTrash.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt))).map(project => {
        const expiry = new Date(trashExpiry('projectTrash', project, state.trashRetention));
        const recordCount = state.trash.filter(record => record.projectId === project.id).length;
        return `<article class="trash-item"><div><h3>${escapeHtml(project.name)}</h3><p>${escapeHtml(project.nummer || 'Ohne Projektnummer')} · ${recordCount} zugehörige Schächte · endgültige Löschung ab ${expiry.toLocaleDateString('de-CH')}</p></div><div class="trash-item__actions"><bkw-button variant="secondary" data-project-trash-action="restore" data-id="${escapeHtml(project.id)}">Wiederherstellen</bkw-button><bkw-button variant="secondary" class="button--danger" data-project-trash-action="purge" data-id="${escapeHtml(project.id)}">Endgültig löschen</bkw-button></div></article>`;
    }).join('');
    $('#trash-list').innerHTML = standaloneRecords.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt))).map(record => {
        const data = record.allgemein || {};
        const project = state.projects.find(item => item.id === record.projectId);
        const expiry = new Date(trashExpiry('trash', record, state.trashRetention));
        return `<article class="trash-item"><div><h3>Schacht ${escapeHtml(data.nummer || 'ohne Nummer')}</h3><p>${escapeHtml(project?.name || 'Projekt nicht verfügbar')} · ${escapeHtml([data.gemeinde, data.strasse].filter(Boolean).join(' · ') || 'Ohne Ortsangabe')} · endgültige Löschung ab ${expiry.toLocaleDateString('de-CH')}</p></div><div class="trash-item__actions"><bkw-button variant="secondary" data-trash-action="restore" data-id="${escapeHtml(record.id)}">Wiederherstellen</bkw-button><bkw-button variant="secondary" class="button--danger" data-trash-action="purge" data-id="${escapeHtml(record.id)}">Endgültig löschen</bkw-button></div></article>`;
    }).join('');
}

export async function restoreRecord(id) {
    const record = state.trash.find(item => item.id === id);
    const number = String(record?.allgemein?.nummer || '').trim().toLocaleLowerCase('de-CH');
    const duplicate = number && state.records.some(item => item.projectId === record?.projectId && String(item.allgemein?.nummer || '').trim().toLocaleLowerCase('de-CH') === number);
    if (duplicate) { showError(new Error('Die Schacht-Nummer ist im zugehörigen Projekt bereits vorhanden.')); return; }
    await restoreTrashRecord(id); await refreshData(); renderTrash(); toast('Schacht wiederhergestellt.');
}

export async function purgeRecord(id) {
    if (!await askConfirmation({ title: 'Schacht endgültig löschen', message: 'Dieser Vorgang kann nicht rückgängig gemacht werden.', confirmLabel: 'Endgültig löschen' })) return;
    await trashDelete(id); await refreshData(); renderTrash(); toast('Schacht endgültig gelöscht.');
}

export async function restoreProject(id) {
    await restoreTrashProject(id); await refreshData(); renderTrash(); toast('Projekt wiederhergestellt.');
}

export async function purgeProject(id) {
    if (!await askConfirmation({ title: 'Projekt endgültig löschen', message: 'Projekt und zugehörige Schächte werden endgültig gelöscht. Dieser Vorgang kann nicht rückgängig gemacht werden.', confirmLabel: 'Endgültig löschen' })) return;
    await purgeTrashProject(id); await refreshData(); renderTrash(); toast('Projekt und zugehörige Schächte endgültig gelöscht.');
}
