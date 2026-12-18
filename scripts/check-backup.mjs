import fs, { openAsBlob } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertHeader, assertPath, parseJson } from '../src/lib/backup/format.js';
import { DELIVERY_VERSION, deliveryRecord, deliveryVersion } from '../src/lib/backup/delivery.js';
import { MAX_ARCHIVE_FILES, MAX_JSON_BYTES, BLOCK_BYTES } from '../src/lib/backup/constants.js';
import { BlobReader, BlobWriter, ZipReader, configure, sha256 } from '../src/lib/backup/generated/vendor.js';

configure({ useWebWorkers: false, chunkSize: BLOCK_BYTES });
const digest = hash => [...hash.digest()].map(byte => byte.toString(16).padStart(2, '0')).join('');
const emptyReport = source => ({ source, valid: true, manifests: 0, records: 0, photos: 0, sketches: 0, errors: [] });
function fail(report, message) { report.valid = false; report.errors.push(message); }
function recordMedia(report, record, label) {
    for (const photo of record.fotos || []) {
        report.photos++;
        if (typeof photo.data !== 'string' || !/^data:[^,]*,/.test(photo.data)) fail(report, `Eingebettetes Originalfoto fehlt: ${label}.`);
    }
    if (record.skizze?.image) {
        report.sketches++;
        if (typeof record.skizze.image !== 'string' || !/^data:[^,]*,/.test(record.skizze.image)) fail(report, `Ungültiges Skizzenbild: ${label}.`);
    }
}

async function checkDelivery(manifest, read, exists, size, report, label) {
    report.manifests++;
    if (!manifest.project?.id || !Array.isArray(manifest.records) || !Array.isArray(manifest.files)) { fail(report, `Ungültiges Manifest: ${label}.`); return; }
    const version = deliveryVersion(manifest);
    const expected = new Set(manifest.records), actual = new Map(), files = new Map(), used = new Set();
    if (expected.size !== manifest.records.length) fail(report, `Doppelte Schacht-IDs im Manifest: ${label}.`);
    let jsonCount = 0;
    for (const file of manifest.files) {
        assertPath(file.path);
        if (files.has(file.path)) fail(report, `Dateipfad mehrfach aufgeführt: ${file.path}.`);
        files.set(file.path, file);
        if (!await exists(file.path)) { fail(report, `Datei fehlt: ${file.path}.`); continue; }
    }
    for (const file of manifest.files) {
        if (file.type !== 'json') continue;
        if (!await exists(file.path)) continue;
        jsonCount++;
        const payload = await read(file.path);
        if (!Array.isArray(payload.records) || payload.records.length !== 1) { fail(report, `Eine eindeutige Schachtdatei fehlt: ${file.path}.`); continue; }
        const record = payload.records[0];
        report.records++;
        if (record.id !== file.recordId) fail(report, `Manifest-ID ${file.recordId} passt nicht zur Datei-ID ${record.id}: ${file.path}.`);
        if (actual.has(record.id)) fail(report, `Schacht-ID ${record.id} mehrfach enthalten: ${actual.get(record.id)} und ${file.path}.`);
        actual.set(record.id, file.path);
        if (!expected.has(record.id)) fail(report, `Nicht im Manifest aufgeführte Schacht-ID: ${record.id}.`);
        if (record.projectId !== manifest.project.id || !payload.projects?.some(project => project.id === manifest.project.id)) fail(report, `Projektzuordnung stimmt nicht: ${file.path}.`);
        if (version === DELIVERY_VERSION) {
            const { media } = deliveryRecord(payload, file, manifest.project.id, files);
            for (const ref of media) {
                if (used.has(ref.path) || !await exists(ref.path) || await size(ref.path) !== ref.size) fail(report, `Originalmedium fehlt, ist unvollständig oder mehrfach zugeordnet: ${ref.path}.`);
                used.add(ref.path);
                if (ref.kind === 'photo') report.photos++;
                else report.sketches++;
            }
        } else recordMedia(report, record, file.path);
    }
    if (version === DELIVERY_VERSION && manifest.files.some(file => ['foto', 'skizze'].includes(file.type) && !used.has(file.path))) fail(report, 'Originalmedium ohne Schachtzuordnung.');
    if (jsonCount !== manifest.records.length) fail(report, `Anzahl Schachtdateien und Manifest stimmen nicht: ${label}.`);
    for (const id of expected) if (!actual.has(id)) fail(report, `Schacht-ID aus dem Manifest fehlt: ${id}.`);
}

