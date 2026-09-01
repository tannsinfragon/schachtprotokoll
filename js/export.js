import { APP_VERSION, SCHEMA_VERSION, STATUS_LABELS, ZUSTAND_GRUPPEN, OPTION_LABELS } from './config.js';

export function safeFilename(value) {
    return String(value || '')
        .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'ohne_angabe';
}

export function recordFilename(record, extension = 'pdf') {
    const data = record.allgemein || {};
    return [data.gemeinde, data.strasse, data.nummer, data.aufnahmedatum]
        .map(safeFilename).filter(Boolean).join('_') + `.${extension}`;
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

export async function jsonBlob(records, includeMedia = true) {
    const payload = {
        app: 'schachtprotokoll-next', app_version: APP_VERSION, schema_version: SCHEMA_VERSION,
        exported_at: new Date().toISOString(), records: await Promise.all(records.map(record => serialisableRecord(record, includeMedia)))
    };
    return new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
}

function dateDisplay(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value.split('-').reverse().join('.') : value || '';
}

function value(value) { return String(value ?? '').trim(); }

function recordRows(record) {
    const a = record.allgemein || {};
    return {
        'Gemeinde': a.gemeinde, 'Strasse': a.strasse, 'Schacht-Nummer': a.nummer, 'Parzelle': a.parzelle,
        'Aufnahmedatum': dateDisplay(a.aufnahmedatum), 'Visum': a.visum, 'Status': STATUS_LABELS[record.status] || record.status,
        'Bemerkungen': a.notiz
    };
}

async function logoDataUrl() {
    const response = await fetch('./assets/logo.png');
    if (!response.ok) return null;
    return blobToDataUrl(await response.blob());
}

function ensurePage(doc, y, needed = 20) {
    if (y + needed <= 282) return y;
    doc.addPage();
    return 18;
}

function addHeading(doc, title, y) {
    y = ensurePage(doc, y, 14);
    doc.setFillColor(31, 82, 102);
    doc.rect(14, y - 5, 182, 9, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(11);
    doc.text(title, 18, y + 1);
    doc.setTextColor(28, 39, 48);
    return y + 10;
}

function addKeyValues(doc, rows, y) {
    doc.setFontSize(9);
    Object.entries(rows).filter(([, item]) => value(item)).forEach(([label, item]) => {
        const lines = doc.splitTextToSize(value(item), 126);
        y = ensurePage(doc, y, Math.max(7, lines.length * 4.5));
        doc.setFont('helvetica', 'bold'); doc.text(label, 18, y);
        doc.setFont('helvetica', 'normal'); doc.text(lines, 68, y);
        y += Math.max(6, lines.length * 4.5);
    });
    return y;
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

function lineRows(record) {
    return (record.leitungen || []).map(line => [line.nr, line.richtung, line.tiefe, line.profil, line.material, line.nennweite, line.funktion, line.art, line.betrieb, line.hydraulik, line.notiz].map(value));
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
    const media = [];
    if (record.enabledSections?.skizze !== false && record.skizze?.image) media.push({ label: 'Skizze', blob: record.skizze.image });
    if (record.enabledSections?.fotos !== false) (record.fotos || []).forEach((photo, index) => media.push({ label: `Foto ${index + 1}`, blob: photo.blob }));
    if (!media.length) return y;
    y = addHeading(doc, 'Skizze und Fotos', y);
    for (const item of media) {
        const image = await imageForPdf(item.blob);
        if (!image) continue;
        y = ensurePage(doc, y, 65);
        const maxW = 84, maxH = 58;
        const ratio = Math.min(maxW / image.width, maxH / image.height);
        const width = image.width * ratio, height = image.height * ratio;
        doc.setFontSize(8); doc.text(item.label, 18, y);
        doc.addImage(image.data, 'JPEG', 18, y + 2, width, height);
        y += height + 9;
    }
    return y;
}

async function renderRecord(doc, record, first, logo) {
    if (!first) doc.addPage();
    if (logo) doc.addImage(logo, 'PNG', 14, 10, 34, 12);
    doc.setTextColor(25, 39, 49); doc.setFontSize(18); doc.setFont('helvetica', 'bold');
    doc.text('Schachtprotokoll', 56, 18);
    doc.setFontSize(10); doc.setFont('helvetica', 'normal');
    doc.text([record.allgemein?.gemeinde, record.allgemein?.strasse, record.allgemein?.nummer].filter(Boolean).join(' · ') || 'Ohne Bezeichnung', 56, 25);
    let y = 36;
    y = addHeading(doc, 'Allgemeine Angaben', y);
    y = addKeyValues(doc, recordRows(record), y);
    if (record.enabledSections?.deckel !== false) { y = addHeading(doc, 'Deckel und Zugänglichkeit', y); y = addKeyValues(doc, deckelRows(record), y); }
    if (record.enabledSections?.schacht !== false) { y = addHeading(doc, 'Schacht und Sohle', y); y = addKeyValues(doc, schachtRows(record), y); }
    if (record.enabledSections?.leitungen !== false && record.leitungen?.length) {
        y = addHeading(doc, 'Leitungen', y);
        const headers = ['Nr', 'Richtung', 'D-', 'Profil', 'Material', 'NW', 'Funktion', 'Art', 'Betrieb', 'Hydraulik', 'Notiz'];
        if (typeof doc.autoTable === 'function') {
            doc.autoTable({ startY: y, head: [headers], body: lineRows(record), margin: { left: 14, right: 14 }, styles: { fontSize: 6, cellPadding: 1.2 }, headStyles: { fillColor: [31, 82, 102] } });
            y = doc.lastAutoTable.finalY + 7;
        } else {
            y = addKeyValues(doc, Object.fromEntries(record.leitungen.map((line, index) => [`Leitung ${index + 1}`, lineRows({ leitungen: [line] })[0].filter(Boolean).join(' · ')])), y);
        }
    }
    if (record.enabledSections?.zustand !== false) { const rows = conditionRows(record); if (Object.keys(rows).length) { y = addHeading(doc, 'Zustandsprüfung', y); y = addKeyValues(doc, rows, y); } }
    y = await addMedia(doc, record, y);
    doc.setFontSize(7); doc.setTextColor(90, 103, 112);
    doc.text(`Erstellt mit Schachtprotokoll Next ${APP_VERSION}`, 14, 291);
}

export async function pdfBlob(records) {
    if (!window.jspdf?.jsPDF) throw new Error('PDF-Bibliothek ist nicht geladen.');
    const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const logo = await logoDataUrl().catch(() => null);
    for (let index = 0; index < records.length; index++) await renderRecord(doc, records[index], index === 0, logo);
    return doc.output('blob');
}

function excelRow(record) {
    const a = record.allgemein || {};
    return {
        Gemeinde: a.gemeinde, Strasse: a.strasse, 'Schacht-Nummer': a.nummer, Parzelle: a.parzelle,
        Aufnahmedatum: a.aufnahmedatum, Visum: a.visum, Status: STATUS_LABELS[record.status] || record.status,
        'Letzte Änderung': record.updatedAt, Leitungen: record.leitungen?.length || 0, Fotos: record.fotos?.length || 0,
        Zustand: record.schacht?.zustand || '', Bemerkungen: a.notiz || ''
    };
}

export function xlsxBlob(records) {
    if (!window.XLSX) throw new Error('Excel-Bibliothek ist nicht geladen.');
    const sheet = window.XLSX.utils.json_to_sheet(records.map(excelRow));
    sheet['!cols'] = [18, 24, 16, 14, 16, 14, 18, 24, 12, 10, 20, 35].map(width => ({ wch: width }));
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

export async function completeZipBlob(records) {
    if (!window.SchachtZip?.ZipWriter) throw new Error('ZIP-Bibliothek ist nicht geladen.');
    const zip = new window.SchachtZip.ZipWriter();
    const manifest = [];
    zip.file('uebersicht.xlsx', xlsxBlob(records));
    manifest.push({ path: 'uebersicht.xlsx', type: 'excel' });
    for (const record of records) {
        const folder = safeFilename([record.allgemein?.gemeinde, record.allgemein?.strasse, record.allgemein?.nummer].filter(Boolean).join('_'));
        const jsonPath = `${folder}/schacht.json`;
        zip.file(jsonPath, await jsonBlob([record], false));
        manifest.push({ path: jsonPath, type: 'json', recordId: record.id });
        const pdfName = recordFilename(record);
        const pdfPath = `${folder}/${pdfName}`;
        zip.file(pdfPath, await pdfBlob([record]));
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
    zip.file('manifest.json', JSON.stringify({ createdAt: new Date().toISOString(), records: records.map(record => record.id), files: manifest }, null, 2));
    return zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });
}

export async function separatePdfZipBlob(records) {
    const zip = new window.SchachtZip.ZipWriter();
    for (const record of records) zip.file(recordFilename(record), await pdfBlob([record]));
    return zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });
}
