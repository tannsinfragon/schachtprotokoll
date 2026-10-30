import { APP_VERSION, SCHEMA_VERSION, STATUS_LABELS, ZUSTAND_GRUPPEN, OPTION_LABELS } from './config.js';

export function safeFilename(value) {
    return String(value || '')
        .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'ohne_angabe';
}

export function recordFilename(record, extension = 'pdf', project = null) {
    const data = record.allgemein || {};
    return [project?.nummer, project?.name, data.gemeinde, data.strasse, data.nummer, data.aufnahmedatum]
        .map(safeFilename).filter(Boolean).join('_') + `.${extension}`;
}

export function projectFilename(project, suffix, extension) {
    const prefix = [project?.nummer, project?.name].filter(Boolean).map(safeFilename).join('_') || 'Projekt';
    return `${prefix}_${safeFilename(suffix)}.${extension}`;
}

export function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function blobToDataUrl(blob) {
    if (!blob) return Promise.resolve(null);
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}

async function serialisableRecord(record, includeMedia = true) {
    const copy = structuredClone(record);
    delete copy.deletedAt;
    if (copy.skizze) copy.skizze.image = includeMedia ? await blobToDataUrl(record.skizze?.image) : null;
    copy.fotos = includeMedia ? await Promise.all((record.fotos || []).map(async photo => ({
        id: photo.id, name: photo.name, type: photo.type || photo.blob?.type, order: photo.order,
        data: await blobToDataUrl(photo.blob)
    }))) : (record.fotos || []).map(photo => ({ id: photo.id, name: photo.name, type: photo.type || photo.blob?.type, order: photo.order }));
    return copy;
}

export async function jsonBlob(project, records, includeMedia = true) {
    const payload = {
        app: 'schachtprotokoll-next', app_version: APP_VERSION, schema_version: SCHEMA_VERSION,
        exported_at: new Date().toISOString(), projects: project ? [structuredClone(project)] : [],
        records: await Promise.all(records.map(record => serialisableRecord(record, includeMedia)))
    };
    return new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
}

export function dateDisplay(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value.split('-').reverse().join('.') : value || '';
}

function value(value) { return String(value ?? '').trim(); }

// PDF nach dem BKW-Engineering-Beispiel (docs/design/Beispiel_Corporate_Design.pdf): Logo BKW Engineering links,
// INFRAGON rechts, Titel in Favorit Extended mit oranger Linie, Felder ohne Rahmen als graues Label in Versalien
// über dem Wert, Fotos zweispaltig, Fusszeile mit Firma und Seitenzahl. Masse in mm auf A4.
const PDF_COLORS = Object.freeze({
    text: [9, 8, 8],            // neutral-1000
    label: [116, 115, 115],     // neutral-600
    line: [219, 218, 218],      // neutral-200
    surface: [249, 248, 248],   // neutral-25
    accent: [255, 65, 0]        // Electric Orange
});
const PAGE = Object.freeze({ left: 21, right: 189, width: 168, top: 32, bottom: 278 });
const PDF_FONT = 'Favorit';
const PDF_FONT_DISPLAY = 'FavoritExtended';
const PDF_FOOTER = 'Infragon Ingenieure AG · Bernstrasse 14 · 3550 Langnau i.E. · infragon.ch';
const PDF_FONT_FILES = Object.freeze({
    regular: './assets/fonts/BKWFavoritBook-Regular.ttf',
    bold: './assets/fonts/BKWFavoritBook-Bold.ttf',
    display: './assets/fonts/BKWFavoritExtended-Medium.ttf'
});

function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let index = 0; index < bytes.length; index += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
    }
    return btoa(binary);
}

const assetCache = new Map();

function cachedAsset(key, load) {
    if (!assetCache.has(key)) assetCache.set(key, load().catch(error => { assetCache.delete(key); throw error; }));
    return assetCache.get(key);
}

