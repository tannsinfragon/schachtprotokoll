// Startüberwachung als klassisches Skript vor app.js. Scheitert das Modul schon beim Laden (z. B. ein
// Import, den eine zwischengespeicherte Datei noch nicht exportiert), ist der Fehler-Listener aus app.js
// nie registriert worden: Alle Buttons blieben stumm. Dieses Skript macht den Fehler sichtbar und bietet
// an, den Zwischenspeicher zu leeren. Die erfassten Daten (IndexedDB) bleiben dabei unberührt.
(() => {
    document.documentElement.dataset.appStage = 'JavaScript-Einstiegspunkt nicht gestartet';
    const ready = () => document.documentElement.dataset.appReady === 'true';
    const show = message => {
        if (ready()) return;
        const banner = document.getElementById('error-banner');
        const label = document.getElementById('error-message');
        if (!banner || !label) { console.error('Die App konnte nicht starten:', message); return; }
        label.textContent = `Die App konnte nicht starten: ${message}`;
        const repair = document.getElementById('error-repair');
        if (repair) repair.hidden = false;
        banner.hidden = false;
    };
    window.addEventListener('error', event => {
        const script = event.target instanceof HTMLScriptElement ? event.target : null;
        if (script?.type === 'module' && script.src) {
            show(`JavaScript-Modul nicht geladen: ${new URL(script.src).pathname}`);
            return;
        }
        show(event.error?.message || event.message || 'Unbekannter Fehler');
    }, true);
    window.addEventListener('unhandledrejection', event => show(event.reason?.message || String(event.reason)));
    // Länger als die Notbremse der Datenbank (8 s): Meldet app.js selbst einen Fehler, ist appReady gesetzt.
    setTimeout(() => {
        if (!ready()) show(`Keine Rückmeldung nach 12 Sekunden (Startphase: ${document.documentElement.dataset.appStage || 'unbekannt'}).`);
    }, 12000);
    document.addEventListener('click', async event => {
        if (!event.target.closest('#error-repair')) return;
        try {
            const registrations = await navigator.serviceWorker?.getRegistrations() || [];
            await Promise.all(registrations.map(registration => registration.unregister()));
            const keys = await caches?.keys() || [];
            await Promise.all(keys.filter(key => key.startsWith('schachtprotokoll-next-')).map(key => caches.delete(key)));
        } finally { location.reload(); }
    });
})();
