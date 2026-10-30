// Schacht-Formular: Anlegen, Füllen, Schrittnavigation, Autosave, Zustandsprüfung und Zusammenfassung.
import { OPTION_LABELS, SECTION_DEFAULTS, STATUS, STATUS_ICONS, STATUS_LABELS, STEPS, ZUSTAND_GRUPPEN } from '../config.js';
import { recordPut, settingGet, settingSet } from '../db.js';
import { newRecord, suggestionsFromRecord, validationHints } from '../model.js';
import { dateDisplay } from '../export.js';
import { state } from './state.js';
import { escapeHtml, formatDateTime, getPath, tagContent, $, $$ } from './dom.js';
import { showError, toast } from './feedback.js';
import { refreshData, scrollToTop, view } from './navigation.js';
import { openProjectDialog, openRecordProjectDialog } from './projects.js';
import { fillSuggestionLists, renderOverview } from './overview.js';
import { renderLines } from './lines.js';
import { renderPhotos } from './photos.js';

export function activeSteps(record = state.current) {
    if (!record) return STEPS;
    return STEPS.filter(step => step.always || record.enabledSections?.[step.id] !== false);
}

export async function createRecord() {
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
export async function createNextRecord() {
    const previous = state.current?.allgemein?.nummer;
    await createRecord();
    toast(`${previous ? `Schacht ${previous}` : 'Schacht'} gespeichert – neuer Schacht.`);
    $('#allgemein-nummer').focus();
}

export async function openRecord(id) {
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
export function segmentedSelect(input) { return input.closest('.segmented-field').querySelector('select[data-segmented]'); }

export function setSegmentedValue(input, value) {
    const select = segmentedSelect(input);
    select.value = value;
    syncSegmentedField(select);
    select.dispatchEvent(new Event('change', { bubbles: true }));
}

function syncSegmentedField(select) {
    const field = select.closest('.segmented-field');
    field.querySelectorAll('[data-segmented-option]').forEach(input => { input.checked = input.value === select.value; });
    // Kurze Buttons wie «MW»: Der Langtext der gewählten Option steht darunter.
    const hint = field.querySelector('[data-segmented-hint]');
    if (hint) hint.textContent = select.value ? select.selectedOptions[0].textContent : '';
}

export function syncSegmented() { $$('select[data-segmented]').forEach(syncSegmentedField); }

export async function fillForm() {
    $$('[data-field]').forEach(element => {
        const value = getPath(state.current, element.dataset.field);
        element.value = value ?? '';
    });
    renderRecordStatus();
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

export function renderForm() {
    if (!state.current) return;
    const general = state.current.allgemein;
    $('#form-title').textContent = general.nummer ? `Schacht ${general.nummer}` : 'Schacht ohne Nummer';
    // Das Projekt steht im Zurück-Button, darunter nur der Ort des Schachts.
    $('#form-back-label').textContent = state.currentProject?.name || 'Übersicht';
    const location = [general.gemeinde, general.strasse].filter(Boolean).join(' · ');
    $('#form-location').textContent = location;
    $('#form-location').hidden = !location;
    renderRecordStatus();
    renderStepNavigation();
    if (state.currentStep === 8) renderReview();
}

// Status als Badge neben dem Titel; die Auswahl zum Ändern steht in Schritt 8.
export function renderRecordStatus() {
    const { status } = state.current;
    $('#record-status').value = status;
    $('#form-status').innerHTML = tagContent(STATUS_LABELS[status], STATUS_ICONS[status]);
}

// Ausfüllstand eines Schritts für Schrittliste und Schrittauswahl. Es gibt keine Pflichtfelder:
// «vollständig» heisst nur, dass alles erfasst ist, nicht dass etwas fehlen darf.
export function stepProgress(step, record = state.current) {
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
    // Bemerkungsfelder (data-optional) sind freiwillig und zählen nicht zum Ausfüllstand.
    const fields = [...new Set($$(`.form-step[data-step="${step.number}"] [data-field]:not([data-optional])`).map(element => element.dataset.field))];
    return count(fields.filter(field => String(getPath(record, field) ?? '').trim()).length, fields.length);
}

export function renderStepNavigation() {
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
        return `<li><button type="button" data-go-step="${step.number}" class="${step.number === state.currentStep ? 'is-active' : ''}"${step.number === state.currentStep ? ' aria-current="step"' : ''}><span class="step-number${complete ? ' is-complete' : ''}">${String(step.number).padStart(2, '0')}</span><span class="step-label">${escapeHtml(step.label)}</span><span class="step-status">${escapeHtml(text)}</span></button></li>`;
    }).join('');
    $('#step-picker').innerHTML = steps.map((step, stepIndex) => {
        const { text } = progress.get(step.number);
        return `<option value="${step.number}"${step.number === state.currentStep ? ' selected' : ''}>${stepIndex + 1}. ${escapeHtml(step.label)}${text ? ` (${escapeHtml(text)})` : ''}</option>`;
    }).join('');
    $('#step-position').innerHTML = steps.map(step => `<span class="${step.number === state.currentStep ? 'is-active' : ''}"></span>`).join('');
    $('#previous-step').disabled = index <= 0;
    // Im letzten Schritt steht die Hauptaktion des Feldablaufs fest in der Navigation statt unter der Zusammenfassung.
    $('#next-step').hidden = index >= steps.length - 1;
    $('#next-record').hidden = index < steps.length - 1;
    if (state.currentStep === 8) renderReview();
}

export async function goToStep(number) {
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

export function adjacentStep(direction) {
    const steps = activeSteps();
    const index = steps.findIndex(step => step.number === state.currentStep);
    const target = steps[index + direction];
    if (target) goToStep(target.number);
}

export function markEdited() {
    if (!state.current) return;
    if ([STATUS.NEW, STATUS.EXPORTED].includes(state.current.status)) {
        state.current.status = STATUS.EDITING;
        renderRecordStatus();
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

export async function saveCurrent() {
    clearTimeout(state.autosaveTimer);
    if (!state.current) return;
    while (state.saving) await state.saving;
    if (!state.dirty) return;
    state.saving = persistCurrent();
    try { await state.saving; } finally { state.saving = null; }
}

export async function persistCurrent() {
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

export function updateNumberHint() {
    if (!state.current) return;
    const hints = validationHints(state.current, state.records).filter(hint => hint.field === 'allgemein.nummer');
    $('#nummer-hint').textContent = hints.map(hint => hint.text).join(' ');
    $('#allgemein-nummer')?.setAttribute('aria-invalid', String(hints.length > 0));
}

export function renderConditions() {
    $$('[data-condition-group]').forEach(input => { input.checked = (state.current?.zustandspruefung?.gruppen?.[input.dataset.conditionGroup] || []).includes(input.value); });
    $$('input[name="damage-level"]').forEach(input => { input.checked = input.value === (state.current?.zustandspruefung?.schadenstufe || ''); });
}

// Erfasste Formularwerte eines Schritts als [Beschriftung, Anzeigetext]. Beschriftung und Optionstext
// kommen aus dem Formular selbst, damit die Zusammenfassung nie von den Feldern abweicht.
export function stepFieldValues(stepNumber) {
    return $$(`.form-step[data-step="${stepNumber}"] [data-field]`).map(element => {
        const value = String(getPath(state.current, element.dataset.field) ?? '').trim();
        if (!value) return null;
        const label = element.closest('.segmented-field')?.querySelector('legend')?.textContent || element.closest('label')?.querySelector('span')?.textContent || '';
        const text = element.tagName === 'SELECT' ? element.selectedOptions[0]?.textContent || value : element.type === 'date' ? dateDisplay(value) : value;
        return [label, text];
    }).filter(Boolean);
}

export function reviewList(rows) {
    return `<dl class="review-list">${rows.map(([label, text]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(text)}</dd>`).join('')}</dl>`;
}

export function reviewStepBody(step) {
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

export function renderReview() {
    if (!state.current) return;
    const steps = activeSteps().filter(step => step.id !== 'kontrolle');
    const stepForField = field => steps.find(step => field.startsWith(`${step.id}.`));
    const hints = validationHints(state.current, state.records);
    $('#review-meta').textContent = `Zuletzt gespeichert ${formatDateTime(state.current.updatedAt)} · ${steps.length - 1} von 6 Bereichen aktiv`;
    $('#review-hints').innerHTML = hints.length ? hints.map(hint => {
        const step = stepForField(hint.field);
        return `<bkw-banner class="review-hint" variant="inline" semantic="info" headline="${escapeHtml(hint.text)}">${step ? `<bkw-button slot="link" variant="secondary" size="sm" data-go-step="${step.number}">Zu «${escapeHtml(step.title)}»</bkw-button>` : ''}</bkw-banner>`;
    }).join('') : '<bkw-banner class="review-hint" variant="inline" semantic="success" headline="Keine Prüfhinweise."></bkw-banner>';
    $('#review-content').innerHTML = steps.map(step => `<section class="review-card" aria-label="${escapeHtml(step.title)}"><div class="review-card__head"><h3>${escapeHtml(step.title)}</h3><bkw-button variant="ghost" data-go-step="${step.number}">Bearbeiten</bkw-button></div>${reviewStepBody(step)}</section>`).join('');
}
