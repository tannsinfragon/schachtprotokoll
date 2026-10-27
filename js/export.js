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

const PDF_COLORS = Object.freeze({
    navy: [30, 42, 58],
    text: [17, 17, 17],
    label: [109, 116, 128],
    line: [201, 206, 214],
    tableLine: [216, 220, 227],
    stripe: [246, 247, 249],
    media: [245, 246, 248]
});
const PDF_LOGO_RATIO = 321 / 157;
const PDF_FONT = 'Klint';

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
    const responses = await Promise.all([
        fetch('./assets/fonts/KlintforBKW-Regular.ttf'),
        fetch('./assets/fonts/KlintforBKW-Bold.ttf')
    ]);
    if (responses.some(response => !response.ok)) throw new Error('Klint-Schriften konnten nicht geladen werden.');
    const [regular, bold] = await Promise.all(responses.map(response => response.arrayBuffer()));
    return { regular: arrayBufferToBase64(regular), bold: arrayBufferToBase64(bold) };
}

async function registerPdfFonts(doc) {
    const fonts = await cachedAsset('pdf-fonts', loadPdfFonts);
    doc.addFileToVFS('Klint-Regular.ttf', fonts.regular);
    doc.addFileToVFS('Klint-Bold.ttf', fonts.bold);
    doc.addFont('Klint-Regular.ttf', PDF_FONT, 'normal');
    doc.addFont('Klint-Bold.ttf', PDF_FONT, 'bold');
}

function setPdfFont(doc, style) {
    doc.setFont(doc.__pdfFontFamily || 'helvetica', style);
}

function recordRows(record) {
    const a = record.allgemein || {};
    return {
        'Gemeinde': a.gemeinde, 'Strasse': a.strasse, 'Schacht-Nummer': a.nummer, 'Parzelle': a.parzelle,
        'Aufnahmedatum': dateDisplay(a.aufnahmedatum), 'Visum': a.visum, 'Status': STATUS_LABELS[record.status] || record.status
    };
}

async function logoDataUrl() {
    const response = await fetch('./assets/logo.png');
    if (!response.ok) return null;
    return blobToDataUrl(await response.blob());
}

function ensurePage(doc, y, needed = 20) {
    if (y + needed <= 280) return y;
    doc.addPage();
    return 18;
}

function sectionFrame(doc, title, x, top, width, height) {
    doc.setDrawColor(...PDF_COLORS.line);
    doc.setLineWidth(0.55);
    doc.rect(x, top, width, height);
    doc.setDrawColor(...PDF_COLORS.navy);
    doc.setLineWidth(1.8);
    doc.line(x, top, x + width, top);
    setPdfFont(doc, 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...PDF_COLORS.navy);
    if (title) doc.text(String(title).toUpperCase(), x + 4, top + 4.5);
    doc.setLineWidth(0.45);
    doc.line(x + 4, top + 7, x + width - 4, top + 7);
}

function addHeading(doc, title, y) {
    y = ensurePage(doc, y, 18);
    sectionFrame(doc, title, 14, y - 4, 182, 12);
    return y + 10;
}

