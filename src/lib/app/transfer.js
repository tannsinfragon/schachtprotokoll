// Import und Export.
import { STATUS } from '../config.js';
import { importProjectData, recordsPutMany, settingSet } from '../db.js';
import {
    createId, dataUrlToBlob, legacyPayloadRecords, migrateLegacyRecord, newProject, normaliseProject, normaliseRecord,
    validationHintsProject
} from '../model.js';
import {
    completeZipBlob, downloadBlob, jsonBlob, pdfBlob, projectFilename, recordFilename, separatePdfZipBlob, xlsxBlob
} from '../export.js';
import { state } from './state.js';
import { dateStamp, $ } from './dom.js';
import { clearError, toast } from './feedback.js';
import { projectRecords, refreshData, view } from './navigation.js';
import { renderForm, renderRecordStatus, saveCurrent } from './form.js';
import { openProject, renderProjects } from './projects.js';
import { renderOverview } from './overview.js';

export async function importNextRecord(raw, { projectId = raw?.projectId, preserveId = false } = {}) {
    const copy = structuredClone(raw);
    copy.id = preserveId && copy.id ? copy.id : createId();
    copy.projectId = projectId;
    if (!preserveId) { copy.status = STATUS.EDITING; copy.lastExportedAt = null; }
    if (typeof copy.skizze?.image === 'string') copy.skizze.image = dataUrlToBlob(copy.skizze.image);
    copy.fotos = (copy.fotos || []).map((photo, index) => {
        const blob = photo.blob instanceof Blob ? photo.blob : dataUrlToBlob(photo.data);
        return blob ? { id: preserveId && photo.id ? photo.id : createId(), name: photo.name || `foto_${index + 1}`, type: photo.type || blob.type, order: index, blob } : null;
    }).filter(Boolean);
    return normaliseRecord(copy);
}

export async function importJson(file) {
    if (!file) return;
    clearError();
    const payload = JSON.parse(await file.text());
    const projectAware = payload?.app === 'schachtprotokoll-next' && Number(payload.schema_version) >= 2 && Array.isArray(payload.projects);
    if (projectAware) {
        const projects = payload.projects.map(normaliseProject);
        const records = await Promise.all((payload.records || []).map(raw => importNextRecord(raw, { preserveId: true })));
        if (!projects.length) throw new Error('Die Datei enthält keine Projekte.');
        const importedIds = new Set(projects.map(project => project.id));
        if (records.some(record => !record.projectId || (!importedIds.has(record.projectId) && !state.projects.some(project => project.id === record.projectId)))) {
            throw new Error('Mindestens ein Schacht verweist auf ein nicht vorhandenes Projekt.');
        }
        const projectPool = [...state.projects.filter(existing => !importedIds.has(existing.id)), ...projects];
        const projectHints = projects.flatMap(project => validationHintsProject(project, projectPool, state.projectTrash));
        if (projectHints.length) throw new Error(projectHints.map(hint => hint.text).join(' '));
        const importedRecordIds = new Set(records.map(record => record.id));
        const mergedRecords = [...state.records.filter(record => !importedRecordIds.has(record.id)), ...records];
        for (const record of records) {
            const number = String(record.allgemein?.nummer || '').trim().toLocaleLowerCase('de-CH');
            if (!number) continue;
            if (mergedRecords.some(other => other.id !== record.id && other.projectId === record.projectId && String(other.allgemein?.nummer || '').trim().toLocaleLowerCase('de-CH') === number)) {
                throw new Error(`Doppelte Schacht-Nummer im Import: ${record.allgemein.nummer}.`);
            }
        }
        await importProjectData(projects, records);
        if (projects.length === 1) await openProject(projects[0].id);
        else { await refreshData(); renderProjects(); view('projects'); }
        toast(`${projects.length} ${projects.length === 1 ? 'Projekt' : 'Projekte'} und ${records.length} ${records.length === 1 ? 'Schacht' : 'Schächte'} wiederhergestellt.`);
        return;
    }
    // Ältere Dateien kennen keine Projekte: Sie werden in ein neues Projekt mit dem Dateinamen importiert.
    const legacyBackup = Array.isArray(payload) || Array.isArray(payload?.records) || ['nummer', 'gemeinde', 'strasse', 'aufnahmedatum'].some(key => key in Object(payload));
    if (payload?.app !== 'schachtprotokoll-next' && !legacyBackup) throw new Error('Die Datei ist kein Schachtprotokoll-Backup.');
    const project = newProject({ name: file.name.replace(/\.json$/i, '').trim() || `Import ${dateStamp()}` });
    let records;
    if (payload?.app === 'schachtprotokoll-next') records = await Promise.all((payload.records || []).map(raw => importNextRecord(raw, { projectId: project.id })));
    else records = legacyPayloadRecords(payload).map(raw => migrateLegacyRecord(raw, { projectId: project.id }));
    if (!records.length) throw new Error('Die Datei enthält keine Datensätze.');
    await importProjectData([project], records);
    await openProject(project.id);
    toast(`${records.length} ${records.length === 1 ? 'Schacht' : 'Schächte'} in das neue Projekt «${project.name}» importiert. Altkoordinaten wurden verworfen.`);
}