async function loadPdfFonts() {
    const entries = Object.entries(PDF_FONT_FILES);
    const responses = await Promise.all(entries.map(([, url]) => fetch(url)));
    if (responses.some(response => !response.ok)) throw new Error('BKW-Favorit-Schriften konnten nicht geladen werden.');
    const buffers = await Promise.all(responses.map(response => response.arrayBuffer()));
    return Object.fromEntries(entries.map(([key], index) => [key, arrayBufferToBase64(buffers[index])]));
}

async function registerPdfFonts(doc) {
    const fonts = await cachedAsset('pdf-fonts', loadPdfFonts);
    doc.addFileToVFS('Favorit-Regular.ttf', fonts.regular);
    doc.addFileToVFS('Favorit-Bold.ttf', fonts.bold);
    doc.addFileToVFS('FavoritExtended-Medium.ttf', fonts.display);
    doc.addFont('Favorit-Regular.ttf', PDF_FONT, 'normal');
    doc.addFont('Favorit-Bold.ttf', PDF_FONT, 'bold');
    doc.addFont('FavoritExtended-Medium.ttf', PDF_FONT_DISPLAY, 'normal');
}

// Ohne die BKW-Schriften (Datei fehlt) bleibt jsPDF bei Helvetica; Titel dann fett statt Extended.
function setPdfFont(doc, style) {
    if (style === 'display') doc.setFont(doc.__pdfFonts ? PDF_FONT_DISPLAY : 'helvetica', doc.__pdfFonts ? 'normal' : 'bold');
    else doc.setFont(doc.__pdfFonts ? PDF_FONT : 'helvetica', style);
}

// Die Logos bleiben die offiziellen SVGs; jsPDF braucht ein Rasterbild, deshalb einmal als PNG gezeichnet.
async function svgAsPng(url, height = 360) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    const objectUrl = URL.createObjectURL(new Blob([await response.text()], { type: 'image/svg+xml' }));
    try {
        const image = new Image();
        await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = objectUrl; });
        const canvas = document.createElement('canvas');
        canvas.height = height;
        canvas.width = Math.round(height * image.naturalWidth / image.naturalHeight);
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        return { data: canvas.toDataURL('image/png'), ratio: canvas.width / canvas.height };
    } finally { URL.revokeObjectURL(objectUrl); }
}

async function loadPdfLogos() {
    const [engineering, infragon] = await Promise.all([
        svgAsPng('./assets/logo/BEN.svg').catch(() => null),
        svgAsPng('./assets/logo/Infragon_OHNE_BEN.svg').catch(() => null)
    ]);
    return { engineering, infragon };
}

function drawPageChrome(doc, logos) {
    if (logos?.engineering) doc.addImage(logos.engineering.data, 'PNG', PAGE.left, 10, 13 * logos.engineering.ratio, 13);
    if (logos?.infragon) {
        const height = 4.6;
        const width = height * logos.infragon.ratio;
        doc.addImage(logos.infragon.data, 'PNG', PAGE.right - width, 11, width, height);
    }
}

function newPage(doc, logos) {
    doc.addPage();
    drawPageChrome(doc, logos);
    return PAGE.top;
}

function ensureSpace(doc, logos, y, needed) {
    return y + needed <= PAGE.bottom ? y : newPage(doc, logos);
}

function recordRows(project, record) {
    const a = record.allgemein || {};
    return {
        Projekt: project?.name, Projektnummer: project?.nummer, Auftraggeber: project?.auftraggeber,
        Gemeinde: a.gemeinde, Strasse: a.strasse, 'Schacht-Nummer': a.nummer, Parzelle: a.parzelle,
        Aufnahmedatum: dateDisplay(a.aufnahmedatum), Visum: a.visum, Status: STATUS_LABELS[record.status] || record.status
    };
}

