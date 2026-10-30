import { APP_VERSION } from './config.js';
import { cleanupTrash, openDatabase, settingGet, settingSet } from './db.js';
import { SketchPad } from './sketch.js';
import { downloadBlob } from './export.js';
import { state } from './app/state.js';
import { dateStamp, setPath, $, $$ } from './app/dom.js';
import {
    askConfirmation, clearError, renderStorageStatus, requestPersistentStorage, resolveConfirmation, runToastAction,
    showError, toast
} from './app/feedback.js';
import { applyRoute, navigateUp, refreshData, routeFor, showOverview, showProjects, showTrash } from './app/navigation.js';
import {
    activeSteps, adjacentStep, createNextRecord, createRecord, goToStep, markEdited, renderForm, renderStepNavigation,
    saveCurrent, segmentedSelect, setSegmentedValue, updateNumberHint
} from './app/form.js';
import { deleteProject, openProjectDialog, renderProjects, saveProjectForm, submitRecordProject } from './app/projects.js';
import {
    deleteRecord, FILTER_SELECTS, openMoveDialog, renderFilterToggle, renderOverview, renderSelectionBar, resetFilters,
    submitMove
} from './app/overview.js';
import { purgeProject, purgeRecord, restoreProject, restoreRecord } from './app/trash.js';
import { deleteLine, openLineDialog, saveLine } from './app/lines.js';
import {
    addPhotoFiles, bindPhotoDrag, bindPhotoViewer, cancelCamera, capturePhoto, closeCamera, deletePhoto, finishCamera,
    openCamera, openPhotoViewer, renderCameraShots, showViewerPhoto
} from './app/photos.js';
import { closePdfPreview, importJson, openExportDialog, runExport } from './app/transfer.js';
import {
    bindOpenGestures, handleShortcut, highlightItem, lastPointerType, openItem, openTarget, renderTheme,
    setTheme
} from './app/interaction.js';