// Exporte aus der Übersicht betreffen die Auswahl, ohne Auswahl das ganze Projekt.
export function exportRecords(mode) {
    if (mode.startsWith('current-')) return state.current ? [state.current] : [];
    if (mode === 'backup-zip') return projectRecords();
    return state.selected.size ? state.records.filter(record => state.selected.has(record.id)) : projectRecords();
}

export function openExportDialog() {
    const count = exportRecords('').length;
    $('#export-scope').textContent = `${state.selected.size ? 'Auswahl' : 'Ganzes Projekt'} · ${count} ${count === 1 ? 'Schacht' : 'Schächte'}`;
    $('#export-dialog').showModal();
}

export async function markExported(records) {
    const timestamp = new Date().toISOString();
    const ids = new Set(records.map(record => record.id));
    const updated = state.records.filter(record => ids.has(record.id)).map(record => ({ ...record, status: STATUS.EXPORTED, lastExportedAt: timestamp, updatedAt: timestamp }));
    await recordsPutMany(updated);
    state.records = state.records.map(record => updated.find(item => item.id === record.id) || record);
    if (state.current && ids.has(state.current.id)) {
        state.current.status = STATUS.EXPORTED; state.current.lastExportedAt = timestamp; state.current.updatedAt = timestamp;
        renderRecordStatus();
    }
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
    if ($('#export-dialog').open) $('#export-dialog').close();
    await saveCurrent();
    const records = exportRecords(mode);
    if (!records.length) { toast('Keine Schächte für den Export ausgewählt.'); return; }
    if (mode.includes('preview')) { await previewPdf(records, mode.startsWith('current-')); return; }
    let blob, filename;
    if (mode === 'pdf-combined') { blob = await pdfBlob(state.currentProject, records); filename = projectFilename(state.currentProject, `Schachtprotokolle_${dateStamp()}`, 'pdf'); }
    else if (mode === 'pdf-separate') { blob = await separatePdfZipBlob(state.currentProject, records); filename = projectFilename(state.currentProject, `PDF_einzeln_${dateStamp()}`, 'zip'); }
    else if (mode === 'xlsx') { blob = xlsxBlob(state.currentProject, records); filename = projectFilename(state.currentProject, `Schachtübersicht_${dateStamp()}`, 'xlsx'); }
    else if (mode === 'json') { blob = await jsonBlob(state.currentProject, records, true); filename = projectFilename(state.currentProject, `Backup_${dateStamp()}`, 'json'); }
    else if (mode === 'zip' || mode === 'backup-zip') { blob = await completeZipBlob(state.currentProject, records); filename = projectFilename(state.currentProject, `Komplett_${dateStamp()}`, 'zip'); }
    else return;
    downloadBlob(blob, filename);
    await markExported(records);
    // Nur ein vollständiges Projekt-Backup (ZIP oder JSON, nicht eine Auswahl) setzt die Erinnerung zurück.
    if (['zip', 'backup-zip', 'json'].includes(mode) && records.length === projectRecords().length) {
        state.backups = { ...state.backups, [state.currentProject.id]: new Date().toISOString() };
        await settingSet('backups', state.backups);
    }
    renderOverview(); renderForm();
    toast(`${records.length} ${records.length === 1 ? 'Schacht' : 'Schächte'} exportiert.`);
}