function addSectionTitle(doc, logos, title, y) {
    y = ensureSpace(doc, logos, y, 16);
    setPdfFont(doc, 'display');
    doc.setFontSize(10.5);
    doc.setTextColor(...PDF_COLORS.text);
    doc.text(title, PAGE.left, y + 4);
    return y + 9;
}

// Felder wie im Beispiel: Label 6 pt grau in Versalien, darunter der Wert; Zeilen dürfen auf die nächste Seite.
function addFields(doc, logos, rows, y, columns = 3) {
    const items = Object.entries(rows).filter(([, item]) => value(item));
    if (!items.length) return y;
    const gap = 6;
    const columnWidth = (PAGE.width - gap * (columns - 1)) / columns;
    setPdfFont(doc, 'normal');
    doc.setFontSize(8.4);
    const prepared = items.map(([label, item]) => ({ label, lines: doc.splitTextToSize(value(item), columnWidth) }));
    for (let index = 0; index < prepared.length; index += columns) {
        const row = prepared.slice(index, index + columns);
        const height = 3.2 + Math.max(...row.map(item => item.lines.length)) * 3.7 + 2.6;
        y = ensureSpace(doc, logos, y, height);
        row.forEach((item, column) => {
            const x = PAGE.left + column * (columnWidth + gap);
            setPdfFont(doc, 'normal');
            doc.setFontSize(6);
            doc.setTextColor(...PDF_COLORS.label);
            doc.text(item.label.toUpperCase(), x, y + 2.2);
            doc.setFontSize(8.4);
            doc.setTextColor(...PDF_COLORS.text);
            doc.text(item.lines, x, y + 5.8);
        });
        y += height;
    }
    return y + 3;
}

function addSection(doc, logos, title, rows, y, columns = 3) {
    if (!Object.values(rows).some(item => value(item))) return y;
    return addFields(doc, logos, rows, addSectionTitle(doc, logos, title, y), columns);
}

// Ein einzelner Text (Bemerkungen, Skizzenbeschreibung) ohne zusätzliches Label; der Titel sagt schon, was es ist.
function addParagraph(doc, logos, title, text, y) {
    if (!value(text)) return y;
    y = addSectionTitle(doc, logos, title, y);
    setPdfFont(doc, 'normal');
    doc.setFontSize(8.4);
    doc.setTextColor(...PDF_COLORS.text);
    for (const line of doc.splitTextToSize(value(text), PAGE.width)) {
        y = ensureSpace(doc, logos, y, 3.7);
        doc.text(line, PAGE.left, y + 2.6);
        y += 3.7;
    }
    return y + 5;
}

function deckelRows(record) {
    const d = record.deckel || {};
    return { Form: d.form, Durchmesser: d.durchmesser, Material: d.material, Verschluss: d.verschluss, Oberflächenzulauf: d.oberflaechenzulauf, Zugänglichkeit: d.zugaenglichkeit, Baujahr: d.baujahr };
}

function schachtRows(record) {
    const s = record.schacht || {};
    return { Typ: s.typ, Medium: s.medium, Material: s.material, Dimension: s.dimension, 'Sohle D- (cm)': s.sohle, Einstieg: s.einstieg, Einstieghilfe: s.einstieghilfe, Eigentümer: s.eigentuemer, Baujahr: s.baujahr, Zustand: s.zustand };
}

function conditionRows(record) {
    const result = {};
    for (const [key, label] of ZUSTAND_GRUPPEN) {
        const options = record.zustandspruefung?.gruppen?.[key] || [];
        if (options.length) result[label] = options.map(option => OPTION_LABELS[option] || option).join(', ');
    }
    if (record.zustandspruefung?.schadenstufe) result.Schadenstufe = record.zustandspruefung.schadenstufe;
    return result;
}