function bindEvents() {
    document.addEventListener('keydown', handleShortcut);
    bindOpenGestures();
    // bkw-button sendet ohne submitter ab; die Wahl kommt deshalb über data-action (confirm-ok/-cancel).
    $('#confirm-form').addEventListener('submit', event => {
        event.preventDefault();
        resolveConfirmation(false);
    });
    // Enter in einem Feld sendet ab: bkw-button zählt nicht als Standardbutton für das implizite Absenden.
    for (const form of $$('#line-form, #project-form, #move-form, #record-project-form')) {
        form.addEventListener('keydown', event => {
            if (event.key === 'Enter' && event.target.matches('input:not([type="checkbox"], [type="radio"], [type="button"])')) {
                event.preventDefault();
                form.requestSubmit();
            }
        });
    }
    $('#confirm-dialog').addEventListener('cancel', event => {
        event.preventDefault();
        resolveConfirmation(false);
    });
    $('#camera-dialog').addEventListener('close', closeCamera);
    // Esc bzw. Zurück-Geste: Mit Aufnahmen in der Leiste erst nachfragen statt sie stillschweigend zu verwerfen.
    $('#camera-dialog').addEventListener('cancel', event => { if (state.cameraShots.length) { event.preventDefault(); cancelCamera(); } });
    document.addEventListener('click', async event => {
        // Das Einstellungs-Panel schwebt über dem Formular und schliesst bei einem Tipp daneben.
        const settings = $('.section-settings[open]');
        if (settings && !settings.contains(event.target)) settings.open = false;
        // Ein Tap auf das bereits gewählte Segment hebt die Auswahl auf (wie «–» in der Auswahlliste).
        // Der click läuft vor change: Das select hält hier noch den bisherigen Wert.
        if (event.target.matches('input[data-segmented-option]')) {
            if (segmentedSelect(event.target).value === event.target.value) { event.target.checked = false; setSegmentedValue(event.target, ''); }
            return;
        }
        const action = event.target.closest('[data-action]')?.dataset.action;
        if (action === 'new-record') return createRecord();
        if (action === 'next-record') return createNextRecord();
        if (action === 'new-project') return openProjectDialog(null, false);
        if (action === 'show-projects') return navigateUp('#/', showProjects);
        if (action === 'show-overview') return navigateUp(routeFor('overview'), showOverview);
        if (action === 'show-trash') return showTrash();
        if (action === 'edit-current-project' && state.currentProject) return openProjectDialog(state.currentProject, false);
        if (action === 'import-json') return $('#import-input').click();
        if (action === 'open-export') return openExportDialog();
        if (action === 'close-export') return $('#export-dialog').close();
        if (action === 'reset-filters') return resetFilters();
        if (action === 'dismiss-error') return clearError();
        if (action === 'toast-action') return runToastAction();
        if (action === 'confirm-ok') return resolveConfirmation(true);
        if (action === 'confirm-cancel') return resolveConfirmation(false);
        if (action === 'set-theme') return setTheme(event.target.closest('[data-action]').dataset.themeChoice);
        if (action === 'close-shortcuts') return $('#shortcuts-dialog').close();
        if (action === 'photo-prev') return showViewerPhoto(state.viewerIndex - 1);
        if (action === 'photo-next') return showViewerPhoto(state.viewerIndex + 1);
        if (action === 'close-photo-viewer') return $('#photo-viewer').close();
        if (action === 'persist-storage') return requestPersistentStorage({ announce: true });
        const statusChip = event.target.closest('[data-status-chip]');
        if (statusChip) { state.statusFilter = statusChip.dataset.statusChip; return renderOverview(); }
        if (action === 'toggle-filters') { $('#filter-panel').hidden = !$('#filter-panel').hidden; return renderFilterToggle(); }
        if (action === 'move-selected') return openMoveDialog([...state.selected]);
        if (action === 'close-project-dialog') { state.createAfterProjectSave = false; return $('#project-dialog').close(); }
        if (action === 'close-move-dialog') { state.moveIds = []; return $('#move-dialog').close(); }
        if (action === 'close-record-project-dialog') return $('#record-project-dialog').close();
        if (action === 'previous-step') return adjacentStep(-1);
        if (action === 'next-step') return adjacentStep(1);
        if (action === 'clear-selection') { state.selected.clear(); renderOverview(); return; }
        if (action === 'add-line') return openLineDialog();
        if (action === 'close-line-dialog') return $('#line-dialog').close();
        if (action === 'open-gallery') return $('#gallery-input').click();
        if (action === 'open-camera') return openCamera();
        if (action === 'close-camera') return cancelCamera();
        if (action === 'camera-done') return finishCamera();
        if (action === 'capture-photo') return capturePhoto();
        if (action === 'close-pdf-preview') return closePdfPreview();
        if (action === 'download-preview-pdf' && state.previewBlob) { downloadBlob(state.previewBlob, state.previewFilename || `Schachtprotokolle_${dateStamp()}.pdf`); return; }
        const step = event.target.closest('[data-go-step]')?.dataset.goStep;
        if (step) return goToStep(Number(step));
        const exportButton = event.target.closest('[data-export]');
        if (exportButton) return runExport(exportButton.dataset.export);
        const openable = openTarget(event.target);
        if (openable) {
            if (event.detail === 0 || lastPointerType !== 'mouse') return openItem(openable);
            return highlightItem(openable);
        }
        const recordButton = event.target.closest('[data-record-action]');
        if (recordButton?.dataset.recordAction === 'move') return openMoveDialog([recordButton.dataset.id]);
        if (recordButton?.dataset.recordAction === 'delete') return deleteRecord(recordButton.dataset.id);
        const projectButton = event.target.closest('[data-project-action]');
        if (projectButton?.dataset.projectAction === 'edit') return openProjectDialog(state.projects.find(project => project.id === projectButton.dataset.id), false);
        if (projectButton?.dataset.projectAction === 'delete') return deleteProject(projectButton.dataset.id);
        const trashButton = event.target.closest('[data-trash-action]');
        if (trashButton?.dataset.trashAction === 'restore') return restoreRecord(trashButton.dataset.id);
        if (trashButton?.dataset.trashAction === 'purge') return purgeRecord(trashButton.dataset.id);
        const projectTrashButton = event.target.closest('[data-project-trash-action]');
        if (projectTrashButton?.dataset.projectTrashAction === 'restore') return restoreProject(projectTrashButton.dataset.id);
        if (projectTrashButton?.dataset.projectTrashAction === 'purge') return purgeProject(projectTrashButton.dataset.id);
        const lineButton = event.target.closest('[data-line-action]');
        if (lineButton?.dataset.lineAction === 'edit') return openLineDialog(state.current.leitungen.find(line => line.id === lineButton.dataset.id));
        if (lineButton?.dataset.lineAction === 'delete') return deleteLine(lineButton.dataset.id);
        const photoButton = event.target.closest('[data-photo-action]');
        if (photoButton?.dataset.photoAction === 'delete') return deletePhoto(photoButton.dataset.id);
        const photoView = event.target.closest('[data-photo-view]');
        if (photoView) return openPhotoViewer(Number(photoView.dataset.photoView));
        const cameraShot = event.target.closest('[data-camera-shot]');
        if (cameraShot) {
            const [shot] = state.cameraShots.splice(Number(cameraShot.dataset.cameraShot), 1);
            if (shot) URL.revokeObjectURL(shot.url);
            return renderCameraShots();
        }
        const sketchTool = event.target.closest('[data-sketch-tool]');
        if (sketchTool) {
            $$('[data-sketch-tool]').forEach(button => { button.classList.toggle('is-active', button === sketchTool); button.setAttribute('aria-pressed', String(button === sketchTool)); });
            state.sketch.setTool(sketchTool.dataset.sketchTool, sketchTool.dataset.color); return;
        }
        const sketchAction = event.target.closest('[data-sketch-action]')?.dataset.sketchAction;
        if (sketchAction === 'undo') state.sketch.undo();
        if (sketchAction === 'redo') state.sketch.redo();
        if (sketchAction === 'clear' && await askConfirmation({ title: 'Skizze zurücksetzen', message: 'Die aktuelle Skizze wird gelöscht und neu begonnen.', confirmLabel: 'Skizze zurücksetzen' })) state.sketch.clear();
    });

    document.addEventListener('input', event => {
        if (!state.current || !event.target.matches('[data-field]')) return;
        setPath(state.current, event.target.dataset.field, event.target.value);
        if (event.target.dataset.field === 'allgemein.nummer') updateNumberHint();
        renderForm(); markEdited();
    });

    document.addEventListener('change', async event => {
        if (event.target.matches('[data-segmented-option]')) { if (event.target.checked) setSegmentedValue(event.target, event.target.value); return; }
        if (event.target === $('#step-picker')) { await goToStep(Number(event.target.value)); return; }
        if (event.target.matches('[data-field]') && state.current) {
            setPath(state.current, event.target.dataset.field, event.target.value); renderForm(); markEdited(); return;
        }
        if (event.target === $('#record-status') && state.current) { state.current.status = event.target.value; state.dirty = true; await saveCurrent(); renderForm(); return; }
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
        if (event.target === $('#gallery-input')) { await addPhotoFiles(event.target.files); event.target.value = ''; return; }
        // Die Kamera-App liefert ein Foto pro Aufruf; «Weiteres Foto» öffnet sie direkt wieder.
        if (event.target === $('#camera-fallback')) {
            const before = state.current.fotos.length;
            if (event.target.files.length) await addPhotoFiles(event.target.files);
            event.target.value = '';
            if (state.current.fotos.length > before) toast(`Foto ${state.current.fotos.length} eingefügt.`, { action: { label: 'Weiteres Foto', run: () => $('#camera-fallback').click() } });
            return;
        }
        if (event.target.matches('[data-select-id]')) { event.target.checked ? state.selected.add(event.target.dataset.selectId) : state.selected.delete(event.target.dataset.selectId); renderSelectionBar(); return; }
        if (event.target === $('#select-all')) { state.filteredRecords.forEach(record => event.target.checked ? state.selected.add(record.id) : state.selected.delete(record.id)); renderOverview(); return; }
        if (FILTER_SELECTS.some(selector => event.target.matches(selector))) renderOverview();
        if (event.target === $('#list-sort')) { await settingSet('listSort', event.target.value); renderOverview(); }
        if (event.target === $('#import-input')) { const file = event.target.files[0]; event.target.value = ''; await importJson(file); }
    });

    // bkw-search-bar: Tippen kommt als input aus dem Shadow DOM, das ×-Leeren nur als bkwClear.
    for (const [selector, render] of [['#filter-search', renderOverview], ['#project-search', renderProjects]]) {
        $(selector).addEventListener('input', render);
        $(selector).addEventListener('bkwClear', render);
    }
    $('#line-form').addEventListener('submit', event => { event.preventDefault(); saveLine(); });
    $('#project-form').addEventListener('submit', event => { event.preventDefault(); saveProjectForm(); });
    $('#move-form').addEventListener('submit', event => { event.preventDefault(); submitMove(); });
    $('#record-project-form').addEventListener('submit', event => { event.preventDefault(); submitRecordProject(); });

    const stepViewport = $('#step-viewport');
    let swipeStart = null;
    stepViewport.addEventListener('pointerdown', event => {
        swipeStart = null;
        if (event.target.closest('input, select, textarea, button, canvas, table, dialog')) return;
        swipeStart = { x: event.clientX, y: event.clientY };
    });
    // Übernimmt der Browser die Geste (Scrollen im Viewport), kommt pointercancel statt pointerup –
    // ein stehengebliebener Startpunkt würde sonst beim nächsten Tippen eine Wischgeste vortäuschen.
    stepViewport.addEventListener('pointercancel', () => { swipeStart = null; });
    stepViewport.addEventListener('pointerup', event => {
        if (!swipeStart) return;
        const dx = event.clientX - swipeStart.x, dy = event.clientY - swipeStart.y;
        swipeStart = null;
        if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
        adjacentStep(dx < 0 ? 1 : -1);
    });

    bindViewportReset();
    bindPhotoViewer();
    bindPhotoDrag();
    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
    window.addEventListener('beforeunload', event => { if (state.dirty) { event.preventDefault(); event.returnValue = ''; } });
    // Fehler aus Listenern landen hier: synchrone Würfe als error, verworfene Rückgabewerte
    // async-Aktionen als unhandledrejection. Beides zeigt der Banner, ohne Hülle pro Listener.
    window.addEventListener('error', event => showError(event.error || event.message));
    window.addEventListener('unhandledrejection', event => { event.preventDefault(); showError(event.reason); });
}

