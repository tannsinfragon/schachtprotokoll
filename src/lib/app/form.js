// Schacht-Formular: Anlegen, Füllen, Schrittnavigation, Autosave, Zustandsprüfung und Zusammenfassung.
import { OPTION_LABELS, SECTION_DEFAULTS, STEPS, ZUSTAND_GRUPPEN } from '../config.js';
import { RecordConflictError, recordGet, recordPut, recordSummary, settingGet, settingSet } from '../db.js';
import { newRecord, normaliseRecord, validationHints } from '../model.js';
import { dateDisplay } from '../export.js';
import { state } from './state.js';
import { escapeHtml, formatDateTime, getPath, setPath, optional, setOptionalText, $, $$ } from './dom.js';
import { showError, toast } from './feedback.js';
import { scrollToTop, view } from './navigation.js';
import { openProjectDialog, openRecordProjectDialog } from './projects.js';
import { fillSuggestionLists, renderOverview } from './overview.js';
import { renderLines } from './lines.js';
import { clearPhotoPreviews, photoUrl, renderPhotos } from './photos.js';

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
    if (state.dirty) return;
    const [preset, suggestions] = await Promise.all([
        settingGet('sectionPreset', SECTION_DEFAULTS),
        settingGet('suggestions', {})
    ]);
    const record = newRecord({
        projectId: state.currentProject.id,
        suggestions: { gemeinde: state.currentProject.gemeinde, visum: suggestions.visum },
        enabledSections: preset
    });
    await recordPut(record, { insertOnly: true });
    state.records.push(recordSummary(record));
    await openRecord(record.id);
    return state.current?.id === record.id;
}

// Der nächste Schacht verwendet die Projektgemeinde, das letzte Visum und die Strassenvorschläge des Projekts.
export async function createNextRecord() {
    const previous = state.current?.allgemein?.nummer;
    if (!await createRecord()) return;
    toast(`${previous ? `Schacht ${previous}` : 'Schacht'} gespeichert – neuer Schacht.`);
    $('#allgemein-nummer').focus();
}

export async function openRecord(id) {
    await saveCurrent();
    if (state.dirty) return;
    const record = await recordGet(id);
    if (state.dirty) return;
    if (!record || record.projectId !== state.currentProject?.id) { toast('Schacht wurde im geöffneten Projekt nicht gefunden.'); return; }
    await displayRecord(record);
}

export async function displayRecord(record) {
    state.current = normaliseRecord(record);
    let lastStep = state.current.currentStep;
    try { lastStep = Number(localStorage.getItem(`schachtprotokoll.schritt.${record.id}`)) || lastStep; } catch { /* Gerätespeicher verweigert */ }
    state.currentStep = activeSteps(state.current).some(step => step.number === lastStep) ? lastStep : 1;
    state.dirty = false;
    state.recordConflict = false;
    $('#record-compare').hidden = true;
    updateSaveStatus('Gespeichert', 'saved');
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
    $$('[data-section-toggle]').forEach(input => { input.checked = state.current.enabledSections[input.dataset.sectionToggle] !== false; });
    renderConditions();
    renderLines();
    clearPhotoPreviews();
    await state.sketch.load(state.current.skizze);
    $('#sketch-grid').checked = state.current.skizze.grid !== false;
    syncSegmented();
    fillSuggestionLists();
    updateNumberHint();
}

export function renderForm() {
    if (!state.current) return;
    renderFormHeading();
    renderStepNavigation();
}