function lineColumns(record) {
    const columns = [
        ['nr', 'Nr'], ['richtung', 'Richtung'], ['tiefe', 'D-', 'Tiefe'], ['profil', 'Profil'],
        ['material', 'Material'], ['nennweite', 'NW'], ['funktion', 'Funktion'], ['art', 'Art'],
        ['betrieb', 'Betrieb'], ['hydraulik', 'Hydraulik'], ['notiz', 'Notiz']
    ];
    return columns.filter(([key]) => (record.leitungen || []).some(line => value(line[key])));
}

function lineRows(record, columns = lineColumns(record)) {
    return (record.leitungen || []).map(line => columns.map(([key]) => value(line[key])));
}

async function imageForPdf(blob) {
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    try {
        const image = new Image();
        await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = url; });
        const max = 1800;
        const scale = Math.min(1, max / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        return { data: canvas.toDataURL('image/jpeg', 0.86), width: canvas.width, height: canvas.height };
    } finally { URL.revokeObjectURL(url); }
}

// Leitungen wie bkw-table: Kopf leicht grau in Extended, nur waagrechte Linien.
function addLines(doc, logos, record, y) {
    const columns = lineColumns(record);
    if (!record.leitungen?.length || !columns.length) return y;
    y = addSectionTitle(doc, logos, 'Leitungen', y);
    const body = lineRows(record, columns);
    if (typeof doc.autoTable !== 'function') {
        return addFields(doc, logos, Object.fromEntries(body.map((row, index) => [`Leitung ${index + 1}`, row.filter(Boolean).join(' · ')])), y, 1);
    }
    doc.autoTable({
        startY: y,
        head: [columns.map(([, label]) => label)],
        body,
        margin: { left: PAGE.left, right: 210 - PAGE.right, top: PAGE.top, bottom: 297 - PAGE.bottom },
        theme: 'plain',
        styles: { font: doc.__pdfFonts ? PDF_FONT : 'helvetica', fontSize: 7.4, cellPadding: { top: 1.8, right: 2, bottom: 1.8, left: 2 }, textColor: PDF_COLORS.text, lineColor: PDF_COLORS.line, lineWidth: { bottom: 0.2 }, overflow: 'linebreak' },
        headStyles: { font: doc.__pdfFonts ? PDF_FONT_DISPLAY : 'helvetica', fontStyle: doc.__pdfFonts ? 'normal' : 'bold', fillColor: PDF_COLORS.surface, fontSize: 7 },
        // Folgeseiten der Tabelle bekommen dieselben Logos wie jede andere Seite.
        didDrawPage: data => { if (data.pageNumber > 1) drawPageChrome(doc, logos); }
    });
    return doc.lastAutoTable.finalY + 7;
}

// Fotos und Skizze zweispaltig im Format 4:3 wie im Beispiel, darüber eine kleine Bezeichnung.
async function addMedia(doc, logos, record, y) {
    const sketch = record.enabledSections?.skizze !== false && record.skizze?.image ? await imageForPdf(record.skizze.image) : null;
    const photos = record.enabledSections?.fotos !== false ? (await Promise.all((record.fotos || []).map(photo => imageForPdf(photo.blob)))).filter(Boolean) : [];
    const items = [...(sketch ? [{ label: 'Skizze', image: sketch }] : []), ...photos.map((image, index) => ({ label: `Foto ${index + 1}`, image }))];
    if (!items.length) return y;
    const gap = 6;
    const cellWidth = (PAGE.width - gap) / 2;
    const cellHeight = cellWidth * 3 / 4;
    // Der Titel bleibt bei der ersten Bildreihe, statt allein unten auf der Seite zu stehen.
    y = addSectionTitle(doc, logos, 'Fotos und Skizzen', ensureSpace(doc, logos, y, 9 + cellHeight + 6));
    for (let index = 0; index < items.length; index += 2) {
        y = ensureSpace(doc, logos, y, cellHeight + 6);
        items.slice(index, index + 2).forEach((item, column) => {
            const x = PAGE.left + column * (cellWidth + gap);
            setPdfFont(doc, 'normal');
            doc.setFontSize(6);
            doc.setTextColor(...PDF_COLORS.label);
            doc.text(item.label.toUpperCase(), x, y + 2.2);
            doc.setFillColor(...PDF_COLORS.surface);
            doc.rect(x, y + 3.5, cellWidth, cellHeight, 'F');
            const ratio = Math.min(cellWidth / item.image.width, cellHeight / item.image.height);
            const width = item.image.width * ratio;
            const height = item.image.height * ratio;
            doc.addImage(item.image.data, 'JPEG', x + (cellWidth - width) / 2, y + 3.5 + (cellHeight - height) / 2, width, height);
        });
        y += cellHeight + 9;
    }
    return y;
}