function updateOnlineStatus() { $('#offline-banner').hidden = navigator.onLine; }

// iPad/iOS Safari verschiebt bei eingeblendeter Bildschirmtastatur das Fenster, um ein Feld
// freizulegen – auch wenn html/body nicht scrollen. Nach dem Schliessen der Tastatur kann die
// Seite versetzt stehen bleiben (leerer Streifen unten, Fusszeile abgeschnitten). Nur im festen
// Layout (html overflow:hidden) zurücksetzen; im Telefon-Layout scrollt das Dokument regulär.
// Android Chrome verkleinert mit interactive-widget=resizes-content stattdessen das Layout; das
// fokussierte Feld kann dann unter dem neuen unteren Rand liegen und wird in die Mitte geholt.
function bindViewportReset() {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const revealFocus = () => {
        const field = document.activeElement;
        if (!field?.matches?.('input, select, textarea') || !field.closest('.view-scroll, dialog')) return;
        const { top, bottom } = field.getBoundingClientRect();
        if (top < 0 || bottom > viewport.height) field.scrollIntoView({ block: 'center', behavior: 'smooth' });
    };
    viewport.addEventListener('resize', () => {
        revealFocus();
        const keyboardClosed = viewport.height + 1 >= window.innerHeight;
        if (keyboardClosed && window.scrollY !== 0 && getComputedStyle(document.documentElement).overflow === 'hidden') window.scrollTo(0, 0);
    });
    // Die Tastatur erscheint erst nach dem Fokus; ein zweiter Blick nach dem Umbau des Layouts.
    document.addEventListener('focusin', () => setTimeout(revealFocus, 300));
}

