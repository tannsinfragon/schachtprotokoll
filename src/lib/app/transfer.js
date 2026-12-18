// Import und Export.
import { projectGet, recordGet, recordIdsByProject } from '../db.js';
import { acquireLock } from '../backup/lock.js';
import { createZipOutput } from '../backup/output.js';
import { checkAbort } from '../backup/constants.js';
import { createId } from '../model.js';
import {
    writeCompleteZip, downloadBlob, jsonBlob, pdfBlob, projectFilename, recordFilename, separatePdfZipBlob, xlsxBlob
} from '../export.js';
import { state } from './state.js';
import { dateStamp, setOptionalText, $ } from './dom.js';
import { clearError, toast } from './feedback.js';
import { projectRecords } from './navigation.js';
import { renderForm, saveCurrent } from './form.js';
import { renderOverview } from './overview.js';
import { beginTransfer, provideDownload, runBackupExport } from './backup.js';

// Nur die Auswahl kommt aus der Oberfläche. Projektkopf und Daten gehören zum selben
// gesperrten Stand. Ohne Auswahl zählt der aktuelle Projektindex, auch bei einer alten Ansicht.
async function projectSource(projectId, selectedIds, lock, signal) {
    const project = await projectGet(projectId, lock.token);
    if (!project) throw new Error('Das gewählte Projekt wurde entfernt.');
    // Vor dem ersten Stream prüfen. Response.blob() ersetzt sonst den konkreten Fehler
    // des JSON-Streams in Chromium durch «Failed to fetch».
    const activeIds = await recordIdsByProject(projectId, lock.token);
    const moved = 'Ein gewählter Schacht wurde verschoben oder entfernt. Bitte die Übersicht neu öffnen.';
    if (selectedIds) {
        const available = new Set(activeIds);
        if (selectedIds.some(id => !available.has(id))) throw new Error(moved);
    }
    const ids = selectedIds ?? activeIds;
    if (!ids.length) throw new Error('Das gewählte Projekt enthält keine aktiven Schächte.');
    async function* records() {
        for (const id of ids) {
            checkAbort(signal);
            checkAbort(lock.signal);
            const record = await recordGet(id, lock.token);
            if (record?.projectId !== projectId) throw new Error(moved);
            yield record;
        }
    }
    return { project, records: records(), count: ids.length };
}

// Exporte aus der Übersicht betreffen die Auswahl, ohne Auswahl das ganze Projekt.
export function exportRecords(mode) {
    if (mode.startsWith('current-')) return state.current ? [state.current] : [];
    const records = projectRecords();
    if (!state.selected.size) return records;
    const selected = records.filter(record => state.selected.has(record.id));
    if (selected.length !== state.selected.size) throw new Error('Die Auswahl hat sich geändert. Bitte die Übersicht neu öffnen.');
    return selected;
}

export function openExportDialog() {
    const count = exportRecords('').length;
    $('#export-shaft-zip').hidden = count !== 1;
    if (!setOptionalText('#export-scope', `${state.selected.size ? 'Auswahl' : 'Ganzes Projekt'} · ${count} ${count === 1 ? 'Schacht' : 'Schächte'}`)) $('#export-dialog').removeAttribute('aria-describedby');
    $('#export-dialog').showModal();
}

