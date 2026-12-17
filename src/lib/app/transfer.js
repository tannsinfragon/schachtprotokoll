// Import und Export.
import { recordGet } from '../db.js';
import {
    createId, dataUrlToBlob, normaliseRecord
} from '../model.js';
import {
    completeZipBlob, downloadBlob, jsonBlob, pdfBlob, projectFilename, recordFilename, separatePdfZipBlob, xlsxBlob
} from '../export.js';
import { state } from './state.js';
import { dateStamp, setOptionalText, $ } from './dom.js';
import { clearError, toast } from './feedback.js';
import { projectRecords, refreshData, view } from './navigation.js';
import { renderForm, saveCurrent } from './form.js';
import { openProject, renderProjects } from './projects.js';
import { renderOverview } from './overview.js';
import { importBackupFiles, runBackupExport } from './backup.js';

export async function importNextRecord(raw, { projectId = raw?.projectId, preserveId = false } = {}) {
    const copy = structuredClone(raw);
    copy.id = preserveId && copy.id ? copy.id : createId();
    copy.projectId = projectId;
    if (typeof copy.skizze?.image === 'string') copy.skizze.image = dataUrlToBlob(copy.skizze.image);
    copy.fotos = (copy.fotos || []).map((photo, index) => {
        const blob = photo.blob instanceof Blob ? photo.blob : dataUrlToBlob(photo.data);
        return blob ? { id: preserveId && photo.id ? photo.id : createId(), name: photo.name || `foto_${index + 1}`, type: photo.type || blob.type, order: index, blob } : null;
    }).filter(Boolean);
    return normaliseRecord(copy);
}

export async function importJson(file) {
    return importBackupFiles(file ? [file] : []);
}

async function* fullRecords(records) {
    for (const record of records) {
        const full = record === state.current ? record : await recordGet(record.id);
        if (!full) throw new Error(`Schacht wurde während des Exports entfernt: ${record.id}.`);
        yield full;
    }
}

// Exporte aus der Übersicht betreffen die Auswahl, ohne Auswahl das ganze Projekt.
export function exportRecords(mode) {
    if (mode.startsWith('current-')) return state.current ? [state.current] : [];
    if (mode === 'backup-zip') return projectRecords();
    return state.selected.size ? state.records.filter(record => state.selected.has(record.id)) : projectRecords();
}

export function openExportDialog() {
    const count = exportRecords('').length;
    if (!setOptionalText('#export-scope', `${state.selected.size ? 'Auswahl' : 'Ganzes Projekt'} · ${count} ${count === 1 ? 'Schacht' : 'Schächte'}`)) $('#export-dialog').removeAttribute('aria-describedby');
    $('#export-dialog').showModal();
}

export async function previewPdf(records, single = false) {
    const blob = await pdfBlob(state.currentProject, records);
    if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
    state.previewBlob = blob;
    // Aus Schritt 8 ist die Vorschau der einzige PDF-Weg; Herunterladen bzw. Teilen behält dann den Schachtnamen.
    state.previewFilename = single ? recordFilename(records[0], 'pdf', state.currentProject) : projectFilename(state.currentProject, 'Schachtprotokolle', 'pdf');
    // Chrome auf Android hat keinen eingebauten PDF-Betrachter (pdfViewerEnabled false) und zeigt im iframe nichts.
    // Dort geht das PDF an das Teilen-Menü bzw. den PDF-Betrachter des Geräts. ?pdfteilen erzwingt das am Desktop.
    if (navigator.pdfViewerEnabled === false || new URLSearchParams(location.search).has('pdfteilen')) {
        await sharePdf(blob, state.previewFilename);
        return;
    }
    state.previewUrl = URL.createObjectURL(blob);
    $('#pdf-frame').src = state.previewUrl;
    $('#pdf-dialog').showModal();
}

async function sharePdf(blob, filename) {
    const file = new File([blob], filename, { type: 'application/pdf' });
    const share = () => navigator.share({ files: [file], title: filename }).catch(error => { if (error.name !== 'AbortError') throw error; });
    if (!navigator.canShare?.({ files: [file] })) {
        downloadBlob(blob, filename);
        toast('PDF heruntergeladen – über die Download-Meldung öffnen.');
        return;
    }
    // Teilen verlangt eine frische Benutzeraktion; dauert das Erzeugen zu lange, ist sie verfallen.
    // Dann öffnet ein Tipp auf «Öffnen» im Toast das Teilen-Menü.
    try { await share(); }
    catch (error) {
        if (error.name !== 'NotAllowedError') throw error;
        toast('PDF ist bereit.', { action: { label: 'Öffnen', run: share } });
    }
}

export function closePdfPreview() {
    if ($('#pdf-dialog').open) $('#pdf-dialog').close();
    $('#pdf-frame').src = 'about:blank';
    if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
    state.previewUrl = null;
}

export async function runExport(mode) {
    clearError();
    if (mode === 'backup-zip') return runBackupExport({ scope: 'project' });
    if (mode === 'backup-all') return runBackupExport({ scope: 'all' });
    if ($('#export-dialog').open) $('#export-dialog').close();
    await saveCurrent();
    let records = exportRecords(mode);
    if (!records.length) { toast('Keine Schächte für den Export ausgewählt.'); return; }
    if (state.dirty) throw new Error('Änderungen konnten nicht gespeichert werden.');
    if (mode !== 'json') {
        const hydrated = [];
        for await (const record of fullRecords(records)) hydrated.push(record);
        records = hydrated;
    }
    if (mode.includes('preview')) { await previewPdf(records, mode.startsWith('current-')); return; }
    let blob, filename;
    if (mode === 'pdf-combined') { blob = await pdfBlob(state.currentProject, records); filename = projectFilename(state.currentProject, `Schachtprotokolle_${dateStamp()}`, 'pdf'); }
    else if (mode === 'pdf-separate') { blob = await separatePdfZipBlob(state.currentProject, records); filename = projectFilename(state.currentProject, `PDF_einzeln_${dateStamp()}`, 'zip'); }
    else if (mode === 'xlsx') { blob = xlsxBlob(state.currentProject, records); filename = projectFilename(state.currentProject, `Schachtübersicht_${dateStamp()}`, 'xlsx'); }
    else if (mode === 'json') { blob = await jsonBlob(state.currentProject, fullRecords(records), true); filename = projectFilename(state.currentProject, `Backup_${dateStamp()}`, 'json'); }
    else if (mode === 'zip' || mode === 'backup-zip') { blob = await completeZipBlob(state.currentProject, records); filename = projectFilename(state.currentProject, `Komplett_${dateStamp()}`, 'zip'); }
    else return;
    downloadBlob(blob, filename);
    // Ein Download-Klick bestätigt keine gespeicherte Datei. Die Erinnerung wird über «Backup prüfen» zurückgesetzt.
    renderOverview(); renderForm();
    toast(`${records.length} ${records.length === 1 ? 'Schacht' : 'Schächte'} exportiert.`);
}
