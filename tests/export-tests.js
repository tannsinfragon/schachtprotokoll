import { completeZipBlob, separatePdfZipBlob, writeCompleteZip, xlsxBlob } from '../src/lib/export.js';
import { newProject, newRecord } from '../src/lib/model.js';
import { buildDocumentExport, exportRecords } from '../src/lib/app/transfer.js';
import { currentLock } from '../src/lib/backup/lock.js';
import { BlobReader, BlobWriter, ZipReader, ZipWriter } from '../src/lib/backup/generated/vendor.js';
import { blobDigest, importBackup } from '../src/lib/backup/reader.js';
import { moveProjectToTrash, moveRecordsToProject, projectGet, projectPut, purgeTrashProject, recordGet, recordPut } from '../src/lib/db.js';
import { state } from '../src/lib/app/state.js';
import { finish, test } from './harness.js';

async function zipEntries(blob) {
    const reader = new ZipReader(new BlobReader(blob), { checkCrc32: true, useWebWorkers: false });
    try {
        const entries = new Map();
        for (const entry of await reader.getEntries()) {
            if (entries.has(entry.filename)) throw new Error("Doppelter ZIP-Pfad: " + entry.filename);
            const bytes = entry.directory ? new Uint8Array() : new Uint8Array(await (await entry.getData(new BlobWriter())).arrayBuffer());
            entries.set(entry.filename, bytes);
        }
        return entries;
    } finally { await reader.close(); }
}

async function imageBlob(color, type = 'image/png') {
    const canvas = document.createElement('canvas');
    canvas.width = 4;
    canvas.height = 4;
    const context = canvas.getContext('2d');
    context.fillStyle = color;
    context.fillRect(0, 0, 4, 4);
    return new Promise(resolve => canvas.toBlob(resolve, type));
}

const sameBytes = async (blob, bytes) => {
    const actual = new Uint8Array(await blob.arrayBuffer());
    return actual.length === bytes.length && actual.every((byte, index) => byte === bytes[index]);
};

