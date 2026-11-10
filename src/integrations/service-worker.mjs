// Schreibt nach dem Build dist/service-worker.js aus src/sw/service-worker.template.js. Die gehashten
// Dateinamen unter _astro/ kennt erst der Build; deshalb gibt es keine handgepflegte Dateiliste mehr.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEMPLATE = fileURLToPath(new URL('../sw/service-worker.template.js', import.meta.url));
// Schriften, Icons und Logos dürfen beim Installieren fehlen (siehe MEDIA in der Vorlage), alles andere nicht.
const isMedia = file => /^(assets\/(fonts|icons|logo)|vendor\/fuse\/assets\/fonts)\//.test(file);

function listFiles(root, directory = root) {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const file = path.join(directory, entry.name);
        if (entry.name.startsWith('.')) return [];
        return entry.isDirectory() ? listFiles(root, file) : [path.relative(root, file).split(path.sep).join('/')];
    });
}

export default function serviceWorker() {
    return {
        name: 'schachtprotokoll-service-worker',
        hooks: {
            'astro:build:done': ({ dir, logger }) => {
                const root = fileURLToPath(dir);
                const files = listFiles(root).filter(file => file !== 'service-worker.js' && !file.endsWith('.map')).sort();
                const template = fs.readFileSync(TEMPLATE, 'utf8');
                // Auch Änderungen an der Worker-Logik brauchen einen eigenen Cache.
                const hash = crypto.createHash('sha256').update(template);
                for (const file of files) hash.update(file).update(fs.readFileSync(path.join(root, file)));
                const version = hash.digest('hex').slice(0, 12);
                const urls = list => JSON.stringify(list.map(file => `./${file}`), null, 4).replace(/\n\]$/, '\n]');
                const shell = ['', ...files.filter(file => !isMedia(file))];
                const source = template
                    .replace('__VERSION__', version)
                    .replace('__SHELL__', urls(shell))
                    .replace('__MEDIA__', urls(files.filter(isMedia)));
                fs.writeFileSync(path.join(root, 'service-worker.js'), source);
                logger.info(`service-worker.js ${version}: ${shell.length} Shell-, ${files.filter(isMedia).length} Mediendateien`);
            }
        }
    };
}
