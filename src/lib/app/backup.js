import { createId } from '../model.js';
import { saveBackupEvidence } from '../db.js';
import { importBackup } from '../backup/reader.js';
import { createZipOutput } from '../backup/output.js';
import { exportBackup } from '../backup/writer.js';
import { state } from './state.js';
import { $, dateStamp, formatBytes, setOptionalText } from './dom.js';
import { showError, toast } from './feedback.js';
import { saveCurrent } from './form.js';
import { refreshData, view } from './navigation.js';
import { renderProjects } from './projects.js';
import { renderOverview } from './overview.js';

export function beginTransfer(title) {
    if (state.transfer) throw new Error('Es läuft bereits eine Übertragung.');
    const controller = new AbortController();
    state.transfer = controller;
    const dialog = $('#backup-dialog');
    $('#backup-title').textContent = title;
    $('#backup-progress').textContent = 'Vorbereiten …';
    const cancelButton = $('#backup-cancel');
    const cancel = () => {
        if (!cancelButton.disabled) controller.abort(new DOMException('Vorgang abgebrochen.', 'AbortError'));
    };
    cancelButton.onclick = cancel;
    dialog.oncancel = event => { event.preventDefault(); cancel(); };
    return { signal: controller.signal, show() { if (!dialog.open) dialog.showModal(); },
        setCancellable(enabled) { cancelButton.disabled = !enabled; },
        finish() {
            dialog.close(); dialog.oncancel = null;
            cancelButton.disabled = false;
            for (const id of ['backup-cancel', 'backup-download', 'backup-continue']) $(`#${id}`).onclick = null;
            $('#backup-download').hidden = $('#backup-continue').hidden = true;
            state.transfer = null;
        } };
}

function progress(value) {
    const detail = value.records != null ? `${value.records} Datensätze` : value.bytes != null ? formatBytes(value.bytes) : '';
    setOptionalText('#backup-progress', `${value.phase}${detail ? ` · ${detail}` : ''}`);
}

async function confirmRestore(preview, signal) {
    const summary = `Schächte · Neu ${preview.added} · Geändert ${preview.changed} · Davon lokal neuer ${preview.locallyNewer}`;
    $('#backup-progress').textContent = summary;
    if (!preview.rows.length && !preview.numberConflicts.length) return;

    const conflicts = $('#backup-conflicts'), apply = $('#backup-apply');
    function append(text) {
        const row = document.createElement('li');
        row.textContent = text;
        conflicts.append(row);
    }
    function label(row, showId = false) {
        const number = row.number || 'Ohne Nummer';
        const id = showId || !row.number ? ` (${row.id})` : '';
        return row.projectId ? `${row.projectName} · Schacht ${number}${id}` : `Projekt ${row.name} · ${number}${id}`;
    }
    const count = new Map();
    for (const row of preview.rows) count.set(label(row), (count.get(label(row)) || 0) + 1);
    for (const row of preview.rows) {
        const fromTrash = row.previousStore === 'trash' || row.previousStore === 'projectTrash';
        const toTrash = row.store === 'trash' || row.store === 'projectTrash';
        const trash = fromTrash === toTrash ? '' : toTrash ? ' · In den Papierkorb' : ' · Aus dem Papierkorb';
        append(`${label(row, count.get(label(row)) > 1)} · ${row.time}${trash}`);
    }
    for (const group of preview.numberConflicts) append('Gleiche Nummer beim Zusammenführen · ' + group.map(row => label(row, true)).join(' / '));

    conflicts.hidden = apply.hidden = false;
    try {
        await new Promise((resolve, reject) => {
            const cancel = () => reject(signal.reason);
            apply.onclick = () => { signal.removeEventListener('abort', cancel); resolve(); };
            if (signal.aborted) cancel();
            else signal.addEventListener('abort', cancel, { once: true });
        });
    } finally {
        conflicts.replaceChildren();
        conflicts.hidden = apply.hidden = true;
        apply.onclick = null;
    }
}