function directoryManifests(root) {
    const files = [];
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        const full = path.join(root, entry.name);
        if (entry.isDirectory()) files.push(...directoryManifests(full));
        else if (entry.isFile() && entry.name === 'manifest.json') files.push(full);
    }
    return files;
}

async function checkDirectory(root, report) {
    const manifests = directoryManifests(root);
    if (!manifests.length) { fail(report, 'Kein manifest.json gefunden.'); return; }
    for (const filename of manifests) {
        const base = path.dirname(filename);
        function resolveFile(relative) {
            assertPath(relative);
            // Entpackprogramme können den gemeinsamen Projektordner bereits entfernt haben.
            const candidates = [relative, relative.split('/').slice(1).join('/')].filter(Boolean).map(value => path.resolve(base, value));
            const matches = [...new Set(candidates)].filter(value => {
                const local = path.relative(base, value);
                return local && !local.startsWith('..' + path.sep) && !path.isAbsolute(local) && fs.existsSync(value) && fs.statSync(value).isFile();
            });
            if (matches.length > 1) throw new Error(`Mehrdeutiger Dateipfad: ${relative}.`);
            return matches[0];
        }
        const manifest = JSON.parse(fs.readFileSync(filename, 'utf8'));
        await checkDelivery(manifest, name => JSON.parse(fs.readFileSync(resolveFile(name), 'utf8')),
            name => Boolean(resolveFile(name)), name => fs.statSync(resolveFile(name)).size, report, filename);
    }
    report.integrity = 'Zuordnung und Vollständigkeit.';
}