async function previewPdf(blob, filename) {
    if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
    state.previewBlob = blob;
    // Aus Schritt 8 ist die Vorschau der einzige PDF-Weg; Herunterladen bzw. Teilen behält dann den Schachtnamen.
    state.previewFilename = filename;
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

async function exportProjectZip(single = false) {
    const selected = exportRecords('zip');
    if (single && selected.length !== 1) { toast('Für das Einzel-ZIP einen Schacht auswählen.'); return; }
    const selectedIds = state.selected.size || single ? selected.map(record => record.id) : null;
    if (!(selectedIds || projectRecords()).length) { toast('Keine Schächte für den Export ausgewählt.'); return; }
    const projectId = state.currentProject.id;
    const filename = single ? recordFilename(selected[0], 'zip', state.currentProject) :
        projectFilename(state.currentProject, `Komplett_${dateStamp()}`, 'zip');
    const transfer = beginTransfer(single ? 'Einzelschacht (ZIP)' : 'ZIP komplett');
    let output, lock;
    try {
        output = await createZipOutput({ filename, backupId: createId(), singleFile: true, signal: transfer.signal,
            onPart: (file, name) => provideDownload(file, name, transfer.signal) });
        transfer.show();
        await saveCurrent();
        if (state.dirty) throw new Error('Änderungen konnten nicht gespeichert werden.');
        lock = await acquireLock('export');
        const { project, records, count } = await projectSource(projectId, selectedIds, lock, transfer.signal);
        await writeCompleteZip(project, records, output.writable, {
            signal: transfer.signal, single,
            onRecord: written => setOptionalText('#backup-progress', `${written} von ${count} Schächten geschrieben`)
        });
        checkAbort(lock.signal);
        checkAbort(transfer.signal);
        // Ab hier wird das vollständige Archiv verbindlich gespeichert.
        transfer.setCancellable(false);
        await output.writable.close();
        await lock.release();
        lock = null;
        transfer.setCancellable(true);
        await output.finish();
        toast(`${count} ${count === 1 ? 'Schacht' : 'Schächte'} als ZIP exportiert.`);
    } catch (error) {
        await output?.abort().catch(() => {});
        if (error.name !== 'AbortError') throw error;
        toast('ZIP-Export abgebrochen.');
    } finally {
        try { await lock?.release(); }
        finally { transfer.finish(); }
    }
}

export async function buildDocumentExport(mode, projectId, selectedIds = null) {
    const lock = await acquireLock('export');
    try {
        const { project, records, count } = await projectSource(projectId, selectedIds, lock);
        let blob, filename;
        if (mode === 'json') {
            blob = await jsonBlob(project, records, true);
            filename = projectFilename(project, `Backup_${dateStamp()}`, 'json');
        } else if (mode === 'xlsx') {
            blob = await xlsxBlob(project, records);
            filename = projectFilename(project, `Schachtübersicht_${dateStamp()}`, 'xlsx');
        } else if (mode === 'pdf-separate') {
            blob = await separatePdfZipBlob(project, records);
            filename = projectFilename(project, `PDF_einzeln_${dateStamp()}`, 'zip');
        } else if (['pdf-combined', 'pdf-preview', 'current-pdf-preview'].includes(mode)) {
            const pdfRecords = [];
            for await (const record of records) pdfRecords.push(record);
            blob = await pdfBlob(project, pdfRecords);
            const title = mode === 'pdf-combined' ? `Schachtprotokolle_${dateStamp()}` : 'Schachtprotokolle';
            filename = mode === 'current-pdf-preview' ? recordFilename(pdfRecords[0], 'pdf', project) : projectFilename(project, title, 'pdf');
        } else throw new Error('Unbekanntes Exportformat.');
        checkAbort(lock.signal);
        return { blob, filename, count };
    } finally { await lock.release(); }
}

export async function runExport(mode) {
    clearError();
    if (mode === 'backup-zip') return runBackupExport({ scope: 'project' });
    if ($('#export-dialog').open) $('#export-dialog').close();
    if (mode === 'zip') return exportProjectZip();
    if (mode === 'shaft-zip') return exportProjectZip(true);
    const projectId = state.currentProject?.id;
    const single = mode === 'current-pdf-preview';
    if (!projectId || (single && !state.current)) { toast('Keine Schächte für den Export ausgewählt.'); return; }
    const selectedIds = single || state.selected.size ? exportRecords(mode).map(record => record.id) : null;
    await saveCurrent();
    if (state.dirty) throw new Error('Änderungen konnten nicht gespeichert werden.');
    const { blob, filename, count } = await buildDocumentExport(mode, projectId, selectedIds);
    if (mode.includes('preview')) return previewPdf(blob, filename);
    downloadBlob(blob, filename);
    // Ein Download-Klick bestätigt keine gespeicherte Datei. Die Erinnerung wird über «Backup prüfen» zurückgesetzt.
    renderOverview();
    if (state.view === 'form') renderForm();
    toast(`${count} ${count === 1 ? 'Schacht' : 'Schächte'} exportiert.`);
}
