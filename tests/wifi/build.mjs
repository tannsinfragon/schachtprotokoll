import { build } from 'astro';
import { randomBytes } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, relative, sep } from 'node:path';

// Eigenes Verzeichnis und eigener Build. Die Messseite und die App im iframe
// importieren dieselbe Testkonfiguration. dist/ bleibt für den Einsatz unverändert.
export async function buildMeasurement({ downloadOnly = false } = {}) {
    const base = '/' + randomBytes(18).toString('base64url') + '/';
    const outDir = './.wifi-build/';
    const config = fileURLToPath(new URL('../../src/lib/config.js', import.meta.url)).replaceAll('\\', '/');
    await build({
        configFile: false, base, outDir, logLevel: 'warn',
        build: { format: 'file' },
        integrations: [{
            name: 'geraetemessung',
            hooks: {
                'astro:config:setup': ({ injectRoute }) => {
                    injectRoute({ pattern: '/test', entrypoint: './tests/wifi/test.astro' });
                }
            }
        }],
        vite: {
            define: { __SAVE_ON_TABLET__: JSON.stringify(downloadOnly) },
            plugins: [{
                name: 'messdatenbank',
                enforce: 'pre',
                load(id, options) {
                    if (!options?.ssr && id === config) return `export * from './config.js?original';
                        export { DB_NAME } from '../../tests/wifi/database.js';`;
                }
            }]
        }
    });
    // Keine beliebigen Dateipfade aus Anfragen öffnen. Nur statische Dateien
    // aus diesem Build als festen Satz für die gesamte Sitzung übernehmen.
    const files = new Map();
    for (const entry of await readdir(outDir, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const file = join(entry.parentPath, entry.name);
        const name = relative(outDir, file).split(sep).join('/');
        if (/^(?:index\.html|test\.html|boot\.js|manifest\.json|(?:_astro|assets|vendor)\/.+\.(?:css|js|woff2|ttf|png|svg))$/.test(name)) {
            const bytes = await readFile(file);
            // Das HTTPS-Paket kann in einem beliebigen eigenen Unterordner liegen.
            files.set(name, downloadOnly && name.endsWith('.html')
                ? Buffer.from(bytes.toString('utf8').replaceAll(base + '_astro/', './_astro/'))
                : bytes);
            // WebKit löst die Schriften aus der CSS-Datei teilweise relativ zum Dokument auf.
            if (name.startsWith('vendor/fuse/assets/fonts/')) files.set(name.slice('vendor/fuse/'.length), files.get(name));
        }
    }
    if (!files.has('test.html') || !files.has('index.html')) throw new Error('Unvollständiger WLAN-Build.');
    return { base, files };
}
