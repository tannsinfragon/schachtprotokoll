// Rückmeldungen: Toast mit Aktion, Fehlerbanner, Bestätigungsdialog und Speicherstatus.
import { state } from './state.js';
import { formatBytes, $ } from './dom.js';

// action: { label, run } für einen Button im Toast («Rückgängig», «Weiteres Foto»). Der Toast bleibt dann
// länger stehen und nimmt Klicks an; eine neue Meldung ersetzt ihn samt Aktion.
export function toast(message, { undo = null, action = undo && { label: 'Rückgängig', run: undo } } = {}) {
    const element = $('#toast');
    element.textContent = message;
    state.toastAction = action;
    if (action) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'toast__action';
        button.dataset.action = 'toast-action';
        button.textContent = action.label;
        element.append(' ', button);
    }
    element.classList.toggle('toast--action', Boolean(action));
    element.classList.add('is-visible');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(hideToast, action ? 7000 : 3200);
}

export function hideToast() {
    $('#toast').classList.remove('is-visible', 'toast--action');
    state.toastAction = null;
}

export function runToastAction() {
    const action = state.toastAction;
    hideToast();
    action?.run();
}

// Fotos und Leitungen werden ohne Rückfrage entfernt und lassen sich über den Toast zurückholen –
// nur solange derselbe Schacht geöffnet ist. Schächte und Projekte nutzen den Papierkorb (deleteRecord, deleteProject).
export function removeWithUndo(listKey, id, message, afterChange) {
    const record = state.current;
    const index = record?.[listKey].findIndex(item => item.id === id);
    if (index === undefined || index < 0) return;
    const [removed] = record[listKey].splice(index, 1);
    afterChange();
    toast(message, {
        undo: () => {
            if (state.current?.id !== record.id) { toast('Rückgängig ist nur im selben Schacht möglich.'); return; }
            state.current[listKey].splice(Math.min(index, state.current[listKey].length), 0, removed);
            afterChange();
        }
    });
}

// Browserfehler tragen technische Meldungen («QuotaExceededError: …»). Bekannte Fälle erhalten
// einen Text mit Handlungsanweisung; alle anderen behalten ihre Meldung, die Details stehen in der Konsole.
export const ERROR_MESSAGES = Object.freeze({
    QuotaExceededError: 'Der Gerätespeicher ist voll. Bitte Projekte exportieren und nicht mehr benötigte Fotos oder Schächte löschen.',
    NotAllowedError: 'Der Zugriff wurde verweigert. Bitte die Berechtigung in den Browsereinstellungen erlauben.',
    NotReadableError: 'Die Datei oder das Gerät konnte nicht gelesen werden. Bitte erneut versuchen.',
    UnknownError: 'Die lokale Datenbank meldet einen unbekannten Fehler. Bitte die App neu laden.'
});

export function errorMessage(error) {
    const name = error?.name || error?.inner?.name;
    return ERROR_MESSAGES[name] || error?.message || String(error);
}

export function showError(error) {
    console.error(error);
    $('#error-message').textContent = `Fehler: ${errorMessage(error)}`;
    $('#error-banner').hidden = false;
}

export function clearError() { $('#error-banner').hidden = true; }

// Ohne dauerhaften Speicher darf der Browser die IndexedDB bei Speicherknappheit ohne Rückfrage
// leeren. Die Zeile auf der Projektübersicht zeigt deshalb Belegung und Schutzstatus an.
export async function renderStorageStatus() {
    const storage = navigator.storage;
    if (!storage?.estimate) return;
    try {
        const [{ usage = 0, quota = 0 }, persisted] = await Promise.all([storage.estimate(), storage.persisted?.() ?? false]);
        const share = quota ? usage / quota : 0;
        const parts = [`Speicher: ${formatBytes(usage)}`];
        if (share >= 0.8) parts.push(`${Math.round(share * 100)} % voll – bitte exportieren`);
        parts.push(persisted ? 'dauerhaft gesichert' : 'nicht dauerhaft gesichert');
        $('#storage-text').textContent = parts.join(' · ');
        $('#storage-status').classList.toggle('storage-status--warning', share >= 0.8 || !persisted);
        $('#storage-persist').hidden = persisted || !storage.persist;
        $('#storage-status').hidden = false;
    } catch (error) { console.warn('Speicherstatus nicht verfügbar:', error); }
}

// Firefox fragt für dauerhaften Speicher um Erlaubnis; deshalb nur nach einer Benutzeraktion anfragen.
// Chrome und Safari entscheiden ohne Dialog (z. B. bei installierter App).
export async function requestPersistentStorage({ announce = false } = {}) {
    if (!navigator.storage?.persist) return;
    try {
        if (await navigator.storage.persisted()) return;
        const granted = await navigator.storage.persist();
        if (announce) toast(granted ? 'Die Daten sind jetzt dauerhaft gesichert.' : 'Der Browser hat abgelehnt und darf die Daten bei Speichermangel löschen. Die App installieren oder regelmässig exportieren.');
    } catch (error) { console.warn('Dauerhafter Speicher nicht verfügbar:', error); }
    await renderStorageStatus();
}

export function askConfirmation({ title, message, confirmLabel = 'Bestätigen', danger = true } = {}) {
    const dialog = $('#confirm-dialog');
    if (!dialog || dialog.open) return Promise.resolve(false);
    $('#confirm-dialog-title').textContent = title || 'Aktion bestätigen';
    $('#confirm-dialog-message').textContent = message || '';
    const submit = $('#confirm-dialog-submit');
    submit.textContent = confirmLabel;
    submit.classList.toggle('button--danger', danger);
    submit.classList.toggle('button--primary', !danger);
    return new Promise(resolve => {
        state.confirmResolve = resolve;
        dialog.showModal();
    });
}

export function resolveConfirmation(confirmed) {
    const resolve = state.confirmResolve;
    state.confirmResolve = null;
    const dialog = $('#confirm-dialog');
    if (dialog?.open) {
        dialog.returnValue = confirmed ? 'confirm' : 'cancel';
        dialog.close();
    }
    resolve?.(confirmed);
}
