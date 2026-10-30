// Schachtübersicht: Suche, Filter, Status-Chips, Auswahl, Verschieben und Löschen.
import { STATUS_LABELS } from '../config.js';
import { moveRecordsToProject, moveRecordToTrash, restoreTrashRecord } from '../db.js';
import { backupStatus } from '../model.js';
import { dateDisplay } from '../export.js';
import { state } from './state.js';
import { escapeHtml, formatDateTime, ICON_DELETE, ICON_MOVE, $, $$ } from './dom.js';
import { showError, toast } from './feedback.js';
import { projectRecords, refreshData } from './navigation.js';

export const FILTER_SELECTS = ['#filter-gemeinde', '#filter-strasse'];

// Suche, Gemeinde und Strasse gelten für Liste und Status-Chips; der Status nur für die Liste,
// damit jeder Chip zeigt, wie viele Schächte er bei den übrigen Filtern ergäbe.
export function recordsWithoutStatusFilter() {
    // Vor dem Laden der Fuse-Komponente ist value noch undefined.
    const search = ($('#filter-search').value || '').trim().toLocaleLowerCase('de-CH');
    const gemeinde = $('#filter-gemeinde').value;
    const strasse = $('#filter-strasse').value;
    return projectRecords().filter(record => {
        const data = record.allgemein || {};
        return (!search || String(data.nummer || '').toLocaleLowerCase('de-CH').includes(search)) &&
            (!gemeinde || data.gemeinde === gemeinde) && (!strasse || data.strasse === strasse);
    });
}