function renderRecord(doc, project, record, first, logos) {
    if (first) drawPageChrome(doc, logos); else newPage(doc, logos);
    const general = record.allgemein || {};
    setPdfFont(doc, 'display');
    doc.setFontSize(15);
    doc.setTextColor(...PDF_COLORS.text);
    doc.text(general.nummer ? `Schacht ${general.nummer}` : 'Schacht ohne Nummer', PAGE.left, 32);
    setPdfFont(doc, 'normal');
    doc.setFontSize(6);
    doc.setTextColor(...PDF_COLORS.label);
    doc.text('SCHACHTPROTOKOLL ABWASSER', PAGE.right, 32, { align: 'right' });
    doc.setDrawColor(...PDF_COLORS.accent);
    doc.setLineWidth(0.45);
    doc.line(PAGE.left, 35.5, PAGE.right, 35.5);

    let y = 40;
    y = addFields(doc, logos, recordRows(project, record), y);
    if (record.enabledSections?.deckel !== false) y = addSection(doc, logos, 'Deckel und Zugänglichkeit', deckelRows(record), y);
    if (record.enabledSections?.schacht !== false) y = addSection(doc, logos, 'Schacht und Sohle', schachtRows(record), y);
    if (record.enabledSections?.leitungen !== false) y = addLines(doc, logos, record, y);
    if (record.enabledSections?.zustand !== false) y = addSection(doc, logos, 'Zustandsprüfung', conditionRows(record), y);
    y = addParagraph(doc, logos, 'Bemerkungen', general.notiz, y);
    y = addParagraph(doc, logos, 'Skizzenbeschreibung', record.skizze?.description, y);
    return addMedia(doc, logos, record, y);
}

// Fusszeile erst am Schluss, damit die Gesamtzahl der Seiten feststeht.
function addFooters(doc) {
    const pages = doc.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
        doc.setPage(page);
        doc.setDrawColor(...PDF_COLORS.line);
        doc.setLineWidth(0.2);
        doc.line(PAGE.left, 285, PAGE.right, 285);
        setPdfFont(doc, 'normal');
        doc.setFontSize(6.2);
        doc.setTextColor(...PDF_COLORS.label);
        doc.text(PDF_FOOTER, PAGE.left, 289);
        doc.text(`${page}/${pages}`, PAGE.right, 289, { align: 'right' });
    }
}

export async function pdfBlob(project, records) {
    if (!window.jspdf?.jsPDF) throw new Error('PDF-Bibliothek ist nicht geladen.');
    const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true });
    doc.setProperties({ title: 'Schachtprotokoll Abwasser', creator: `Schachtprotokoll Next ${APP_VERSION}` });
    try {
        await registerPdfFonts(doc);
        doc.__pdfFonts = true;
    } catch (error) {
        console.warn('BKW-Favorit-Schriften für PDF nicht verfügbar, verwende Standardschrift.', error);
    }
    const logos = await cachedAsset('pdf-logos', loadPdfLogos).catch(() => null);
    for (let index = 0; index < records.length; index++) await renderRecord(doc, project, records[index], index === 0, logos);
    addFooters(doc);
    return doc.output('blob');
}

