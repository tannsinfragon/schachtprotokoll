import { build } from 'vite';
import { fileURLToPath } from 'node:url';

// Ein lokales ES-Modul für App, Node- und Browsertests. Keine CDN-Zugriffe zur Laufzeit.
await build({
    configFile: false,
    publicDir: false,
    logLevel: 'warn',
    build: {
        outDir: fileURLToPath(new URL('../src/lib/backup/generated/', import.meta.url)),
        emptyOutDir: false,
        lib: {
            entry: fileURLToPath(new URL('../src/lib/backup/vendor-entry.js', import.meta.url)),
            formats: ['es'],
            fileName: () => 'vendor.js'
        },
        minify: true
    }
});