function addKeyValues(doc, rows, y, columns = 3, title = '') {
    const items = Object.entries(rows).filter(([, item]) => value(item));
    if (!items.length) return y;

    const gap = 6;
    const contentWidth = 174;
    const columnWidth = (contentWidth - gap * (columns - 1)) / columns;
    setPdfFont(doc, 'normal');
    doc.setFontSize(7.4);
    const prepared = items.map(([label, item]) => ({
        label,
        lines: doc.splitTextToSize(value(item), columnWidth)
    }));
    const rowHeights = [];
    for (let index = 0; index < prepared.length; index += columns) {
        const row = prepared.slice(index, index + columns);
        rowHeights.push(Math.max(...row.map(item => Math.max(8, 4.2 + item.lines.length * 3.5))));
    }
    const totalHeight = 10 + rowHeights.reduce((sum, height) => sum + height, 0) + 4;
    y = ensurePage(doc, y, totalHeight);
    const top = y - 4;
    sectionFrame(doc, title, 14, top, 182, totalHeight);

    let rowY = y + 5;
    prepared.forEach((item, index) => {
        const rowIndex = Math.floor(index / columns);
        const columnIndex = index % columns;
        const x = 18 + columnIndex * (columnWidth + gap);
        setPdfFont(doc, 'bold');
        doc.setFontSize(5.3);
        doc.setTextColor(...PDF_COLORS.label);
        doc.text(item.label.toUpperCase(), x, rowY);
        setPdfFont(doc, 'normal');
        doc.setFontSize(7.4);
        doc.setTextColor(...PDF_COLORS.text);
        doc.text(item.lines, x, rowY + 3.5);
        if (columnIndex === columns - 1 || index === prepared.length - 1) rowY += rowHeights[rowIndex];
    });
    return top + totalHeight + 4;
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

async function addMedia(doc, record, y) {
    const sketch = record.enabledSections?.skizze !== false && record.skizze?.image
        ? await imageForPdf(record.skizze.image) : null;
    const photos = record.enabledSections?.fotos !== false
        ? await Promise.all((record.fotos || []).map(photo => imageForPdf(photo.blob))) : [];
    const validPhotos = photos.filter(Boolean);
    if (!sketch && !validPhotos.length) return y;

    y = addHeading(doc, 'Fotos und Skizzen', y);
    const photoBoxWidth = 22;
    const photoBoxHeight = 17;
    const photoGap = 3;
    const photosPerPage = 12;
    let remainingPhotos = validPhotos.slice();
    let sketchForPage = sketch;
    let pageY = y;

    while (sketchForPage || remainingPhotos.length) {
        const pagePhotos = remainingPhotos.splice(0, photosPerPage);
        const rows = Math.max(1, Math.ceil(pagePhotos.length / 4));
        const mediaHeight = Math.max(sketchForPage ? 66 : 0, rows * 23) + 8;
        if (pageY + mediaHeight > 280) {
            doc.addPage();
            pageY = 18;
            pageY = addHeading(doc, 'Fotos und Skizzen', pageY);
        }

        const top = pageY - 4;
        sectionFrame(doc, '', 14, top, 182, mediaHeight);
        if (sketchForPage) {
            const sketchWidth = 74;
            const sketchHeight = 60;
            setPdfFont(doc, 'bold');
            doc.setFontSize(5.3);
            doc.setTextColor(...PDF_COLORS.label);
            doc.text('SKIZZE', 18, pageY + 4);
            doc.setDrawColor(...PDF_COLORS.tableLine);
            doc.setLineWidth(0.45);
            doc.setFillColor(...PDF_COLORS.media);
            doc.rect(18, pageY + 7, sketchWidth, sketchHeight, 'FD');
            const ratio = Math.min((sketchWidth - 2) / sketchForPage.width, (sketchHeight - 2) / sketchForPage.height);
            const width = sketchForPage.width * ratio;
            const height = sketchForPage.height * ratio;
            doc.addImage(sketchForPage.data, 'JPEG', 18 + (sketchWidth - width) / 2, pageY + 7 + (sketchHeight - height) / 2, width, height);
        }

        pagePhotos.forEach((image, index) => {
            const column = index % 4;
            const row = Math.floor(index / 4);
            const x = 98 + column * (photoBoxWidth + photoGap);
            const boxY = pageY + 7 + row * 23;
            setPdfFont(doc, 'bold');
            doc.setFontSize(5.3);
            doc.setTextColor(...PDF_COLORS.label);
            doc.text(`FOTO ${validPhotos.indexOf(image) + 1}`, x, pageY + 4 + row * 23);
            doc.setDrawColor(...PDF_COLORS.tableLine);
            doc.setLineWidth(0.45);
            doc.setFillColor(...PDF_COLORS.media);
            doc.rect(x, boxY, photoBoxWidth, photoBoxHeight, 'FD');
            const ratio = Math.min((photoBoxWidth - 1) / image.width, (photoBoxHeight - 1) / image.height);
            const width = image.width * ratio;
            const height = image.height * ratio;
            doc.addImage(image.data, 'JPEG', x + (photoBoxWidth - width) / 2, boxY + (photoBoxHeight - height) / 2, width, height);
        });

        pageY = top + mediaHeight + 4;
        sketchForPage = null;
    }
    return pageY;
}

async function renderRecord(doc, project, record, first, logo) {
    if (!first) doc.addPage();
    const general = record.allgemein || {};
    const logoHeight = 12;
    const logoWidth = logoHeight * PDF_LOGO_RATIO;
    const titleX = 14 + logoWidth + 7;
    if (logo) doc.addImage(logo, 'PNG', 14, 10, logoWidth, logoHeight);
    doc.setTextColor(...PDF_COLORS.navy);
    doc.setFontSize(10);
    setPdfFont(doc, 'bold');
    doc.text('SCHACHTPROTOKOLL ABWASSER', titleX, 17);
    doc.setFontSize(7);
    setPdfFont(doc, 'normal');
    doc.setTextColor(...PDF_COLORS.label);
    doc.text([project?.nummer, project?.name].filter(Boolean).join(' · ') || 'Ohne Projektbezeichnung', titleX, 23);
    doc.text([general.gemeinde, general.strasse, general.nummer].filter(Boolean).join(' · ') || 'Ohne Schachtbezeichnung', titleX, 27);
    doc.text(dateDisplay(general.aufnahmedatum) || '', 196, 15, { align: 'right' });
    if (general.visum) doc.text(`Visum ${general.visum}`, 196, 22, { align: 'right' });
    doc.setDrawColor(...PDF_COLORS.navy);
    doc.setLineWidth(0.7);
    doc.line(14, 32, 196, 32);

    let y = 40;
    y = addKeyValues(doc, {
        Projekt: project?.name, Projektnummer: project?.nummer, Auftraggeber: project?.auftraggeber,
        Projektgemeinde: project?.gemeinde
    }, y, 3, 'Projekt');
    y = addKeyValues(doc, recordRows(record), y, 3, 'Allgemeine Angaben');
    if (record.enabledSections?.deckel !== false) y = addKeyValues(doc, deckelRows(record), y, 3, 'Deckel und Zugänglichkeit');
    if (record.enabledSections?.schacht !== false) y = addKeyValues(doc, schachtRows(record), y, 3, 'Schacht und Sohle');
    if (record.enabledSections?.leitungen !== false && record.leitungen?.length && lineColumns(record).length) {
        const columns = lineColumns(record);
        y = addHeading(doc, 'Leitungen', y);
        const headers = columns.map(([, label]) => label);
        if (typeof doc.autoTable === 'function') {
            doc.autoTable({
                startY: y,
                head: [headers],
                body: lineRows(record, columns),
                margin: { left: 14, right: 14 },
                theme: 'grid',
                styles: { font: doc.__pdfFontFamily || 'helvetica', fontSize: 6, cellPadding: 1.3, textColor: PDF_COLORS.text, lineColor: PDF_COLORS.tableLine, lineWidth: 0.35, overflow: 'linebreak' },
                headStyles: { fillColor: PDF_COLORS.navy, textColor: [255, 255, 255], fontSize: 5.9, fontStyle: 'bold' },
                alternateRowStyles: { fillColor: PDF_COLORS.stripe }
            });
            y = doc.lastAutoTable.finalY + 7;
        } else {
            y = addKeyValues(doc, Object.fromEntries(record.leitungen.map((line, index) => [`Leitung ${index + 1}`, lineRows({ leitungen: [line] }, columns)[0].filter(Boolean).join(' · ')])), y, 1, 'Leitungen');
        }
    }
    if (record.enabledSections?.zustand !== false) { const rows = conditionRows(record); if (Object.keys(rows).length) y = addKeyValues(doc, rows, y, 3, 'Zustandsprüfung'); }
    if (value(general.notiz)) y = addKeyValues(doc, { Notiz: general.notiz }, y, 1, 'Notiz');
    if (value(record.skizze?.description)) y = addKeyValues(doc, { Beschreibung: record.skizze.description }, y, 1, 'Skizzenbeschreibung');
    y = await addMedia(doc, record, y);
    setPdfFont(doc, 'normal');
    doc.setFontSize(7); doc.setTextColor(...PDF_COLORS.label);
    doc.text(`Erstellt mit Schachtprotokoll Next ${APP_VERSION}`, 14, 291);
}

export async function pdfBlob(project, records) {
    if (!window.jspdf?.jsPDF) throw new Error('PDF-Bibliothek ist nicht geladen.');
    const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true });
    try {
        await registerPdfFonts(doc);
        doc.__pdfFontFamily = PDF_FONT;
    } catch (error) {
        console.warn('Klint-Schriften für PDF nicht verfügbar, verwende Standardschrift.', error);
    }
    const logo = await cachedAsset('pdf-logo', logoDataUrl).catch(() => null);
    for (let index = 0; index < records.length; index++) await renderRecord(doc, project, records[index], index === 0, logo);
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