await test('Komplett-ZIP enthält Projektordner, eindeutige Schachtordner und importierbare Medien', async () => {
    const project = newProject({ nummer: 'P-7', name: 'Testprojekt', auftraggeber: 'Gemeinde Bern', gemeinde: 'Bern', beschreibung: 'Projektbeschreibung', startdatum: '2026-01-01', enddatum: '2026-12-31' });
    const records = ['A/1', 'A_1', '', ''].map(nummer => newRecord({ projectId: project.id, nummer }));
    const photo = await imageBlob('#ff0000');
    // Überschreitet sowohl einen Base64-Block als auch den Ausgabepuffer der ZIP-Datei.
    const padding = Uint8Array.from({ length: 2 * 1024 * 1024 + 1 }, (_, i) => i % 251);
    const secondPhoto = new Blob([await imageBlob('#00ff00', 'image/jpeg'), padding], { type: 'image/jpeg' });
    const sketch = await imageBlob('#0000ff');
    Object.assign(records[0].allgemein, { gemeinde: 'Bern', strasse: 'Hauptweg', parzelle: '0012', aufnahmedatum: '2026-10-15', visum: 'AB', notiz: 'Allgemeine Bemerkung' });
    Object.assign(records[0].deckel, { form: 'Rund', durchmesser: '600', material: 'Guss', verschluss: 'Verschraubt', oberflaechenzulauf: 'Ja', zugaenglichkeit: 'Zugänglich', baujahr: '1985' });
    Object.assign(records[0].schacht, { typ: 'Kontrollschacht', medium: 'SW', material: 'Beton', dimension: '800', sohle: '120', einstieg: 'Leiter', einstieghilfe: 'Vorhanden', eigentuemer: 'Gemeinde', baujahr: '1980', zustand: 'Leichte Mängel' });
    records[0].enabledSections.deckel = false;
    records[0].zustandspruefung = { gruppen: { schacht: ['uberdeckt'], schachtdeckel: ['verschraubt', 'defekt'] }, schadenstufe: '4' };
    records[0].leitungen = [{ id: 'leitung-1', nr: 'E1', richtung: 'Einlauf', tiefe: '1,25', profil: 'Kreis', material: 'PVC', nennweite: '200', funktion: 'Hauptleitung', art: 'Freispiegel', betrieb: 'In Betrieb', hydraulik: 'Teilgefüllt', notiz: '=SUM(1,1)' }];
    records[0].fotos = [
        { id: 'foto-1', name: 'original.png', type: 'image/png', order: 0, blob: photo },
        { id: 'foto-2', name: 'zweites.jpg', type: 'image/jpeg', order: 1, blob: secondPhoto }
    ];
    Object.assign(records[0].skizze, { image: sketch, grid: false, description: 'Skizzenbeschreibung', strokes: [
        { tool: 'pen', color: '#000000', width: 4, points: [{ x: 0, y: 1.25 }, { x: 20, y: 30 }] },
        { tool: 'eraser', color: '#ffffff', width: 32, points: [{ x: 2, y: 3 }] }
    ] });
    records[0].zusatzwert = { text: 'Zusätzliche Altdaten' };
    const archive = new File([await completeZipBlob(project, records)], 'uebergabe.zip');
    const entries = await zipEntries(archive);
    const root = 'Projekt_P-7_Testprojekt';
    const folders = ['Schacht_A_1', 'Schacht_A_1_2', 'Schacht_ohne_Nummer', 'Schacht_ohne_Nummer_2'];
    const required = [`${root}/manifest.json`, `${root}/uebersicht.xlsx`];
    for (const folder of folders) required.push(`${root}/${folder}/schacht.json`, `${root}/${folder}/${folder}.pdf`, `${root}/${folder}/Bilder_Skizze/`);
    required.push(`${root}/${folders[0]}/Bilder_Skizze/foto_01.png`, `${root}/${folders[0]}/Bilder_Skizze/foto_02.jpg`, `${root}/${folders[0]}/Bilder_Skizze/skizze.png`);
    for (const name of required) if (!entries.has(name)) throw new Error(`Datei oder Ordner fehlt: ${name}`);
    if (entries.size !== required.length) throw new Error(`Unerwartete ZIP-Einträge: ${[...entries.keys()].filter(name => !required.includes(name)).join(', ')}`);

    const decoder = new TextDecoder();
    const manifest = JSON.parse(decoder.decode(entries.get(`${root}/manifest.json`)));
    const filePaths = required.filter(name => !name.endsWith('/') && !name.endsWith('/manifest.json'));
    if (manifest.records.length !== records.length || manifest.files.length !== filePaths.length || filePaths.some(path => !manifest.files.some(file => file.path === path))) throw new Error('Manifest stimmt nicht mit dem Archiv überein');
    const workbook = window.XLSX.read(entries.get(`${root}/uebersicht.xlsx`), { type: 'array' });
    const names = ['Schächte', 'Leitungen', 'Zustand', 'Fotos'];
    if (JSON.stringify(workbook.SheetNames) !== JSON.stringify(names)) throw new Error(`Excel-Tabellenblätter fehlen: ${workbook.SheetNames.join(', ')}`);
    const sheetRows = name => window.XLSX.utils.sheet_to_json(workbook.Sheets[name], { defval: '' });
    const shafts = sheetRows('Schächte');
    if (shafts.length !== records.length) throw new Error('Excel-Übersicht enthält nicht alle Schächte');
    const shaft = shafts.find(item => item['Schacht-ID'] === records[0].id);
    const expected = {
        RecordID: 'P-7_A/1', 'RecordID-Hinweis': '', Projekt: 'Testprojekt', Projektnummer: 'P-7', Auftraggeber: 'Gemeinde Bern', Gemeinde: 'Bern', Strasse: 'Hauptweg', 'Schacht-Nummer': 'A/1', Parzelle: '0012', Aufnahmedatum: '2026-10-15', Visum: 'AB', Bemerkungen: 'Allgemeine Bemerkung',
        'Deckel Form': 'Rund', 'Deckel Durchmesser (mm)': '600', 'Deckel Material': 'Guss', 'Deckel Verschluss': 'Verschraubt', 'Deckel Oberflächenzulauf': 'Ja', 'Deckel Zugänglichkeit': 'Zugänglich', 'Deckel Baujahr': '1985',
        'Schacht Typ': 'Kontrollschacht', 'Schacht Medium': 'SW', 'Schacht Material': 'Beton', 'Schacht Dimension': '800', 'Schacht Sohle D- (cm)': 120, 'Schacht Einstieg': 'Leiter', 'Schacht Einstieghilfe': 'Vorhanden', 'Schacht Eigentümer': 'Gemeinde', 'Schacht Baujahr': '1980', Zustand: 'Leichte Mängel',
        Schadenstufe: '4', 'Prüfung Schacht': 'überdeckt', 'Prüfung Schachtdeckel': 'verschraubt, defekt'
    };
    for (const [key, expectedValue] of Object.entries(expected)) if (shaft?.[key] !== expectedValue) throw new Error(`Excel-Feld ${key}: ${shaft?.[key]} statt ${expectedValue}`);
    // Bereichsschalter und Skizzenangaben sind in der festgelegten Excel-Struktur bewusst ausgeschlossen.
    const excludedColumns = [
        ...['Deckel', 'Schacht', 'Leitungen', 'Zustand', 'Skizze', 'Fotos'].map(label => `Bereich ${label} aktiv`),
        'Skizze Beschreibung', 'Skizze Raster', 'Skizze Striche', 'Skizze Bild vorhanden', 'Skizze Pfad im Komplett-ZIP'
    ];
    for (const key of excludedColumns) if (Object.hasOwn(shaft, key)) throw new Error(`Bewusst ausgeschlossenes Excel-Feld vorhanden: ${key}`);
    const lineRows = sheetRows('Leitungen');
    const line = lineRows[0];
    const expectedLine = { RecordID: 'P-7_A/1', 'Schacht-ID': records[0].id, 'Leitung-ID': 'leitung-1', Leitungsnummer: 'E1', Richtung: 'Einlauf', 'D- Tiefe (cm)': 1.25, Profil: 'Kreis', Material: 'PVC', 'Nennweite (mm)': 200, Funktion: 'Hauptleitung', Art: 'Freispiegel', Betrieb: 'In Betrieb', Hydraulik: 'Teilgefüllt', Notiz: '=SUM(1,1)' };
    for (const [key, expectedValue] of Object.entries(expectedLine)) if (line?.[key] !== expectedValue) throw new Error(`Leitung ${key} fehlt in Excel`);
    if (lineRows.length !== 1 || sheetRows('Zustand').length !== 3 || sheetRows('Fotos').length !== 2) throw new Error('Mehrfachdaten fehlen in Excel');
    for (const name of ['Zustand', 'Fotos']) if (sheetRows(name).some(item => item.RecordID !== 'P-7_A/1')) throw new Error(`RecordID fehlt im Blatt ${name}`);
    const fotoRows = sheetRows('Fotos');
    if (fotoRows[0].Originalname !== 'original.png' || fotoRows[1]['Pfad im Komplett-ZIP'] !== `${folders[0]}/Bilder_Skizze/foto_02.jpg`) throw new Error('Fotodaten oder Dateipfad fehlen in Excel');
    const lineSheet = workbook.Sheets.Leitungen;
    const noteColumn = window.XLSX.utils.decode_range(lineSheet['!ref']).e.c;
    const noteCell = lineSheet[window.XLSX.utils.encode_cell({ r: 1, c: noteColumn })];
    if (noteCell.t !== 's' || noteCell.f) throw new Error('Notiz wird als Formel statt als Text exportiert');
    for (const [index, folder] of folders.entries()) {
        if (!decoder.decode(entries.get(`${root}/${folder}/${folder}.pdf`).slice(0, 5)).startsWith('%PDF-')) throw new Error(`PDF fehlt oder ist ungültig: ${folder}`);
        const record = JSON.parse(decoder.decode(entries.get(`${root}/${folder}/schacht.json`))).records[0];
        if (record.id !== records[index].id) throw new Error(`Falscher Schacht im Ordner ${folder}`);
    }

    const payload = JSON.parse(decoder.decode(entries.get(`${root}/${folders[0]}/schacht.json`)));
    if (payload.projects[0].id !== project.id || payload.records[0].id !== records[0].id) throw new Error('Projekt- oder Schachtzuordnung fehlt in JSON');
    // Die in Excel ausgelassenen Angaben müssen im Backup vollständig erhalten bleiben.
    const saved = payload.records[0];
    if (JSON.stringify(saved.enabledSections) !== JSON.stringify(records[0].enabledSections)) throw new Error('Bereichsschalter fehlen im JSON-Backup');
    if (saved.skizze.description !== records[0].skizze.description || saved.skizze.grid !== records[0].skizze.grid || JSON.stringify(saved.skizze.strokes) !== JSON.stringify(records[0].skizze.strokes)) throw new Error('Bearbeitbare Skizzenangaben fehlen im JSON-Backup');
    if (payload.formatVersion !== 2 || payload.media.length !== 3 || saved.fotos.some(photo => Object.hasOwn(photo, 'data')) ||
        saved.skizze.image !== null) throw new Error('Schacht-JSON enthält keine eindeutigen Medienverweise.');
    await importBackup([archive]);
    const restored = await recordGet(saved.id);
    if (restored.fotos.length !== 2 || await blobDigest(restored.fotos[0].blob) !== await blobDigest(photo) ||
        await blobDigest(restored.fotos[1].blob) !== await blobDigest(secondPhoto)) throw new Error('Fotos wurden falsch zugeordnet.');
    if (!restored.skizze.image || await blobDigest(restored.skizze.image) !== await blobDigest(sketch)) throw new Error('Skizze wurde falsch zugeordnet.');
    if (!await sameBytes(photo, entries.get(`${root}/${folders[0]}/Bilder_Skizze/foto_01.png`))) throw new Error('Exportiertes Foto weicht vom Original ab');
    if (!await sameBytes(secondPhoto, entries.get(`${root}/${folders[0]}/Bilder_Skizze/foto_02.jpg`))) throw new Error('Zweites Foto weicht vom Original ab');
    if (!await sameBytes(sketch, entries.get(`${root}/${folders[0]}/Bilder_Skizze/skizze.png`))) throw new Error('Exportierte Skizze weicht vom Original ab');
});

