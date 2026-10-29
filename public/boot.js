// Startüberwachung als klassisches Skript vor app.js. Scheitert das Modul schon beim Laden (z. B. ein
// Import, den eine zwischengespeicherte Datei noch nicht exportiert), ist der Fehler-Listener aus app.js
// nie registriert worden: Alle Buttons blieben stumm. Dieses Skript macht den Fehler sichtbar und bietet
// an, den Zwischenspeicher zu leeren. Die erfassten Daten (IndexedDB) bleiben dabei unberührt.
(() => {
    const ready = () => document.documentElement.dataset.appReady === 'true';
    const show = message => {
        if (ready()) return;
        const banner = document.getElementById('error-banner');
        document.getElementById('error-message').textContent = `Die App konnte nicht starten: ${message}`;
        document.getElementById('error-repair').hidden = false;
        banner.hidden = false;
    };
    window.addEventListener('error', event => show(event.error?.message || event.message || 'Unbekannter Fehler'));
    window.addEventListener('unhandledrejection', event => show(event.reason?.message || String(event.reason)));
    // Länger als die Notbremse der Datenbank (8 s): Meldet app.js selbst einen Fehler, ist appReady gesetzt.
    setTimeout(() => { if (!ready()) show('Keine Rückmeldung nach 12 Sekunden.'); }, 12000);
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
