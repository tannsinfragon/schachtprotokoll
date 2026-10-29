// Vorlage: Die Integration service-worker.mjs ersetzt beim Build die Platzhalter durch den Inhalts-Hash
// und die Dateiliste aus dist/. Ein neuer Build mit geänderten Dateien ergibt automatisch eine neue VERSION.
const VERSION = '__VERSION__';
const CACHE = `schachtprotokoll-next-${VERSION}`;
const SHELL = __SHELL__;
const MEDIA = __MEDIA__;

self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE).then(async cache => {
        // cache: 'reload' umgeht den HTTP-Cache: sonst kann ein neuer Stand neben veralteten Dateien landen.
        const fresh = url => new Request(url, { cache: 'reload' });
        await cache.addAll(SHELL.map(fresh));
        await Promise.all(MEDIA.map(asset => cache.add(fresh(asset)).catch(error => console.warn(`Nicht zwischengespeichert: ${asset}`, error))));
        await self.skipWaiting();
    }));
});

self.addEventListener('activate', event => {
    event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('schachtprotokoll-next-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

// Eine Regel: Der Cache enthält genau SHELL und MEDIA der aktuellen VERSION, alles andere kommt
// aus dem Netz. Auch die App-Seite selbst wird cache-first geliefert, damit index.html und JS/CSS
// immer aus demselben Versionsstand stammen; ein neuer Stand kommt nur mit neuer VERSION.
// ignoreSearch nur für Seitenaufrufe: index.html?nosw trifft denselben Eintrag wie index.html,
// übrige Anfragen mit Parametern werden nicht stillschweigend durch die Datei ohne Parameter ersetzt.
self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;
    if (new URL(event.request.url).origin !== self.location.origin) return;
    const ignoreSearch = event.request.mode === 'navigate';
    event.respondWith(caches.match(event.request, { ignoreSearch }).then(cached => cached || fetch(event.request)));
});