await test('RecordID kombiniert Projektnummer und Schachtnummer und kennzeichnet fehlende oder doppelte Werte', async () => {
    const project = newProject({ name: 'Kennungen', nummer: '001' });
    const records = ['0007', '0007', 'A-B', ''].map(nummer => newRecord({ projectId: project.id, nummer }));
    const readShafts = async currentProject => {
        const book = window.XLSX.read(await (await xlsxBlob(currentProject, records)).arrayBuffer(), { type: 'array' });
        return window.XLSX.utils.sheet_to_json(book.Sheets['Schächte'], { defval: '' });
    };
    let rows = await readShafts(project);
    if (rows[0].RecordID !== '001_0007' || rows[1].RecordID !== '001_0007' || rows[0]['RecordID-Hinweis'] !== 'Im Export mehrfach vorhanden' || rows[1]['RecordID-Hinweis'] !== 'Im Export mehrfach vorhanden') throw new Error('Doppelte RecordID nicht korrekt gekennzeichnet');
    if (rows[2].RecordID !== '001_A-B' || rows[2]['RecordID-Hinweis'] !== '') throw new Error('RecordID für nummerierten Schacht falsch');
    if (rows[3].RecordID !== '' || rows[3]['RecordID-Hinweis'] !== 'Schachtnummer fehlt') throw new Error('Fehlende Schachtnummer nicht gekennzeichnet');
    if (new Set(rows.map(row => row['Schacht-ID'])).size !== records.length) throw new Error('Interne Schacht-IDs sind nicht eindeutig');
    const originalId = records[0].id;
    project.nummer = '002';
    records[0].allgemein.nummer = '0008';
    rows = await readShafts(project);
    if (rows[0].RecordID !== '002_0008' || rows[0]['Schacht-ID'] !== originalId) throw new Error('Kennung oder interne Identität nach Nummernänderung falsch');
    project.nummer = '';
    rows = await readShafts(project);
    if (rows[0].RecordID !== '' || rows[0]['RecordID-Hinweis'] !== 'Projektnummer fehlt' || rows[3]['RecordID-Hinweis'] !== 'Projektnummer und Schachtnummer fehlen') throw new Error('Fehlende Projektnummer nicht gekennzeichnet');
});

