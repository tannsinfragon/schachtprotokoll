// Beobachtet die gebaute App im gleichen Ursprung. Die Messung endet bei der
// DOM-Rückmeldung. Es gibt kein Abtastintervall, das kurze Vorgänge aufrundet.
export function untilApp(doc, condition, label, timeoutMs = 60000) {
    return new Promise((resolve, reject) => {
        const observer = new MutationObserver(check);
        const timeout = setTimeout(() => finish(new Error('Zeitüberschreitung bei ' + label)), timeoutMs);
        function finish(error) {
            observer.disconnect();
            clearTimeout(timeout);
            if (error) reject(error);
            else resolve(performance.now());
        }
        function check() {
            const banner = doc.querySelector('#error-banner');
            if (banner && !banner.hidden) finish(new Error(banner.querySelector('#error-message')?.textContent || banner.textContent));
            else if (condition()) finish();
        }
        observer.observe(doc.documentElement, { attributes: true, childList: true, subtree: true, characterData: true });
        check();
    });
}

export async function loadProject(frame, projectId, wifiRun) {
    const loaded = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('App konnte nicht geladen werden. Verbindung prüfen.')), 60000);
        frame.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
    });
    const page = wifiRun ? './index.html?nosw&run=' + encodeURIComponent(wifiRun) : '/index.html';
    frame.src = page + '#/projekt/' + encodeURIComponent(projectId);
    frame.title = 'Schachtprotokoll unter Messung';
    document.body.append(frame);
    await loaded;
    const doc = frame.contentDocument;
    await untilApp(doc, () => doc.documentElement.dataset.appReady === 'true' && !doc.querySelector('#overview-view').hidden, 'App starten');
    await doc.fonts.ready;
    if (!wifiRun) await untilApp(doc, () => doc.documentElement.dataset.offlineReady === 'true', 'Offline-Kopie');
}