export function filteredRecords(base = recordsWithoutStatusFilter()) {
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
export function projectValues(key, extra = []) {
    const values = [...extra, ...projectRecords().map(record => record.allgemein?.[key])].filter(Boolean);
    return [...new Set(values)].sort((a, b) => a.localeCompare(b, 'de-CH'));
}

export function fillSuggestionLists() {
    const options = values => values.map(item => `<option value="${escapeHtml(item)}">`).join('');
    $('#gemeinde-options').innerHTML = options(projectValues('gemeinde', [state.currentProject?.gemeinde]));
    $('#strasse-options').innerHTML = options(projectValues('strasse'));
}

export function fillFilterOptions() {
    const gemeinden = projectValues('gemeinde');
    const strassen = projectValues('strasse');
    const currentGemeinde = $('#filter-gemeinde').value;
    const currentStrasse = $('#filter-strasse').value;
    $('#filter-gemeinde').innerHTML = '<option value="">Alle Gemeinden</option>' + gemeinden.map(item => `<option ${item === currentGemeinde ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('');
    $('#filter-strasse').innerHTML = '<option value="">Alle Strassen</option>' + strassen.map(item => `<option ${item === currentStrasse ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('');
}

export function renderOverview() {
    if (!state.currentProject) return;
    const records = projectRecords();
    fillFilterOptions();
    const unfiltered = recordsWithoutStatusFilter();
    state.filteredRecords = filteredRecords(unfiltered);
    renderStatusChips(unfiltered);
    state.selected.forEach(id => { if (!records.some(record => record.id === id)) state.selected.delete(id); });
    $('#overview-title').textContent = state.currentProject.name;
    $('#project-context').textContent = [state.currentProject.nummer, state.currentProject.auftraggeber, state.currentProject.gemeinde].filter(Boolean).join(' · ') || 'Projekt';
    // «x von y» nur bei aktiver Suche, Filter oder Statusauswahl; sonst die blosse Anzahl.
    const filtered = Boolean(state.statusFilter || ($('#filter-search').value || '').trim() || FILTER_SELECTS.some(selector => $(selector).value));
    $('#overview-summary').textContent = filtered
        ? `${state.filteredRecords.length} von ${records.length} ${records.length === 1 ? 'Schacht' : 'Schächten'}`
        : `${records.length} ${records.length === 1 ? 'Schacht' : 'Schächte'}`;
    $('#records-empty').hidden = records.length > 0;
    $('#records-no-results').hidden = records.length === 0 || state.filteredRecords.length > 0;
    $('#records-table-wrap').hidden = state.filteredRecords.length === 0;
    $('#export-open').hidden = records.length === 0;
    // Leeres Projekt: «Schacht erfassen» nur gross in der Mitte, sonst oben rechts.
    $('#new-record-top').hidden = records.length === 0;
    renderBackupHint();
    $('#records-body').innerHTML = state.filteredRecords.map(record => {
        const data = record.allgemein || {};
        const number = escapeHtml(data.nummer || 'ohne Nummer');
        return `<tr data-open="record" data-id="${record.id}"><td><input type="checkbox" data-select-id="${record.id}" ${state.selected.has(record.id) ? 'checked' : ''} aria-label="Schacht ${number} auswählen"></td><td><button type="button" class="record-open" data-open-trigger aria-label="Schacht ${number} öffnen"><strong class="record-number">${escapeHtml(data.nummer || 'Ohne Nummer')}</strong><span class="record-meta">${escapeHtml(dateDisplay(data.aufnahmedatum) || 'Kein Aufnahmedatum')}</span></button></td><td>${escapeHtml([data.gemeinde, data.strasse].filter(Boolean).join(' · ') || '–')}</td><td><span class="status-badge status-badge--${record.status}">${escapeHtml(STATUS_LABELS[record.status])}</span></td><td>${escapeHtml(formatDateTime(record.updatedAt))}</td><td><div class="record-actions"><bkw-button variant="ghost" data-record-action="move" data-id="${record.id}" title="Verschieben" icon="arrow-right" hide-label>Schacht ${number} verschieben</bkw-button><bkw-button variant="ghost" class="button--danger" data-record-action="delete" data-id="${record.id}" title="Löschen" icon="trash" hide-label>Schacht ${number} löschen</bkw-button></div></td></tr>`;
    }).join('');
    $('#select-all').checked = state.filteredRecords.length > 0 && state.filteredRecords.every(record => state.selected.has(record.id));
    renderFilterToggle();
    renderSelectionBar();
}

export function renderBackupHint() {
    const projectId = state.currentProject.id;
    const { due, changed, days, lastBackupAt } = backupStatus(projectRecords(projectId), state.backups[projectId] || null);
    $('#backup-hint').hidden = !due;
    if (!due) return;
    const hint = $('#backup-hint');
    hint.headline = lastBackupAt ? `Letztes Backup vor ${days} Tagen` : `Noch kein Backup seit ${days} Tagen`;
    hint.text = `${changed} ${changed === 1 ? 'Schacht' : 'Schächte'} seither geändert. Die Daten liegen nur auf diesem Gerät.`;
}

export function renderStatusChips(records) {
    $$('[data-status-chip]').forEach(chip => {
        const status = chip.dataset.statusChip;
        chip.active = status === state.statusFilter;
        chip.querySelector('.count').textContent = String(status ? records.filter(record => record.status === status).length : records.length);
    });
}

export function renderFilterToggle() {
    const active = FILTER_SELECTS.filter(selector => $(selector).value).length;
    $('#filter-count').textContent = String(active);
    $('#filter-count').hidden = active === 0;
    // bkw-button reicht ARIA-Zustände nur über die Eigenschaft aria an den inneren Button weiter.
    $('#filter-toggle').aria = { 'aria-expanded': String(!$('#filter-panel').hidden) };
}

export function resetFilters() {
    $('#filter-search').value = '';
    FILTER_SELECTS.forEach(selector => { $(selector).value = ''; });
    state.statusFilter = '';
    renderOverview();
}

export function renderSelectionBar() {
    $('#selection-bar').hidden = state.selected.size === 0;
    $('#selection-count').textContent = String(state.selected.size);
}

export function openMoveDialog(ids) {
    const records = state.records.filter(record => ids.includes(record.id) && record.projectId === state.currentProject?.id);
    const targets = state.projects.filter(project => project.id !== state.currentProject?.id);
    if (!records.length) { toast('Keine Schächte zum Verschieben ausgewählt.'); return; }
    if (!targets.length) { toast('Kein anderes Zielprojekt vorhanden.'); return; }
    state.moveIds = records.map(record => record.id);
    $('#move-summary').textContent = `${records.length} ${records.length === 1 ? 'Schacht wird' : 'Schächte werden'} verschoben.`;
    $('#move-project').innerHTML = targets.map(project => `<option value="${project.id}">${escapeHtml([project.nummer, project.name].filter(Boolean).join(' · '))}</option>`).join('');
    $('#move-dialog').showModal();
}

export async function submitMove() {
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

// Ohne Rückfrage in den Papierkorb; «Rückgängig» holt den Schacht sofort zurück, danach bleibt er 30 Tage im Papierkorb.
export async function deleteRecord(id) {
    const record = state.records.find(item => item.id === id);
    if (!record) return;
    await moveRecordToTrash(id);
    state.selected.delete(id);
    if (state.current?.id === id) state.current = null;
    await refreshData(); renderOverview();
    toast(`Schacht ${record.allgemein?.nummer || 'ohne Nummer'} in den Papierkorb verschoben.`, {
        undo: async () => {
            await restoreTrashRecord(id);
            await refreshData();
            if (state.view === 'overview') renderOverview();
        }
    });
}