await test('Excel begrenzt Langtexte und erhält führende Nullen als Text', async () => {
    const project = newProject({ name: 'Langtext' });
    const record = newRecord({ projectId: project.id, nummer: '0012' });
    record.allgemein.notiz = 'x'.repeat(33000) + '😀 Ende';
    const bytes = await (await xlsxBlob(project, [record])).arrayBuffer();
    const workbook = window.XLSX.read(bytes, { type: 'array' });
    const shaftSheet = workbook.Sheets['Schächte'];
    const rows = window.XLSX.utils.sheet_to_json(shaftSheet, { defval: '' });
    if (rows[0]['Schacht-Nummer'] !== '0012' || !rows[0].Bemerkungen.includes('[wegen Excel-Zellgrenze gekürzt]') || rows[0].Bemerkungen.length > 32767) throw new Error('Excel-Zellgrenze oder Schachtnummer falsch behandelt');
});

await test('Excel liest schachtweise und trennt numerische Messwerte von Kennungen und Mischwerten', async () => {
    const project = newProject({ name: 'Feldtypen', nummer: '0007' });
    const record = newRecord({ projectId: project.id, nummer: '0007' });
    record.schacht.sohle = '1,25';
    record.leitungen = [{ tiefe: '1,25', nennweite: '200' }, { tiefe: '', nennweite: '200/300' }];
    async function* records() { yield record; }
    const workbook = window.XLSX.read(await (await xlsxBlob(project, records())).arrayBuffer(), { type: 'array' });
    const sheet = name => window.XLSX.utils.sheet_to_json(workbook.Sheets[name], { defval: '' });
    const [shaft] = sheet('Schächte');
    const [first, second] = sheet('Leitungen');
    if (shaft.Projektnummer !== '0007' || shaft['Schacht-Nummer'] !== '0007' || shaft['Schacht Sohle D- (cm)'] !== 1.25 ||
        first['D- Tiefe (cm)'] !== 1.25 || first['Nennweite (mm)'] !== 200 ||
        second['D- Tiefe (cm)'] !== '' || second['Nennweite (mm)'] !== '200/300') throw new Error('Excel-Zelltypen stimmen nicht.');
});

