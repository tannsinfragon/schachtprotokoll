const VERSION = '2.0.23';
const CACHE = `schachtprotokoll-next-${VERSION}`;
const SHELL = [
    './', './index.html', './styles.css', './manifest.json',
    './js/boot.js', './js/config.js', './js/db.js', './js/model.js', './js/sketch.js', './js/export.js', './js/app.js',
    './assets/vendor/zip-writer.js', './assets/vendor/jspdf.umd.min.js',
    './assets/vendor/jspdf.plugin.autotable.min.js', './assets/vendor/xlsx.full.min.js'
];
const MEDIA = [
    './assets/logo.png',
    './assets/fonts/Figtree-Regular.ttf', './assets/fonts/Figtree-Medium.ttf',
    './assets/fonts/Figtree-SemiBold.ttf', './assets/fonts/Figtree-Bold.ttf',
    './assets/fonts/KlintforBKW-Regular.ttf', './assets/fonts/KlintforBKW-Bold.ttf',
    './assets/fonts/KlintforBKW-Italic.ttf', './assets/fonts/KlintforBKW-BoldItalic.ttf',
    './assets/icons/icon-192x192.png', './assets/icons/icon-512x512.png'
];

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
