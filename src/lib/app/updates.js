import { state } from './state.js';
import { $ } from './dom.js';
import { showError, toast } from './feedback.js';
import { saveCurrent } from './form.js';
import { exportScripts } from '../export/libraries.js';

let updateRegistration = null;
let updateActivated = false;
let updateRequested = false;

export async function applyAppUpdate() {
    const button = $('#app-update');
    if (button.disabled) return;
    if (document.querySelector('dialog[open]')) { toast('Dialog zuerst abschliessen.'); return; }
    button.disabled = true;
    try {
        await saveCurrent();
        if (state.dirty) { toast('Änderungen konnten nicht gespeichert werden.'); return; }
        if (document.querySelector('dialog[open]')) { toast('Dialog zuerst abschliessen.'); return; }
        if (updateRegistration?.waiting) {
            updateRequested = true;
            updateRegistration.waiting.postMessage({ type: 'ACTIVATE_UPDATE' });
            setTimeout(() => {
                if (!updateRequested) return;
                updateRequested = false;
                button.disabled = false;
                toast('Update konnte nicht aktiviert werden.');
            }, 20000);
            return;
        }
        if (updateActivated) { location.reload(); return; }
        button.hidden = true;
        toast('Kein Update verfügbar.');
    } catch (error) { showError(error); }
    finally { if (!updateRequested) button.disabled = false; }
}

export async function registerServiceWorker() {
    // Unter «astro dev» kein Service Worker: Er würde den Entwicklungsstand cachen und es gibt keinen Build-Manifest.
    if (!('serviceWorker' in navigator) || location.protocol === 'file:' || import.meta.env?.DEV) return;
    try {
        // boot.js entfernt bei ?nosw die Registrierung für den eigenen App-Pfad.
        if (new URLSearchParams(location.search).has('nosw')) return;
        // Bei der Erstinstallation entsteht ebenfalls ein controllerchange; erst ein späterer Wechsel ist ein Update.
        let hadController = Boolean(navigator.serviceWorker.controller);
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            const wasControlled = hadController;
            hadController = Boolean(navigator.serviceWorker.controller);
            if (!wasControlled) return;
            updateActivated = true;
            if (updateRequested) {
                updateRequested = false;
                if (state.dirty || state.saving || document.querySelector('dialog[open]')) {
                    $('#app-update').disabled = false;
                    toast('Änderungen vor dem Update abschliessen.');
                    return;
                }
                location.reload();
            } else $('#app-update').hidden = false;
        });
        const registration = await navigator.serviceWorker.register('./service-worker.js');
        updateRegistration = registration;
        const showWaitingUpdate = () => {
            if (registration.waiting && navigator.serviceWorker.controller) $('#app-update').hidden = false;
        };
        const watchInstalling = () => {
            const worker = registration.installing;
            if (!worker) return;
            worker.addEventListener('statechange', () => {
                if (worker.state === 'installed' && navigator.serviceWorker.controller) $('#app-update').hidden = false;
            });
        };
        registration.addEventListener('updatefound', watchInstalling);
        watchInstalling();
        showWaitingUpdate();
        let checkingUpdate = false;
        const checkUpdate = () => {
            if (!navigator.onLine || !registration.active || registration.waiting || checkingUpdate) return;
            checkingUpdate = true;
            registration.update().catch(error => console.warn('Updateprüfung fehlgeschlagen:', error)).finally(() => { checkingUpdate = false; });
        };
        window.addEventListener('online', checkUpdate);
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkUpdate(); });
        setInterval(checkUpdate, 60000);
        checkUpdate();
        await navigator.serviceWorker.ready;
        if (!navigator.serviceWorker.controller) {
            await new Promise((resolve, reject) => {
                const timer = setTimeout(() => reject(new Error('Die Seite wird nicht vom Service Worker kontrolliert.')), 15000);
                navigator.serviceWorker.addEventListener('controllerchange', () => {
                    if (navigator.serviceWorker.controller) { clearTimeout(timer); resolve(); }
                }, { once: true });
                registration.active?.postMessage({ type: 'CLAIM_CLIENT' });
            });
        }
        // Nicht nur die Aktivierung prüfen: Die Startadresse und die tatsächlich eingebundenen
        // Skripte und Stylesheets müssen im Cache des kontrollierenden Workers vorhanden sein.
        const urls = [...new Set([
            registration.scope,
            new URL('index.html', registration.scope).href,
            ...exportScripts.map(src => new URL(src, registration.scope).href),
            ...[...document.querySelectorAll('script[src], link[rel="stylesheet"]')].map(element => element.src || element.href)
        ].filter(url => new URL(url).origin === location.origin))];
        const result = await new Promise((resolve, reject) => {
            const channel = new MessageChannel();
            const timer = setTimeout(() => { channel.port1.close(); reject(new Error('Offline-Cache antwortet nicht.')); }, 15000);
            channel.port1.onmessage = event => { clearTimeout(timer); channel.port1.close(); resolve(event.data); };
            navigator.serviceWorker.controller.postMessage({ type: 'CHECK_OFFLINE_READY', urls }, [channel.port2]);
        });
        if (!Array.isArray(result?.missing) || result.missing.length) throw new Error(result?.error || `Offline-Cache unvollständig: ${(result?.missing || []).join(', ')}`);
        document.documentElement.dataset.offlineReady = 'true';
        toast('Offline-Kopie ist bereit.');
    } catch (error) {
        document.documentElement.dataset.offlineReady = 'false';
        console.warn('Offline-Kopie nicht verfügbar:', error);
        toast('Offline-Kopie nicht verfügbar. Verbindung prüfen und Seite neu laden.');
    }
}