await test('Ein Schacht mit 40 Fotos erhält alle Originalbytes und die Fotoreihenfolge', async () => {
    const project = newProject({ name: 'Fotoreihe' });
    const record = newRecord({ projectId: project.id, nummer: '40' });
    const jpeg = await imageBlob('#2277bb', 'image/jpeg');
    record.fotos = Array.from({ length: 40 }, (_, order) => ({
        id: 'bild-' + order, order, name: 'Bild ' + order + '.jpg', type: jpeg.type,
        blob: new Blob([jpeg, Uint8Array.of(order)], { type: jpeg.type })
    }));
    const entries = await zipEntries(await completeZipBlob(project, [record]));
    const root = 'Projekt_Fotoreihe/Schacht_40/';
    const json = JSON.parse(new TextDecoder().decode(entries.get(root + 'schacht.json')));
    const photos = json.records[0].fotos;
    if (photos.length !== 40) throw new Error('Fotoreihe unvollständig.');
    for (const [index, expected] of record.fotos.entries()) {
        const path = root + 'Bilder_Skizze/foto_' + String(index + 1).padStart(2, '0') + '.jpg';
        const bytes = entries.get(path);
        if (!bytes || photos[index].id !== expected.id || !await sameBytes(expected.blob, bytes)) throw new Error('Originalfoto verändert.');
        if (root + json.media[index].path !== path || Object.hasOwn(photos[index], 'data')) throw new Error('Foto fehlt als relativer Verweis.');
    }
});

