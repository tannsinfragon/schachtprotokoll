import { APP_VERSION } from './config.js';
import { cleanupTrash, openDatabase, settingGet } from './db.js';
import { SketchPad } from './sketch.js';
import { state } from './app/state.js';
import { optional, $ } from './app/dom.js';
import { renderStorageStatus, showError, toast } from './app/feedback.js';
import { applyRoute } from './app/navigation.js';
import { markEdited } from './app/form.js';
import { renderProjects } from './app/projects.js';
import { recoverInterruptedTransfer } from './backup/restore.js';
import { renderTheme } from './app/interaction.js';
import { bindEvents, updateOnlineStatus } from './app/events.js';
import { registerServiceWorker } from './app/updates.js';

async function init() {
    try {
        document.documentElement.dataset.appStage = 'Lokale Datenbank öffnen';
        await openDatabase();
        document.documentElement.dataset.appStage = 'Unterbrochene Übertragungen prüfen';
        await recoverInterruptedTransfer();
        document.documentElement.dataset.appStage = 'Papierkorb bereinigen';
        const removed = await cleanupTrash();
        document.documentElement.dataset.appStage = 'Einstellungen laden';
        $('#list-sort').value = await settingGet('listSort', 'updatedAt-desc');
        state.sketch = new SketchPad($('#sketch-canvas'), markEdited);
        state.sketch.fitInto($('#sketch-stage'));
        bindEvents();
        updateOnlineStatus();
        renderTheme();
        const insecureBanner = optional('#insecure-banner');
        if (insecureBanner) insecureBanner.hidden = window.isSecureContext !== false;
        renderProjects();
        document.documentElement.dataset.appStage = 'Startansicht und gespeicherte Daten laden';
        await applyRoute();
        window.addEventListener('popstate', () => applyRoute());
        renderStorageStatus();
        registerServiceWorker();
        if (removed) toast(`${removed} abgelaufene ${removed === 1 ? 'Papierkorb-Eintrag' : 'Papierkorb-Einträge'} endgültig gelöscht.`);
        console.info(`Schachtprotokoll Next ${APP_VERSION} bereit.`);
    } catch (error) { showError(error); }
    // Signal für Tests und Werkzeuge: init ist durch – Oberfläche bedienbar oder Fehlerbanner sichtbar.
    finally {
        document.documentElement.dataset.appStage = 'abgeschlossen';
        document.documentElement.dataset.appReady = 'true';
    }
}

init();
