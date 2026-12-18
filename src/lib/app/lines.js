// Leitungen: Tabelle und Leitungsdialog.
import { createId, numberLines } from '../model.js';
import { state } from './state.js';
import { escapeHtml, setOptionalText, $ } from './dom.js';
import { removeWithUndo } from './feedback.js';
import { markEdited, syncSegmented } from './form.js';

// Spalten der Leitungstabelle; Spalten ohne einen einzigen Wert werden ausgeblendet. Nr und Aktionen bleiben immer.
const LINE_COLUMNS = [['richtung', 'Richtung'], ['tiefe', 'D-'], ['profil', 'Profil'], ['material', 'Material'], ['nennweite', 'NW'], ['funktion', 'Funktion']];
const LINE_FIELDS = ['richtung', 'tiefe', 'profil', 'material', 'nennweite', 'funktion', 'art', 'betrieb', 'hydraulik', 'notiz'];

export function renderLines() {
    const lines = state.current?.leitungen || [];
    $('#lines-empty').hidden = lines.length > 0;
    $('#lines-wrap').hidden = lines.length === 0;
    const columns = LINE_COLUMNS.filter(([key]) => lines.some(line => String(line[key] ?? '').trim()));
    $('#lines-head').innerHTML = `<th>Nr</th>${columns.map(([, label]) => `<th>${label}</th>`).join('')}<th><span class="sr-only">Aktionen</span></th>`;
    // Die ganze Zeile öffnet den Leitungsdialog (Tippen bzw. Doppelklick); die Icons bleiben als feste Spalte rechts sichtbar.
    $('#lines-body').innerHTML = lines.map(line => {
        const label = `Leitung ${escapeHtml(line.nr || 'ohne Richtung')}`;
        return `<tr data-open="line" data-id="${escapeHtml(line.id)}"><td><strong>${escapeHtml(line.nr || '–')}</strong></td>${columns.map(([key]) => `<td>${escapeHtml(line[key])}</td>`).join('')}<td class="lines-actions"><div class="record-actions"><bkw-button variant="ghost" data-line-action="edit" data-id="${escapeHtml(line.id)}" title="Bearbeiten" icon="pencil-box" hide-label>${label} bearbeiten</bkw-button><bkw-button variant="ghost" class="button--danger" data-line-action="delete" data-id="${escapeHtml(line.id)}" title="Löschen" icon="trash" hide-label>${label} löschen</bkw-button></div></td></tr>`;
    }).join('');
}

export function openLineDialog(line = null) {
    setOptionalText('#line-dialog-title', line ? 'Leitung bearbeiten' : 'Leitung erfassen');
    $('#line-id').value = line?.id || '';
    const material = $('#line-material');
    material.querySelector('option[data-previous-material]')?.remove();
    const previousMaterial = String(line?.material ?? '');
    if (previousMaterial && ![...material.options].some(option => option.value === previousMaterial)) {
        // Werte aus älteren Importen dürfen beim Bearbeiten nicht verloren gehen.
        const option = document.createElement('option');
        option.value = previousMaterial;
        option.textContent = previousMaterial;
        option.dataset.previousMaterial = 'true';
        material.append(option);
    }
    LINE_FIELDS.forEach(key => { $(`#line-${key}`).value = line?.[key] ?? ''; });
    syncSegmented();
    $('#line-dialog').showModal();
}

export function saveLine() {
    const id = $('#line-id').value || createId();
    const index = state.current.leitungen.findIndex(item => item.id === id);
    const line = { ...state.current.leitungen[index], id };
    LINE_FIELDS.forEach(key => { line[key] = $(`#line-${key}`).value.trim(); });
    if (index >= 0) state.current.leitungen[index] = line; else state.current.leitungen.push(line);
    state.current.leitungen = numberLines(state.current.leitungen);
    $('#line-dialog').close();
    renderLines();
    markEdited();
}

export function deleteLine(id) {
    const nr = state.current.leitungen.find(line => line.id === id)?.nr;
    removeWithUndo('leitungen', id, `Leitung ${nr || 'ohne Richtung'} gelöscht.`, () => {
        state.current.leitungen = numberLines(state.current.leitungen);
        renderLines(); markEdited();
    });
}