await test('Einzel-ZIP ist vollständig und weist fehlende oder fremde Medien ab', async () => {
    const project = newProject({ name: 'Einzelschacht' });
    const record = newRecord({ projectId: project.id, nummer: 'K1' });
    const photo = await imageBlob('#7788aa');
    record.fotos = [{ id: 'bild', name: 'Bild.png', type: photo.type, order: 0, blob: photo }];
    const archive = new File([await completeZipBlob(project, [record], { single: true })], 'einzelschacht.zip');
    const entries = await zipEntries(archive);
    const manifestPath = [...entries.keys()].find(path => path.endsWith('/manifest.json'));
    const recordPath = [...entries.keys()].find(path => path.endsWith('/schacht.json'));
    const mediaPath = [...entries.keys()].find(path => path.endsWith('.png'));
    if (!manifestPath || !recordPath || !mediaPath || [...entries.keys()].some(path => /\.(pdf|xlsx)$/.test(path))) throw new Error('Falscher Umfang des Einzel-ZIPs.');
    await importBackup([archive]);
    if (await blobDigest((await recordGet(record.id)).fotos[0].blob) !== await blobDigest(photo)) throw new Error('Original im Einzel-ZIP wurde verändert.');
    async function badZip(edit) {
        const output = new BlobWriter();
        const zip = new ZipWriter(output, { level: 0, useWebWorkers: false });
        for (const [path, bytes] of entries) {
            if (path.endsWith('/')) continue;
            const value = edit(path, bytes);
            if (value) await zip.add(path, new BlobReader(new Blob([value])));
        }
        return new File([await zip.close()], 'fehler.zip');
    }
    const missing = await badZip((path, bytes) => path === mediaPath ? null : bytes);
    const wrong = await badZip((path, bytes) => {
        if (path !== manifestPath) return bytes;
        const index = JSON.parse(new TextDecoder().decode(bytes));
        index.files.find(file => file.path === mediaPath).recordId = 'anderer-schacht';
        return JSON.stringify(index);
    });
    const detached = new File([entries.get(recordPath)], 'schacht.json');
    for (const file of [missing, wrong, detached]) {
        const error = await importBackup([file], { verifyOnly: true }).catch(error => error);
        if (!/fehlt|falsch zugeordnet|vollständige Archiv/.test(error?.message)) throw new Error('Fehlerhafte Übergabedatei wurde akzeptiert.');
    }
});

