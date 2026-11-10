// Vorlage: Die Integration service-worker.mjs ersetzt beim Build die Platzhalter durch den Inhalts-Hash
// und die Dateiliste aus dist/. Ein neuer Build mit geänderten Dateien ergibt automatisch eine neue VERSION.
const VERSION = '__VERSION__';
const CACHE = `schachtprotokoll-next-${VERSION}`;
const SHELL = __SHELL__;
const MEDIA = __MEDIA__;

// Ältere App-Versionen kennen die Update-Schaltfläche noch nicht. Sie erhalten dieses Update
// einmal automatisch; ab der nächsten Version wartet der Worker auf die Aktion des Benutzers.
function supportsManualUpdates(worker) {
    if (!worker) return Promise.resolve(true);
    return new Promise(resolve => {
        const channel = new MessageChannel();
        const timer = setTimeout(() => { channel.port1.close(); resolve(false); }, 3000);
        channel.port1.onmessage = event => {
            clearTimeout(timer);
            channel.port1.close();
            resolve(event.data?.supportsManualUpdates === true);
        };
        try { worker.postMessage({ type: 'CHECK_OFFLINE_READY', urls: [] }, [channel.port2]); }
        catch { clearTimeout(timer); channel.port1.close(); resolve(false); }
    });
}

self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE).then(async cache => {
        // cache: 'reload' umgeht den HTTP-Cache: sonst kann ein neuer Stand neben veralteten Dateien landen.
        const fresh = url => new Request(url, { cache: 'reload' });
        await cache.addAll(SHELL.map(fresh));
        await Promise.all(MEDIA.map(asset => cache.add(fresh(asset)).catch(error => console.warn(`Nicht zwischengespeichert: ${asset}`, error))));
        if (!await supportsManualUpdates(self.registration.active)) await self.skipWaiting();
    }));
});

self.addEventListener('activate', event => {
    event.waitUntil(caches.keys().then(keys => {
        // Eine ältere Version behalten, solange andere offene Tabs noch deren Dateien benötigen können.
        const old = keys.filter(key => key.startsWith('schachtprotokoll-next-') && key !== CACHE);
        return Promise.all(old.slice(0, -1).map(key => caches.delete(key)));
    }).then(() => self.clients.claim()));
});

// Die App bestätigt die Offline-Bereitschaft erst, wenn ihr kontrollierender Worker alle
// benötigten Startdateien in seinem eigenen Cache findet.
self.addEventListener('message', event => {
    if (event.data?.type === 'ACTIVATE_UPDATE') { event.waitUntil(self.skipWaiting()); return; }
    if (event.data?.type !== 'CHECK_OFFLINE_READY' || !event.ports[0]) return;
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE);
        const missing = [];
        for (const url of event.data.urls) if (!await cache.match(url, { ignoreVary: true })) missing.push(url);
        event.ports[0].postMessage({ missing, supportsManualUpdates: true });
    })().catch(() => event.ports[0].postMessage({ error: 'Cache konnte nicht geprüft werden.' })));
});

// Navigationen kommen ausschliesslich aus dem aktuellen Cache. Für Dateien dürfen offene Tabs
// bei einem Versionswechsel noch auf den vorherigen Cache zurückgreifen.
// ignoreSearch nur für Seitenaufrufe: index.html?nosw trifft denselben Eintrag wie index.html.
// ignoreVary ist für die vorab gespeicherten statischen Dateien nötig: Server können Vary: Origin
// senden, obwohl bei Modul- und Installationsanfragen unterschiedliche Origin-Header auftreten.
self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;
    if (new URL(event.request.url).origin !== self.location.origin) return;
    const ignoreSearch = event.request.mode === 'navigate';
    event.respondWith((async () => {
        const current = await caches.open(CACHE);
        const cached = await current.match(event.request, { ignoreSearch, ignoreVary: true });
        if (cached) return cached;
        if (!ignoreSearch) {
            const keys = (await caches.keys()).filter(key => key.startsWith('schachtprotokoll-next-') && key !== CACHE);
            for (const key of keys.reverse()) {
                const old = await caches.open(key);
                const previous = await old.match(event.request, { ignoreVary: true });
                if (previous) return previous;
            }
        }
        return fetch(event.request);
    })());
});
