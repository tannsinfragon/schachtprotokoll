import { completeZipBlob, xlsxBlob } from '../src/lib/export.js';
import { newProject, newRecord } from '../src/lib/model.js';
import { importNextRecord } from '../src/lib/app/transfer.js';
import { finish, test } from './harness.js';

// Der lokale ZIP-Writer speichert Einträge unkomprimiert. Für den Test werden die
// tatsächlichen Einträge und Bytes gelesen, statt nur die Erzeugerfunktionen zu prüfen.
async function zipEntries(blob) {
    const buffer = await blob.arrayBuffer();
    const view = new DataView(buffer);
    const decoder = new TextDecoder();
    const entries = new Map();
    let offset = 0;
    while (offset + 30 <= buffer.byteLength && view.getUint32(offset, true) === 0x04034b50) {
        const method = view.getUint16(offset + 8, true);
        const size = view.getUint32(offset + 18, true);
        const nameLength = view.getUint16(offset + 26, true);
        const extraLength = view.getUint16(offset + 28, true);
        const name = decoder.decode(new Uint8Array(buffer, offset + 30, nameLength));
        const start = offset + 30 + nameLength + extraLength;
        if (method !== 0 || start + size > buffer.byteLength) throw new Error(`Ungültiger ZIP-Eintrag: ${name}`);
        if (entries.has(name)) throw new Error(`Doppelter ZIP-Pfad: ${name}`);
        entries.set(name, new Uint8Array(buffer.slice(start, start + size)));
        offset = start + size;
    }
    if (!entries.size || offset + 46 > buffer.byteLength || view.getUint32(offset, true) !== 0x02014b50) throw new Error('ZIP-Verzeichnis fehlt');
    const centralNames = new Set();
    while (offset + 46 <= buffer.byteLength && view.getUint32(offset, true) === 0x02014b50) {
        const nameLength = view.getUint16(offset + 28, true);
        const extraLength = view.getUint16(offset + 30, true);
        const commentLength = view.getUint16(offset + 32, true);
        const name = decoder.decode(new Uint8Array(buffer, offset + 46, nameLength));
        if (!entries.has(name) || centralNames.has(name)) throw new Error(`Ungültiger Verzeichniseintrag: ${name}`);
        if (name.endsWith('/') && !(view.getUint32(offset + 38, true) & 0x10)) throw new Error(`Ordnerkennzeichnung fehlt: ${name}`);
        centralNames.add(name);
        offset += 46 + nameLength + extraLength + commentLength;
    }
    if (centralNames.size !== entries.size || offset + 22 > buffer.byteLength || view.getUint32(offset, true) !== 0x06054b50) throw new Error('ZIP-Verzeichnis ist unvollständig');
    return entries;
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
    const secondPhoto = await imageBlob('#00ff00', 'image/jpeg');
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
    const entries = await zipEntries(await completeZipBlob(project, records));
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
        'Schacht Typ': 'Kontrollschacht', 'Schacht Medium': 'SW', 'Schacht Material': 'Beton', 'Schacht Dimension': '800', 'Schacht Sohle D- (cm)': '120', 'Schacht Einstieg': 'Leiter', 'Schacht Einstieghilfe': 'Vorhanden', 'Schacht Eigentümer': 'Gemeinde', 'Schacht Baujahr': '1980', Zustand: 'Leichte Mängel',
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
    const expectedLine = { RecordID: 'P-7_A/1', 'Schacht-ID': records[0].id, 'Leitung-ID': 'leitung-1', Leitungsnummer: 'E1', Richtung: 'Einlauf', 'D- Tiefe (cm)': '1,25', Profil: 'Kreis', Material: 'PVC', 'Nennweite (mm)': '200', Funktion: 'Hauptleitung', Art: 'Freispiegel', Betrieb: 'In Betrieb', Hydraulik: 'Teilgefüllt', Notiz: '=SUM(1,1)' };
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
    const restored = await importNextRecord(payload.records[0], { preserveId: true });
    if (restored.fotos.length !== 2 || !await sameBytes(restored.fotos[0].blob, new Uint8Array(await photo.arrayBuffer())) || !await sameBytes(restored.fotos[1].blob, new Uint8Array(await secondPhoto.arrayBuffer()))) throw new Error('Fotos können aus Schacht-JSON nicht wiederhergestellt werden');
    if (!restored.skizze.image || !await sameBytes(restored.skizze.image, new Uint8Array(await sketch.arrayBuffer()))) throw new Error('Skizze kann aus Schacht-JSON nicht wiederhergestellt werden');
    if (!await sameBytes(photo, entries.get(`${root}/${folders[0]}/Bilder_Skizze/foto_01.png`))) throw new Error('Exportiertes Foto weicht vom Original ab');
    if (!await sameBytes(secondPhoto, entries.get(`${root}/${folders[0]}/Bilder_Skizze/foto_02.jpg`))) throw new Error('Zweites Foto weicht vom Original ab');
    if (!await sameBytes(sketch, entries.get(`${root}/${folders[0]}/Bilder_Skizze/skizze.png`))) throw new Error('Exportierte Skizze weicht vom Original ab');
});

await test('RecordID kombiniert Projektnummer und Schachtnummer und kennzeichnet fehlende oder doppelte Werte', async () => {
    const project = newProject({ name: 'Kennungen', nummer: '001' });
    const records = ['0007', '0007', 'A-B', ''].map(nummer => newRecord({ projectId: project.id, nummer }));
    const readShafts = async currentProject => {
        const book = window.XLSX.read(await xlsxBlob(currentProject, records).arrayBuffer(), { type: 'array' });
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
    const bytes = await xlsxBlob(project, [record]).arrayBuffer();
    const workbook = window.XLSX.read(bytes, { type: 'array' });
    const shaftSheet = workbook.Sheets['Schächte'];
    const rows = window.XLSX.utils.sheet_to_json(shaftSheet, { defval: '' });
    if (rows[0]['Schacht-Nummer'] !== '0012' || !rows[0].Bemerkungen.includes('[wegen Excel-Zellgrenze gekürzt]') || rows[0].Bemerkungen.length > 32767) throw new Error('Excel-Zellgrenze oder Schachtnummer falsch behandelt');
});

finish();