function excelRow(project, record) {
    const a = record.allgemein || {};
    return {
        Projekt: project?.name || '', Projektnummer: project?.nummer || '', Auftraggeber: project?.auftraggeber || '',
        Gemeinde: a.gemeinde, Strasse: a.strasse, 'Schacht-Nummer': a.nummer, Parzelle: a.parzelle,
        Aufnahmedatum: a.aufnahmedatum, Visum: a.visum, Status: STATUS_LABELS[record.status] || record.status,
        'Letzte Änderung': record.updatedAt, Leitungen: record.leitungen?.length || 0, Fotos: record.fotos?.length || 0,
        Zustand: record.schacht?.zustand || '', Bemerkungen: a.notiz || ''
    };
}

export function xlsxBlob(project, records) {
    if (!window.XLSX) throw new Error('Excel-Bibliothek ist nicht geladen.');
    const sheet = window.XLSX.utils.json_to_sheet(records.map(record => excelRow(project, record)));
    sheet['!cols'] = [24, 16, 24, 18, 24, 16, 14, 16, 14, 18, 24, 12, 10, 20, 35].map(width => ({ wch: width }));
    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, sheet, 'Schächte');
    const data = window.XLSX.write(workbook, { type: 'array', bookType: 'xlsx', compression: true });
    return new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

function mediaExtension(photo) {
    const type = photo.type || photo.blob?.type || '';
    if (type.includes('png')) return 'png';
    if (type.includes('webp')) return 'webp';
    if (type.includes('heic')) return 'heic';
    return 'jpg';
}

export async function completeZipBlob(project, records) {
    if (!window.SchachtZip?.ZipWriter) throw new Error('ZIP-Bibliothek ist nicht geladen.');
    const zip = new window.SchachtZip.ZipWriter();
    const manifest = [];
    const projectFolder = safeFilename([project?.nummer, project?.name].filter(Boolean).join('_'));
    const overviewPath = `${projectFolder}/uebersicht.xlsx`;
    zip.file(overviewPath, xlsxBlob(project, records));
    manifest.push({ path: overviewPath, type: 'excel' });
    for (const record of records) {
        const shaftFolder = safeFilename([record.allgemein?.gemeinde, record.allgemein?.strasse, record.allgemein?.nummer].filter(Boolean).join('_'));
        const folder = `${projectFolder}/${shaftFolder}`;
        const jsonPath = `${folder}/schacht.json`;
        zip.file(jsonPath, await jsonBlob(project, [record], false));
        manifest.push({ path: jsonPath, type: 'json', recordId: record.id });
        const pdfName = recordFilename(record, 'pdf', project);
        const pdfPath = `${folder}/${pdfName}`;
        zip.file(pdfPath, await pdfBlob(project, [record]));
        manifest.push({ path: pdfPath, type: 'pdf', recordId: record.id });
        for (let index = 0; index < (record.fotos || []).length; index++) {
            const photo = record.fotos[index];
            const path = `${folder}/fotos/foto_${String(index + 1).padStart(2, '0')}.${mediaExtension(photo)}`;
            zip.file(path, photo.blob); manifest.push({ path, type: 'foto', recordId: record.id });
        }
        if (record.skizze?.image) {
            const path = `${folder}/skizze/skizze.png`;
            zip.file(path, record.skizze.image); manifest.push({ path, type: 'skizze', recordId: record.id });
        }
    }
    const manifestPath = `${projectFolder}/manifest.json`;
    zip.file(manifestPath, JSON.stringify({ createdAt: new Date().toISOString(), project, records: records.map(record => record.id), files: manifest }, null, 2));
    return zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });
}

export async function separatePdfZipBlob(project, records) {
    const zip = new window.SchachtZip.ZipWriter();
    const projectFolder = safeFilename([project?.nummer, project?.name].filter(Boolean).join('_'));
    for (const record of records) zip.file(`${projectFolder}/${recordFilename(record, 'pdf', project)}`, await pdfBlob(project, [record]));
    return zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });
}