async function checkZip(filename, report) {
    const reader = new ZipReader(new BlobReader(await openAsBlob(filename)), { checkCrc32: true, strictness: 'strict', useWebWorkers: false });
    try {
        const entries = new Map();
        for await (const entry of reader.getEntriesGenerator()) {
            if (entry.directory) continue;
            assertPath(entry.filename);
            if (entries.has(entry.filename) || entries.size >= MAX_ARCHIVE_FILES) throw new Error('Doppelte oder zu viele ZIP-Einträge.');
            entries.set(entry.filename, entry);
        }
        async function readJson(name) {
            const entry = entries.get(name);
            if (!entry || entry.uncompressedSize > MAX_JSON_BYTES) throw new Error(`JSON-Datei fehlt oder ist zu gross: ${name}.`);
            const blob = await entry.getData(new BlobWriter());
            return parseJson(await blob.arrayBuffer(), name);
        }
        if (!entries.has('backup.json')) {
            const manifests = [...entries.keys()].filter(name => /(^|\/)manifest\.json$/.test(name));
            if (manifests.length !== 1) throw new Error('Ein eindeutiges Projektmanifest fehlt.');
            await checkDelivery(await readJson(manifests[0]), readJson, name => entries.has(name), async name => {
                let length = 0;
                await entries.get(name).getData(new WritableStream({ write(bytes) { length += bytes.length; } }));
                return length;
            }, report, manifests[0]);
            report.integrity = 'Zuordnung, Vollständigkeit und ZIP-Prüfsummen.';
            return;
        }
        const header = assertHeader(await readJson('backup.json'));
        const complete = await readJson('complete.json');
        const manifestEntry = entries.get('manifest.ndjson');
        if (!manifestEntry || manifestEntry.uncompressedSize > MAX_JSON_BYTES) throw new Error('Dateiverzeichnis fehlt oder ist zu gross.');
        const manifest = await manifestEntry.getData(new BlobWriter());
        const manifestHash = sha256.create();
        for (let offset = 0; offset < manifest.size; offset += BLOCK_BYTES) manifestHash.update(new Uint8Array(await manifest.slice(offset, offset + BLOCK_BYTES).arrayBuffer()));
        if (complete.backupId !== header.backupId || digest(manifestHash) !== complete.manifestSha256) throw new Error('Abschlussnachweis oder Prüfsumme des Dateiverzeichnisses stimmt nicht.');
        const inventory = new Map(), references = new Set(), ids = new Set(), projects = new Map(), records = [], owners = new Map();
        const counts = { projects: 0, projectTrash: 0, records: 0, trash: 0, settings: 0, media: 0 };
        for (const text of (await manifest.text()).split(/\r?\n/).filter(Boolean)) {
            const file = JSON.parse(text); assertPath(file.path);
            if (inventory.has(file.path)) throw new Error(`Datei mehrfach aufgeführt: ${file.path}.`);
            inventory.set(file.path, file);
            const entry = entries.get(file.path);
            if (!entry || entry.uncompressedSize !== file.size) { fail(report, `Datei fehlt oder Grösse stimmt nicht: ${file.path}.`); continue; }
            const hash = sha256.create();
            await entry.getData(new WritableStream({ write(bytes) { hash.update(bytes); } }));
            if (digest(hash) !== file.sha256) fail(report, `SHA-256-Prüfsumme stimmt nicht: ${file.path}.`);
            if (file.kind === 'media') { counts.media++; continue; }
            if (file.kind === 'header') continue;
            if (!Object.hasOwn(counts, file.store) || file.store === 'media') { fail(report, `Ungültiger Speicher: ${file.path}.`); continue; }
            counts[file.store]++;
            const envelope = await readJson(file.path), data = envelope.data;
            const id = file.store === 'settings' ? data?.key : data?.id;
            if (id !== file.id) fail(report, `Datensatz-ID passt nicht zum Dateiverzeichnis: ${file.path}.`);
            const identity = `${['records', 'trash'].includes(file.store) ? 'record' : ['projects', 'projectTrash'].includes(file.store) ? 'project' : 'setting'}/${id}`;
            if (ids.has(identity)) fail(report, `Datensatz-ID mehrfach enthalten: ${id}.`);
            ids.add(identity);
            if (file.kind === 'project') projects.set(id, file.store);
            if (file.kind === 'record') {
                report.records++;
                records.push({ id, projectId: data.projectId, store: file.store });
                const photos = new Set();
                for (const ref of envelope.media || []) {
                    assertPath(ref.path);
                    if (references.has(ref.path)) fail(report, `Medium mehrfach zugeordnet: ${ref.path}.`);
                    references.add(ref.path);
                    owners.set(ref.path, { id, store: file.store });
                    if (ref.kind === 'photo') {
                        report.photos++;
                        if (!Number.isInteger(ref.index) || photos.has(ref.index) || !data.fotos?.[ref.index] || (data.fotos[ref.index].id ?? null) !== ref.photoId) fail(report, `Fotozuordnung stimmt nicht: ${file.path}.`);
                        photos.add(ref.index);
                    }
                    if (ref.kind === 'sketch') report.sketches++;
                }
                if (photos.size !== data.fotos?.length) fail(report, `Originalfoto fehlt: ${file.path}.`);
            }
        }
        for (const name of entries.keys()) if (!['manifest.ndjson', 'complete.json'].includes(name) && !inventory.has(name)) fail(report, `Nicht aufgeführte Datei im ZIP: ${name}.`);
        for (const name of references) {
            const file = inventory.get(name), owner = owners.get(name);
            if (file?.kind !== 'media' || file.recordId !== owner.id || file.store !== owner.store) fail(report, `Referenziertes Originalmedium fehlt oder ist falsch zugeordnet: ${name}.`);
        }
        for (const record of records) if (!projects.has(record.projectId) || (record.store === 'records' && projects.get(record.projectId) !== 'projects')) fail(report, `Projektzuordnung stimmt nicht: ${record.id}.`);
        for (const file of inventory.values()) if (file.kind === 'media' && !references.has(file.path)) fail(report, `Originalmedium ohne Zuordnung: ${file.path}.`);
        for (const key of Object.keys(counts)) if (counts[key] !== header.counts[key] || counts[key] !== complete.counts?.[key]) fail(report, `Anzahl ${key} stimmt nicht.`);
        report.manifests++; report.integrity = 'Vollständigkeit, Dateiverweise, ZIP-Prüfsummen und SHA-256 aller aufgeführten Dateien.';
    } finally { await reader.close(); }
}

export async function checkBackup(source) {
    const filename = path.resolve(source), report = emptyReport(filename);
    try {
        if (fs.statSync(filename).isDirectory()) await checkDirectory(filename, report);
        else if (/\.zip$/i.test(filename)) await checkZip(filename, report);
        else throw new Error('Bitte eine ZIP-Datei oder den Ordner eines entpackten Komplett-ZIP angeben. Teilsicherungen werden in der App geprüft.');
    } catch (error) { fail(report, error.message); }
    return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    if (!process.argv[2]) { console.error('Aufruf: npm run check:backup -- "Pfad zum ZIP oder entpackten Ordner"'); process.exitCode = 1; }
    else { const report = await checkBackup(process.argv[2]); console.log(JSON.stringify(report, null, 2)); process.exitCode = report.valid ? 0 : 2; }
}