export function renderFormHeading() {
    const general = state.current.allgemein;
    const title = general.nummer ? `Schacht ${general.nummer}` : 'Schacht ohne Nummer';
    if (!setOptionalText('#form-title', title)) {
        $('#form-view').removeAttribute('aria-labelledby');
        $('#form-view').setAttribute('aria-label', title);
    }
    // Das Projekt steht im Zurück-Button, darunter nur der Ort des Schachts.
    setOptionalText('#form-back-label', state.currentProject?.name || 'Übersicht');
    const location = [general.gemeinde, general.strasse].filter(Boolean).join(' · ');
    const locationLabel = setOptionalText('#form-location', location);
    if (locationLabel) locationLabel.hidden = !location;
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
    $$('.form-step').forEach(section => {
        const number = Number(section.dataset.step);
        const hide = number !== state.currentStep;
        if (!section.hidden && hide && (number === 7 || number === 8)) clearPhotoPreviews();
        section.hidden = hide;
    });
    if (state.currentStep === 7 && $('#photos-grid').childElementCount !== state.current.fotos.length) renderPhotos();
    // Zählung über die aktiven Schritte: Ausgeblendete Bereiche zählen weder für die Position noch für den Fortschritt.
    const index = steps.findIndex(step => step.number === state.currentStep);
    const position = index + 1;
    setOptionalText('#step-counter', `Schritt ${position} von ${steps.length}`);
    const bar = optional('#progress-bar');
    if (bar) bar.style.width = `${position / steps.length * 100}%`;
    const track = optional('#progress-track');
    if (track) {
        track.setAttribute('aria-valuemax', String(steps.length));
        track.setAttribute('aria-valuenow', String(position));
        track.setAttribute('aria-valuetext', `Schritt ${position} von ${steps.length}: ${steps[index].title}`);
    }
    const progress = new Map(steps.map(step => [step.number, stepProgress(step)]));
    $('#step-list').innerHTML = steps.map(step => {
        const { text, complete } = progress.get(step.number);
        return `<li><button type="button" data-go-step="${step.number}" class="${step.number === state.currentStep ? 'is-active' : ''}"${step.number === state.currentStep ? ' aria-current="step"' : ''}><span class="step-number${complete ? ' is-complete' : ''}">${String(step.number).padStart(2, '0')}</span><span class="step-label">${escapeHtml(step.label)}</span><span class="step-status">${escapeHtml(text)}</span></button></li>`;
    }).join('');
    $('#step-picker').innerHTML = steps.map((step, stepIndex) => {
        const { text } = progress.get(step.number);
        return `<option value="${step.number}"${step.number === state.currentStep ? ' selected' : ''}>${stepIndex + 1}. ${escapeHtml(step.label)}${text ? ` (${escapeHtml(text)})` : ''}</option>`;
    }).join('');
    const dots = optional('#step-position');
    if (dots) dots.innerHTML = steps.map(step => `<span class="${step.number === state.currentStep ? 'is-active' : ''}"></span>`).join('');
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
    try { localStorage.setItem(`schachtprotokoll.schritt.${state.current.id}`, String(number)); } catch { /* Gerätespeicher verweigert */ }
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

function updateSaveStatus(message, status) {
    const element = setOptionalText('#save-status', message);
    if (!element) return;
    element.classList.toggle('save-status--saving', status === 'saving');
    element.classList.toggle('save-status--error', status === 'error');
}

export function editField(field) {
    if (!state.current) return;
    const path = field.dataset.field;
    const previous = getPath(state.current, path) ?? '';
    // Beim Fokuswechsel folgt auf input häufig change mit demselben Wert. Ein erneuter
    // Aufbau der Schrittliste zwischen pointerdown und click entfernt das angetippte Ziel.
    if (previous === field.value) return;
    setPath(state.current, path, field.value);
    if (path === 'allgemein.nummer') updateNumberHint();
    if (['allgemein.nummer', 'allgemein.gemeinde', 'allgemein.strasse'].includes(path)) renderFormHeading();
    const progressChanged = !field.hasAttribute('data-optional') &&
        Boolean(String(previous).trim()) !== Boolean(field.value.trim());
    markEdited(progressChanged || state.currentStep === 8);
}

export function markEdited(updateSteps = true) {
    if (!state.current) return;
    state.dirty = true;
    clearTimeout(state.autosaveTimer);
    if (!state.recordConflict) {
        updateSaveStatus('Speichert …', 'saving');
        state.autosaveTimer = setTimeout(() => saveCurrent(), 500);
    }
    // Leitungen, Fotos, Zustand und Skizze ändern den Ausfüllstand, ohne über renderForm zu laufen.
    if (updateSteps) renderStepNavigation();
}

export async function saveCurrent() {
    clearTimeout(state.autosaveTimer);
    if (!state.current) return;
    while (state.saving) await state.saving;
    if (!state.dirty || state.recordConflict) return;
    state.saving = persistCurrent();
    try { await state.saving; } finally { state.saving = null; }
}

export async function captureSketch(record) {
    const revision = state.sketch.revision;
    if (revision !== state.sketch.savedRevision) {
        const sketchData = state.sketch.serialize();
        const image = await state.sketch.toBlob();
        if (!image) throw new Error('Das Skizzenbild konnte nicht gespeichert werden.');
        Object.assign(record.skizze, sketchData, { image });
    }
    return revision;
}

async function persistCurrent() {
    const record = state.current;
    state.dirty = false;
    try {
        const revision = await captureSketch(record);
        record.updatedAt = new Date().toISOString();
        record._recordRevision = await recordPut(record, { requireCurrent: true });
        state.sketch.savedRevision = revision;
        await Promise.all([
            settingSet('sectionPreset', record.enabledSections),
            settingSet('suggestions', { visum: record.allgemein?.visum || '' })
        ]);
        const index = state.records.findIndex(item => item.id === record.id);
        if (index >= 0) state.records[index] = recordSummary(record);
        if (!state.dirty) {
            updateSaveStatus(`Gespeichert ${new Date().toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })}`, 'saved');
        }
    } catch (error) {
        state.dirty = true;
        if (error instanceof RecordConflictError) {
            state.recordConflict = true;
            $('#record-compare').hidden = false;
        }
        updateSaveStatus('Nicht gespeichert', 'error');
        showError(error);
    }
}

export function updateNumberHint() {
    if (!state.current) return;
    const hints = validationHints(state.current, state.records).filter(hint => hint.field === 'allgemein.nummer');
    const hint = setOptionalText('#nummer-hint', hints.map(item => item.text).join(' '));
    const field = $('#allgemein-nummer');
    field?.setAttribute('aria-invalid', String(hints.length > 0));
    if (field && !hint) field.removeAttribute('aria-describedby');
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
        parts.push(`<ul class="review-lines">${record.leitungen.map(line => `<li><strong>${escapeHtml(line.nr || '–')}</strong> ${escapeHtml([line.richtung, line.tiefe && `${line.tiefe} cm`, line.profil, line.material, line.nennweite && `NW ${line.nennweite}`, line.funktion].filter(Boolean).join(' · ') || 'Ohne Angaben')}</li>`).join('')}</ul>`);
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
        const shown = record.fotos.slice(0, 5).map((_, index) => `<img src="${photoUrl(index)}" alt="Foto ${index + 1}">`).join('');
        const more = Math.max(0, record.fotos.length - 5);
        parts.push(`<div class="review-media">${shown}${more > 0 ? `<span>+${more}</span>` : ''}</div>`);
    }
    return parts.join('') || '<p class="review-empty">Nichts erfasst.</p>';
}

export function renderReview() {
    if (!state.current) return;
    const steps = activeSteps().filter(step => step.id !== 'kontrolle');
    const hints = validationHints(state.current, state.records);
    setOptionalText('#review-meta', `Zuletzt gespeichert ${formatDateTime(state.current.updatedAt)} · ${steps.length - 1} von 6 Bereichen aktiv`);
    // Hinweise ohne Sprung-Button: in den Schritt geht es über die Schrittliste oder «Bearbeiten» in der Karte.
    const hintArea = optional('#review-hints');
    if (hintArea) hintArea.innerHTML = hints.length ? hints.map(hint => `<bkw-banner class="review-hint" variant="inline" semantic="info" headline="${escapeHtml(hint.text)}"></bkw-banner>`).join('') : '<bkw-banner class="review-hint" variant="inline" semantic="success" headline="Keine Prüfhinweise."></bkw-banner>';
    const content = optional('#review-content');
    if (content) content.innerHTML = steps.map(step => `<section class="review-card" aria-label="${escapeHtml(step.title)}"><div class="review-card__head"><h3>${escapeHtml(step.title)}</h3><bkw-button variant="ghost" data-go-step="${step.number}">Bearbeiten</bkw-button></div>${reviewStepBody(step)}</section>`).join('');
}
