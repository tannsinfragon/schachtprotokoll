const VERSION = '2.0.1';
const CACHE = `schachtprotokoll-next-${VERSION}`;
const SHELL = [
    './', './index.html', './styles.css', './manifest.json',
    './js/config.js', './js/db.js', './js/model.js', './js/sketch.js', './js/export.js', './js/app.js',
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
        await cache.addAll(SHELL);
        await Promise.all(MEDIA.map(asset => cache.add(asset).catch(error => console.warn(`Nicht zwischengespeichert: ${asset}`, error))));
        await self.skipWaiting();
    }));
});

self.addEventListener('activate', event => {
    event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('schachtprotokoll-next-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;
    const url = new URL(event.request.url);
    if (url.origin !== self.location.origin) return;
    if (event.request.mode === 'navigate') {
        event.respondWith(fetch(event.request).then(response => {
            const copy = response.clone();
            caches.open(CACHE).then(cache => cache.put('./index.html', copy));
            return response;
        }).catch(() => caches.match('./index.html')));
        return;
    }
    event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
        if (response.ok) caches.open(CACHE).then(cache => cache.put(event.request, response.clone()));
        return response;
    })));
});