await test('Einzel-PDF-ZIP erhält beide Schächte bei gleichem bereinigtem Dateinamen', async () => {
    const project = newProject({ name: 'Einzeldateien' });
    async function* records() {
        for (const nummer of ['A/1', 'A_1']) yield newRecord({ projectId: project.id, nummer });
    }
    const entries = await zipEntries(await separatePdfZipBlob(project, records()));
    const [first, second] = [...entries.keys()];
    if (entries.size !== 2 || second !== first.replace(/\.pdf$/, '_2.pdf')) throw new Error('Kollidierende PDF-Pfade.');
    for (const bytes of entries.values()) if (new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') throw new Error('Ungültige PDF-Datei.');
});

await test('Auswahl und ganzes Projekt ergeben je ein wiederherstellbares ZIP', async () => {
    const project = newProject({ name: 'Auswahltest' });
    const records = Array.from({ length: 10 }, (_, index) => newRecord({ projectId: project.id, nummer: String(index) }));
    state.currentProject = project;
    state.records = [...records, newRecord({ projectId: 'fremd' })];
    try {
        for (const expected of [records.slice(2, 5), records]) {
            state.selected = expected === records ? new Set() : new Set(expected.map(record => record.id));
            const zip = new File([await completeZipBlob(project, exportRecords('zip'))], 'Projekt.zip');
            const entries = await zipEntries(zip);
            const index = JSON.parse(new TextDecoder().decode(entries.get('Projekt_Auswahltest/manifest.json')));
            if (index.records.join() !== expected.map(record => record.id).join()) throw new Error('Manifest enthält die falsche Auswahl');
            const result = await importBackup([zip]);
            if (result.records !== expected.length) throw new Error('Unvollständige Wiederherstellung');
            for (const record of expected) if ((await recordGet(record.id))?.projectId !== project.id) throw new Error('Schacht fehlt');
        }
    } finally {
        if (await projectGet(project.id)) {
            await moveProjectToTrash(project.id);
            await purgeTrashProject(project.id);
        }
    }
});

await test('Dokumentexport prüft verschobene Schächte und liest den aktuellen Projektstand', async () => {
    const source = newProject({ name: 'Export A' });
    const target = newProject({ name: 'Export B' });
    const moved = newRecord({ projectId: source.id, nummer: 'K12' });
    const remaining = newRecord({ projectId: source.id, nummer: 'K13' });
    await projectPut(source);
    await projectPut(target);
    try {
        await recordPut(moved);
        const selection = [moved.id];
        await moveRecordsToProject(selection, target.id);
        await recordPut(remaining);
        await projectPut({ ...await projectGet(source.id), name: 'Projekt neu' }, { requireCurrent: true });
        for (const mode of ['json', 'xlsx', 'pdf-combined', 'pdf-separate', 'pdf-preview', 'current-pdf-preview']) {
            const error = await buildDocumentExport(mode, source.id, selection).catch(error => error);
            if (!/verschoben oder entfernt/.test(error?.message)) throw new Error(`${mode} mit veralteter Auswahl: ${error?.message || 'kein Fehler'}`);
            if (await currentLock()) throw new Error(`${mode} hält nach dem Fehler die Sperre.`);
        }
        const { blob, filename, count } = await buildDocumentExport('json', source.id);
        const data = JSON.parse(await blob.text());
        if (count !== 1 || data.projects[0].name !== 'Projekt neu' || !filename.includes('Projekt_neu') ||
            data.records.length !== 1 || data.records[0].id !== remaining.id || data.records[0].projectId !== source.id) {
            throw new Error('Projektkopf, Dateiname oder Schachtumfang veraltet.');
        }
        if (await currentLock()) throw new Error('Sperre nach dem Download nicht freigegeben.');
        const checked = await importBackup([new File([blob], filename)], { verifyOnly: true });
        if (!checked.verified || checked.records !== 1) throw new Error('Exportiertes Projekt-JSON ist ungültig.');
    } finally {
        for (const project of [source, target]) {
            await moveProjectToTrash(project.id);
            await purgeTrashProject(project.id);
        }
    }
});

await test('Dokumentexport blockiert das Verschieben bis zum letzten gelesenen Schacht', async () => {
    const source = newProject({ name: 'Sperre Quelle' });
    const target = newProject({ name: 'Sperre Ziel' });
    const record = newRecord({ projectId: source.id });
    await projectPut(source);
    await projectPut(target);
    await recordPut(record);
    const get = IDBObjectStore.prototype.get;
    let attempt;
    try {
        IDBObjectStore.prototype.get = function (id) {
            if (!attempt && this.name === 'records' && id === record.id) {
                attempt = moveRecordsToProject([id], target.id).catch(error => error);
            }
            return get.call(this, id);
        };
        await buildDocumentExport('xlsx', source.id);
        const result = await attempt;
        if (!/anderen Fenster/.test(result?.message) || (await recordGet(record.id)).projectId !== source.id) {
            throw new Error('Konkurrierendes Verschieben wurde nicht blockiert.');
        }
        await moveRecordsToProject([record.id], target.id);
    } finally {
        IDBObjectStore.prototype.get = get;
        for (const project of [source, target]) {
            await moveProjectToTrash(project.id);
            await purgeTrashProject(project.id);
        }
    }
});

await test('Abbruch beim zweiten Schacht lässt vorhandenes Dateiziel unverändert', async () => {
    const directory = await navigator.storage.getDirectory();
    const name = 'exporttest-' + crypto.randomUUID() + '.zip';
    const handle = await directory.getFileHandle(name, { create: true });
    const before = await handle.createWritable();
    await before.write('vorhanden');
    await before.close();
    const writable = await handle.createWritable();
    const controller = new AbortController();
    const project = newProject({ name: 'Abbruch' });
    async function* records() {
        yield newRecord({ projectId: project.id });
        controller.abort();
        yield newRecord({ projectId: project.id });
    }
    try {
        await writeCompleteZip(project, records(), writable, { signal: controller.signal });
        throw new Error('Abbruch ignoriert');
    } catch (error) {
        if (error.name !== 'AbortError') throw error;
    } finally { await writable.abort(); }
    if (await (await handle.getFile()).text() !== 'vorhanden') throw new Error('Zieldatei wurde ersetzt.');
    await directory.removeEntry(name);
});

finish();