export async function provideDownload(blob, filename, signal) {
    const download = $('#backup-download'), next = $('#backup-continue');
    $('#backup-progress').textContent = `Datei speichern: ${filename} (${formatBytes(blob.size)})`;
    download.hidden = false; next.hidden = true;
    return new Promise((resolve, reject) => {
        let url;
        function clean() {
            download.onclick = next.onclick = null;
            download.hidden = next.hidden = true;
            signal.removeEventListener('abort', cancel);
            if (url) setTimeout(() => URL.revokeObjectURL(url), 30000);
        }
        const cancel = () => { clean(); reject(signal.reason); };
        signal.addEventListener('abort', cancel, { once: true });
        if (signal.aborted) { cancel(); return; }
        download.onclick = () => {
            url ||= URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url; link.download = filename; link.click();
            next.hidden = false;
        };
        next.onclick = () => { clean(); resolve(); };
    });
}

export async function runBackupExport({ scope = 'all', projectId = state.currentProject?.id } = {}) {
    let transfer, output;
    try {
        if ($('#export-dialog').open) $('#export-dialog').close();
        transfer = beginTransfer(scope === 'all' ? 'Vollständiges Backup' : 'Projekt-Backup');
        const backupId = createId(), filename = `Schachtprotokoll_Backup_${dateStamp()}_${backupId}.zip`;
        // Der Dateidialog muss unmittelbar aus der Benutzeraktion geöffnet werden.
        output = await createZipOutput({ filename, backupId, signal: transfer.signal, onPart: (file, name) => provideDownload(file, name, transfer.signal) });
        transfer.show();
        await saveCurrent();
        if (state.dirty) throw new Error('Änderungen konnten nicht gespeichert werden. Das Backup wurde abgebrochen.');
        await exportBackup({
            writable: output.writable, backupId, scope, projectId, signal: transfer.signal, onProgress: progress,
            onStored: output.direct ? async (projectIds, header, token) => {
                if (!projectIds.length) return;
                try { state.backups = await saveBackupEvidence(projectIds, header.createdAt, header.backupId, 'saved', { token }); }
                catch (error) { showError(error); }
            } : undefined
        });
        const result = await output.finish();
        toast(result.saved ? 'Backup gespeichert.' : 'Backup zum Speichern bereitgestellt. Über «Backup prüfen» kontrollieren.');
        renderProjects(); renderOverview();
    } catch (error) {
        await output?.abort().catch(() => {});
        if (error?.name === 'AbortError') toast('Datensicherung abgebrochen.');
        else showError(error);
    } finally { transfer?.finish(); }
}

export async function importBackupFiles(files, { verifyOnly = false } = {}) {
    if (!files?.length) return;
    let transfer;
    try {
        transfer = beginTransfer(verifyOnly ? 'Backup prüfen' : 'Backup wiederherstellen');
        transfer.show();
        await saveCurrent();
        if (state.dirty) throw new Error('Änderungen konnten nicht gespeichert werden. Der Import wurde abgebrochen.');
        const result = await importBackup(files, { signal: transfer.signal, onProgress: progress, onPreview: confirmRestore, verifyOnly, matchLocal: verifyOnly });
        if (verifyOnly) {
            const { dates, different } = result.localEvidence;
            if (dates) state.backups = dates;
            toast(different.length ? 'Archiv geprüft. Der lokale Projektstand weicht ab.' :
                `Backup vollständig geprüft: ${result.records + result.trash} Schächte, ${result.media} Medien.`);
            renderProjects(); renderOverview();
        } else {
            state.current = null; state.dirty = false; state.selected.clear();
            await refreshData();
            renderProjects(); view('projects');
            toast(`${result.projects + result.projectTrash} Projekte und ${result.records + result.trash} Schächte wiederhergestellt.`);
        }
    } catch (error) {
        if (error?.name === 'AbortError') toast('Vorgang abgebrochen; der bisherige Datenbestand bleibt erhalten.');
        else showError(error);
    } finally { transfer?.finish(); }
}
