import { APP_VERSION, OPTION_LABELS, SECTION_DEFAULTS, STATUS, STATUS_LABELS, STEPS, ZUSTAND_GRUPPEN } from './config.js';
import {
    cleanupTrash, moveRecordToTrash, openDatabase, recordPut, recordsAll, recordsPutMany,
    restoreTrashRecord, settingGet, settingSet, trashAll, trashDelete
} from './db.js';
import {
    legacyPayloadRecords, migrateLegacyRecord, newRecord, nextShaftNumber, normaliseRecord,
    suggestionsFromRecord, validationHints
} from './model.js';
import { SketchPad } from './sketch.js';
import {
    completeZipBlob, downloadBlob, jsonBlob, pdfBlob, recordFilename, safeFilename,
    separatePdfZipBlob, xlsxBlob
} from './export.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => Array.from(document.querySelectorAll(selector));
const state = {
    records: [], trash: [], current: null, currentStep: 1, selected: new Set(),
    autosaveTimer: null, dirty: false, saving: false, sketch: null, photoUrls: [],
    cameraStream: null, previewBlob: null, previewUrl: null, filteredRecords: [], toastTimer: null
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

async function refreshData() {
    [state.records, state.trash] = await Promise.all([recordsAll(), trashAll()]);
    state.records = state.records.map(normaliseRecord);
    $('#trash-count').textContent = String(state.trash.length);
}

function activeSteps(record = state.current) {
    if (!record) return STEPS;
    return STEPS.filter(step => step.always || record.enabledSections?.[step.id] !== false);
}

function view(name) {
    $('#overview-view').hidden = name !== 'overview';
    $('#trash-view').hidden = name !== 'trash';
    $('#form-view').hidden = name !== 'form';
    window.scrollTo({ top: 0, behavior: 'instant' });
}

async function showOverview() {
    await saveCurrent(true);
    await refreshData();
    renderOverview();
    view('overview');
}

async function showTrash() {
    await saveCurrent(true);
    await refreshData();
    renderTrash();
    view('trash');
}

async function createRecord() {
    await saveCurrent(true);
    const [preset, suggestions] = await Promise.all([
        settingGet('sectionPreset', SECTION_DEFAULTS),
        settingGet('suggestions', {})
    ]);
    const record = newRecord({ suggestions, enabledSections: preset, nummer: nextShaftNumber(state.records) });
    await recordPut(record);
    state.records.push(record);
    openRecord(record.id);
}

async function openRecord(id) {
    await saveCurrent(true);
    await refreshData();
    const record = state.records.find(item => item.id === id);
    if (!record) { toast('Schacht wurde nicht gefunden.'); return; }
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
    const general = state.current.allgemein;
    $('#form-title').textContent = general.nummer ? `Schacht ${general.nummer}` : 'Schacht ohne Nummer';
    $('#form-location').textContent = [general.gemeinde, general.strasse].filter(Boolean).join(' · ') || 'Neuer Schacht';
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
    await saveCurrent(true);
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
    $('#save-status').style.color = 'var(--warning)';
    clearTimeout(state.autosaveTimer);
    state.autosaveTimer = setTimeout(() => saveCurrent(), 500);
}

async function saveCurrent(force = false) {
    clearTimeout(state.autosaveTimer);
    if (!state.current || state.saving || (!state.dirty && !force)) return;
    if (!state.dirty && force) return;
    state.saving = true;
    try {
        const sketchData = state.sketch.serialize();
        state.current.skizze.strokes = sketchData.strokes;
        state.current.skizze.grid = sketchData.grid;
        state.current.skizze.image = await state.sketch.toBlob();
        state.current.currentStep = state.currentStep;
        state.current.updatedAt = new Date().toISOString();
        await recordPut(state.current);
        await Promise.all([
            settingSet('sectionPreset', state.current.enabledSections),
            settingSet('suggestions', suggestionsFromRecord(state.current))
        ]);
        const index = state.records.findIndex(item => item.id === state.current.id);
        if (index >= 0) state.records[index] = structuredClone(state.current);
        state.dirty = false;
        $('#save-status').textContent = `Gespeichert ${new Date().toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })}`;
        $('#save-status').style.color = 'var(--success)';
    } catch (error) {
        $('#save-status').textContent = 'Nicht gespeichert';
        $('#save-status').style.color = 'var(--danger)';
        showError(error);
    } finally { state.saving = false; }
}

function updateNumberHint() {
    if (!state.current) return;
    const hints = validationHints(state.current, state.records).filter(hint => hint.field === 'allgemein.nummer');
    $('#nummer-hint').textContent = hints.map(hint => hint.text).join(' ');
}

function filteredRecords() {
    const search = $('#filter-search').value.trim().toLocaleLowerCase('de-CH');
    const gemeinde = $('#filter-gemeinde').value;
    const strasse = $('#filter-strasse').value;
    const status = $('#filter-status').value;
    const sort = $('#list-sort').value;
    const records = state.records.filter(record => {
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
    const gemeinden = [...new Set(state.records.map(record => record.allgemein?.gemeinde).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de-CH'));
    const strassen = [...new Set(state.records.map(record => record.allgemein?.strasse).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de-CH'));
    const currentGemeinde = $('#filter-gemeinde').value;
    const currentStrasse = $('#filter-strasse').value;
    $('#filter-gemeinde').innerHTML = '<option value="">Alle Gemeinden</option>' + gemeinden.map(item => `<option ${item === currentGemeinde ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('');
    $('#filter-strasse').innerHTML = '<option value="">Alle Strassen</option>' + strassen.map(item => `<option ${item === currentStrasse ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('');
}

function renderOverview() {
    fillFilterOptions();
    state.filteredRecords = filteredRecords();
    state.selected.forEach(id => { if (!state.records.some(record => record.id === id)) state.selected.delete(id); });
    $('#overview-summary').textContent = `${state.filteredRecords.length} von ${state.records.length} ${state.records.length === 1 ? 'Schacht' : 'Schächten'}`;
    $('#records-empty').hidden = state.records.length > 0;
    $('#records-table-wrap').hidden = state.records.length === 0;
    $('#records-body').innerHTML = state.filteredRecords.map(record => {
        const data = record.allgemein || {};
        return `<tr><td><input type="checkbox" data-select-id="${record.id}" ${state.selected.has(record.id) ? 'checked' : ''} aria-label="Schacht ${escapeHtml(data.nummer || 'ohne Nummer')} auswählen"></td><td><strong class="record-number">${escapeHtml(data.nummer || 'Ohne Nummer')}</strong><span class="record-meta">${escapeHtml(data.aufnahmedatum || 'Kein Aufnahmedatum')}</span></td><td>${escapeHtml([data.gemeinde, data.strasse].filter(Boolean).join(' · ') || '–')}</td><td><span class="status-badge status-badge--${record.status}">${escapeHtml(STATUS_LABELS[record.status])}</span></td><td>${escapeHtml(formatDateTime(record.updatedAt))}</td><td><div class="record-actions"><button class="button button--quiet" type="button" data-record-action="open" data-id="${record.id}">Öffnen</button><button class="button button--danger" type="button" data-record-action="delete" data-id="${record.id}">Löschen</button></div></td></tr>`;
    }).join('');
    $('#select-all').checked = state.filteredRecords.length > 0 && state.filteredRecords.every(record => state.selected.has(record.id));
    renderSelectionBar();
}

function renderSelectionBar() {
    $('#selection-bar').hidden = state.selected.size === 0;
    $('#selection-count').textContent = String(state.selected.size);
}

function renderTrash() {
    $('#trash-empty').hidden = state.trash.length > 0;
    $('#trash-list').innerHTML = state.trash.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt))).map(record => {
        const data = record.allgemein || {};
        const expiry = new Date(Date.parse(record.deletedAt) + 30 * 86400000);
        return `<article class="trash-item"><div><h3>Schacht ${escapeHtml(data.nummer || 'ohne Nummer')}</h3><p>${escapeHtml([data.gemeinde, data.strasse].filter(Boolean).join(' · ') || 'Ohne Ortsangabe')} · endgültige Löschung ab ${expiry.toLocaleDateString('de-CH')}</p></div><div class="trash-item__actions"><button class="button button--quiet" data-trash-action="restore" data-id="${record.id}" type="button">Wiederherstellen</button><button class="button button--danger" data-trash-action="purge" data-id="${record.id}" type="button">Endgültig löschen</button></div></article>`;
    }).join('');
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

function deleteLine(id) {
    if (!confirm('Leitung löschen?')) return;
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

async function importNextRecord(raw) {
    const copy = structuredClone(raw);
    copy.id = crypto.randomUUID();
    copy.status = STATUS.EDITING;
    copy.lastExportedAt = null;
    if (typeof copy.skizze?.image === 'string') copy.skizze.image = dataUrlToBlob(copy.skizze.image);
    copy.fotos = (copy.fotos || []).map((photo, index) => {
        const blob = photo.blob instanceof Blob ? photo.blob : dataUrlToBlob(photo.data);
        return blob ? { id: crypto.randomUUID(), name: photo.name || `foto_${index + 1}`, type: photo.type || blob.type, order: index, blob } : null;
    }).filter(Boolean);
    return normaliseRecord(copy);
}

function dataUrlToBlob(dataUrl) {
    if (!dataUrl || typeof dataUrl !== 'string') return null;
    const [meta, payload] = dataUrl.split(',', 2);
    const mime = /data:([^;]+)/.exec(meta)?.[1] || 'application/octet-stream';
    const bytes = meta.includes(';base64') ? Uint8Array.from(atob(payload), character => character.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(payload));
    return new Blob([bytes], { type: mime });
}

async function importJson(file) {
    if (!file) return;
    clearError();
    try {
        const payload = JSON.parse(await file.text());
        let records;
        if (payload?.app === 'schachtprotokoll-next') records = await Promise.all((payload.records || []).map(importNextRecord));
        else records = legacyPayloadRecords(payload).map(migrateLegacyRecord);
        if (!records.length) throw new Error('Die Datei enthält keine Datensätze.');
        await recordsPutMany(records);
        await refreshData();
        renderOverview();
        toast(`${records.length} ${records.length === 1 ? 'Schacht' : 'Schächte'} importiert. Altkoordinaten wurden verworfen.`);
    } catch (error) { showError(error); }
}

function exportRecords(mode) {
    if (mode.startsWith('current-')) return state.current ? [state.current] : [];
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
    const blob = await pdfBlob(records);
    if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
    state.previewBlob = blob;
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
        await saveCurrent(true);
        const records = exportRecords(mode);
        if (!records.length) { toast('Keine Schächte für den Export ausgewählt.'); return; }
        if (mode.includes('preview')) { await previewPdf(records); return; }
        let blob, filename;
        if (mode === 'current-pdf') { blob = await pdfBlob(records); filename = recordFilename(records[0]); }
        else if (mode === 'pdf-combined') { blob = await pdfBlob(records); filename = `Schachtprotokolle_${dateStamp()}.pdf`; }
        else if (mode === 'pdf-separate') { blob = await separatePdfZipBlob(records); filename = `Schachtprotokolle_einzeln_${dateStamp()}.zip`; }
        else if (mode === 'xlsx') { blob = xlsxBlob(records); filename = `Schachtuebersicht_${dateStamp()}.xlsx`; }
        else if (mode === 'json') { blob = await jsonBlob(records, true); filename = `Schachtprotokoll_Backup_${dateStamp()}.json`; }
        else if (mode === 'zip') { blob = await completeZipBlob(records); filename = `Schachtprotokoll_Komplett_${dateStamp()}.zip`; }
        else return;
        downloadBlob(blob, filename);
        await markExported(records);
        renderOverview(); renderForm();
        toast(`${records.length} ${records.length === 1 ? 'Schacht' : 'Schächte'} exportiert.`);
    } catch (error) { showError(error); }
}

async function deleteRecord(id) {
    const record = state.records.find(item => item.id === id);
    if (!record || !confirm(`Schacht ${record.allgemein?.nummer || 'ohne Nummer'} in den Papierkorb verschieben?`)) return;
    await moveRecordToTrash(id);
    state.selected.delete(id);
    if (state.current?.id === id) state.current = null;
    await refreshData(); renderOverview(); toast('Schacht in den Papierkorb verschoben.');
}

async function restoreRecord(id) {
    const record = state.trash.find(item => item.id === id);
    const duplicate = state.records.some(item => item.allgemein?.nummer && item.allgemein.nummer === record?.allgemein?.nummer);
    if (duplicate && !confirm('Die Schacht-Nummer ist bereits vorhanden. Trotzdem wiederherstellen?')) return;
    await restoreTrashRecord(id); await refreshData(); renderTrash(); toast('Schacht wiederhergestellt.');
}

async function purgeRecord(id) {
    if (!confirm('Schacht endgültig löschen? Dieser Vorgang kann nicht rückgängig gemacht werden.')) return;
    await trashDelete(id); await refreshData(); renderTrash(); toast('Schacht endgültig gelöscht.');
}

async function toggleTheme() {
    const current = document.documentElement.dataset.theme || 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    await settingSet('theme', next);
}

function bindEvents() {
    document.addEventListener('click', async event => {
        const action = event.target.closest('[data-action]')?.dataset.action;
        if (action === 'new-record') return createRecord();
        if (action === 'show-overview') return showOverview();
        if (action === 'show-trash') return showTrash();
        if (action === 'toggle-theme') return toggleTheme();
        if (action === 'import-json') return $('#import-input').click();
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
        if (action === 'download-preview-pdf' && state.previewBlob) { downloadBlob(state.previewBlob, `Schachtprotokolle_${dateStamp()}.pdf`); return; }
        const step = event.target.closest('[data-go-step]')?.dataset.goStep;
        if (step) return goToStep(Number(step));
        const recordButton = event.target.closest('[data-record-action]');
        if (recordButton?.dataset.recordAction === 'open') return openRecord(recordButton.dataset.id);
        if (recordButton?.dataset.recordAction === 'delete') return deleteRecord(recordButton.dataset.id);
        const trashButton = event.target.closest('[data-trash-action]');
        if (trashButton?.dataset.trashAction === 'restore') return restoreRecord(trashButton.dataset.id);
        if (trashButton?.dataset.trashAction === 'purge') return purgeRecord(trashButton.dataset.id);
        const lineButton = event.target.closest('[data-line-action]');
        if (lineButton?.dataset.lineAction === 'edit') return openLineDialog(state.current.leitungen.find(line => line.id === lineButton.dataset.id));
        if (lineButton?.dataset.lineAction === 'delete') return deleteLine(lineButton.dataset.id);
        const photoButton = event.target.closest('[data-photo-action]');
        if (photoButton?.dataset.photoAction === 'left') return movePhoto(photoButton.dataset.id, -1);
        if (photoButton?.dataset.photoAction === 'right') return movePhoto(photoButton.dataset.id, 1);
        if (photoButton?.dataset.photoAction === 'delete') {
            if (confirm('Foto löschen?')) { state.current.fotos = state.current.fotos.filter(photo => photo.id !== photoButton.dataset.id); renderPhotos(); markEdited(); }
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
        if (sketchAction === 'clear' && confirm('Skizze löschen und neu beginnen?')) state.sketch.clear();
    });

    document.addEventListener('input', event => {
        if (!state.current || !event.target.matches('[data-field]')) return;
        setPath(state.current, event.target.dataset.field, event.target.value);
        if (event.target.dataset.field === 'allgemein.nummer') updateNumberHint();
        renderForm(); markEdited();
    });

    document.addEventListener('change', async event => {
        if (event.target.matches('[data-field]') && state.current) {
            setPath(state.current, event.target.dataset.field, event.target.value); renderForm(); markEdited(); return;
        }
        if (event.target === $('#record-status') && state.current) { state.current.status = event.target.value; state.dirty = true; await saveCurrent(true); renderForm(); return; }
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
    });

    $('#filter-search').addEventListener('input', renderOverview);
    $('#line-form').addEventListener('submit', event => { event.preventDefault(); saveLine(); });
    $$('[data-export]').forEach(button => button.addEventListener('click', () => runExport(button.dataset.export)));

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
        const theme = await settingGet('theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
        document.documentElement.dataset.theme = theme;
        $('#list-sort').value = await settingGet('listSort', 'updatedAt-desc');
        state.sketch = new SketchPad($('#sketch-canvas'), markEdited);
        bindEvents();
        updateOnlineStatus();
        renderOverview();
        view('overview');
        registerServiceWorker();
        if (removed) toast(`${removed} abgelaufene ${removed === 1 ? 'Papierkorb-Eintrag' : 'Papierkorb-Einträge'} endgültig gelöscht.`);
        console.info(`Schachtprotokoll Next ${APP_VERSION} bereit.`);
    } catch (error) { showError(error); }
}

init();
