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
    const scope = new URL('./', location.href).href;
    async function unregisterApp() {
        const registration = await navigator.serviceWorker?.getRegistration(scope);
        // getRegistration kann den übergeordneten Worker einer anderen App liefern.
        if (registration?.scope !== scope) return;
        const script = new URL('service-worker.js', scope).href;
        const worker = registration.active || registration.waiting || registration.installing;
        if (worker?.scriptURL === script) await registration.unregister();
    }
    if (new URLSearchParams(location.search).has('nosw')) unregisterApp().catch(console.warn);
    document.addEventListener('click', async event => {
        if (!event.target.closest('#error-repair')) return;
        try {
            await unregisterApp();
            const keys = await window.caches?.keys() || [];
            const prefix = `schachtprotokoll-next-${encodeURIComponent(scope)}-`;
            for (const key of keys) {
                if (key.startsWith(prefix)) { await caches.delete(key); continue; }
                if (!/^schachtprotokoll-next-[a-f0-9]{12}$/.test(key)) continue;
                const cache = await caches.open(key);
                if (await cache.match(scope, { ignoreVary: true })) await caches.delete(key);
            }
        } finally { location.reload(); }
    });
})();
