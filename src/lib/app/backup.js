import { createId } from '../model.js';
import { settingGet, settingSet } from '../db.js';
import { importBackup } from '../backup/reader.js';
import { createBackupOutput } from '../backup/output.js';
import { exportBackup } from '../backup/writer.js';
import { state } from './state.js';
import { $, dateStamp, formatBytes, setOptionalText } from './dom.js';
import { showError, toast } from './feedback.js';
import { saveCurrent } from './form.js';
import { refreshData, view } from './navigation.js';
import { renderProjects } from './projects.js';
import { renderOverview } from './overview.js';

function beginTransfer(title) {
    if (state.transfer) throw new Error('Es läuft bereits eine Übertragung.');
    const controller = new AbortController();
    state.transfer = controller;
    const dialog = $('#backup-dialog');
    $('#backup-title').textContent = title;
    $('#backup-progress').textContent = 'Vorbereiten …';
    const cancel = () => controller.abort(new DOMException('Vorgang abgebrochen.', 'AbortError'));
    $('#backup-cancel').onclick = cancel;
    dialog.oncancel = event => { event.preventDefault(); cancel(); };
    return { signal: controller.signal, show() { if (!dialog.open) dialog.showModal(); },
        finish() {
            dialog.close(); dialog.oncancel = null;
            for (const id of ['backup-cancel', 'backup-download', 'backup-continue']) $(`#${id}`).onclick = null;
            $('#backup-download').hidden = $('#backup-continue').hidden = true;
            state.transfer = null;
        } };
}

function progress(value) {
    const detail = value.records != null ? `${value.records} Datensätze` : value.bytes != null ? formatBytes(value.bytes) : '';
    setOptionalText('#backup-progress', `${value.phase}${detail ? ` · ${detail}` : ''}`);
}

async function provideDownload(blob, filename, signal) {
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

async function rememberBackup(projectIds, timestamp, backupId, status) {
    if (!timestamp || !Number.isFinite(Date.parse(timestamp))) return;
    const dates = await settingGet('backups', {});
    const evidence = await settingGet('backupEvidence', {});
    for (const id of projectIds) {
        dates[id] = new Date(Math.min(Date.parse(timestamp), Date.now())).toISOString();
        evidence[id] = { backupId, status, createdAt: timestamp };
    }
    await settingSet('backups', dates);
    await settingSet('backupEvidence', evidence);
    state.backups = dates;
}

export async function runBackupExport({ scope = 'all', projectId = state.currentProject?.id } = {}) {
    let transfer, output;
    try {
        if ($('#export-dialog').open) $('#export-dialog').close();
        transfer = beginTransfer(scope === 'all' ? 'Vollständiges Backup' : 'Projekt-Backup');
        const backupId = createId(), filename = `Schachtprotokoll_Backup_${dateStamp()}_${backupId}.zip`;
        // Der Dateidialog muss unmittelbar aus der Benutzeraktion geöffnet werden.
        output = await createBackupOutput({ filename, backupId, signal: transfer.signal, onPart: (file, name) => provideDownload(file, name, transfer.signal) });
        transfer.show();
        await saveCurrent();
        if (state.dirty) throw new Error('Änderungen konnten nicht gespeichert werden. Das Backup wurde abgebrochen.');
        const header = await exportBackup({ writable: output.writable, backupId, scope, projectId, signal: transfer.signal, onProgress: progress });
        const result = await output.finish();
        if (result.saved) {
            const ids = [];
            // Während der Sicherung waren alle Datenbankänderungen gesperrt; der Zeitpunkt ist der Sicherungsbeginn.
            if (scope === 'project') ids.push(projectId);
            else ids.push(...state.projects.map(project => project.id));
            await rememberBackup(ids, header.createdAt, header.backupId, 'saved');
        }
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
        const result = await importBackup(files, { signal: transfer.signal, onProgress: progress, verifyOnly });
        if (verifyOnly) {
            // Nur wenn alle aktuellen Schächte des Projekts enthalten sind, gilt das Projekt als gesichert.
            const ids = new Set(result.recordIds);
            const covered = result.projectIds.filter(id => state.records.filter(record => record.projectId === id).every(record => ids.has(record.id)));
            await rememberBackup(covered, result.createdAt, result.backupId, 'verified');
            toast(`Backup vollständig geprüft: ${result.records + result.trash} Schächte, ${result.media} Medien.`);
            renderProjects(); renderOverview();
        } else {
            state.current = null; state.dirty = false; state.selected.clear();
            await refreshData(); state.backups = await settingGet('backups', {});
            renderProjects(); view('projects');
            toast(`${result.projects + result.projectTrash} Projekte und ${result.records + result.trash} Schächte wiederhergestellt.`);
        }
    } catch (error) {
        if (error?.name === 'AbortError') toast('Vorgang abgebrochen; der bisherige Datenbestand bleibt erhalten.');
        else showError(error);
    } finally { transfer?.finish(); }
}