async function registerServiceWorker() {
    // Unter «astro dev» kein Service Worker: Er würde den Entwicklungsstand cachen und es gibt keinen Build-Manifest.
    if (!('serviceWorker' in navigator) || location.protocol === 'file:' || import.meta.env?.DEV) return;
    try {
        // Entwicklung ohne Cache: index.html?nosw entfernt eine bestehende Registrierung,
        // damit kein veralteter Cache-Stand weiter ausgeliefert wird.
        if (new URLSearchParams(location.search).has('nosw')) {
            const registrations = await navigator.serviceWorker.getRegistrations();
            await Promise.all(registrations.map(registration => registration.unregister()));
            return;
        }
        // hadController: bei der Erstinstallation löst clients.claim() ebenfalls controllerchange aus – kein Reload.
        const hadController = Boolean(navigator.serviceWorker.controller);
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (hadController && !state.dirty && !state.current) location.reload();
        });
        await navigator.serviceWorker.register('./service-worker.js');
    } catch (error) { console.warn('Service Worker konnte nicht registriert werden:', error); }
}

async function init() {
    try {
        await openDatabase();
        const removed = await cleanupTrash();
        await refreshData();
        $('#list-sort').value = await settingGet('listSort', 'updatedAt-desc');
        state.backups = await settingGet('backups', {});
        state.sketch = new SketchPad($('#sketch-canvas'), markEdited);
        state.sketch.fitInto($('#sketch-stage'));
        bindEvents();
        updateOnlineStatus();
        renderTheme();
        $('#insecure-banner').hidden = window.isSecureContext !== false;
        renderProjects();
        await applyRoute();
        window.addEventListener('popstate', () => applyRoute());
        renderStorageStatus();
        registerServiceWorker();
        if (removed) toast(`${removed} abgelaufene ${removed === 1 ? 'Papierkorb-Eintrag' : 'Papierkorb-Einträge'} endgültig gelöscht.`);
        console.info(`Schachtprotokoll Next ${APP_VERSION} bereit.`);
    } catch (error) { showError(error); }
    // Signal für Tests und Werkzeuge: init ist durch – Oberfläche bedienbar oder Fehlerbanner sichtbar.
    finally { document.documentElement.dataset.appReady = 'true'; }
}

init();
