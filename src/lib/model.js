import { BACKUP_REMINDER_DAYS, SCHEMA_VERSION, SECTION_DEFAULTS, ZUSTAND_GRUPPEN } from './config.js';

// crypto.randomUUID gibt es nur in sicheren Kontexten (HTTPS, localhost). Über eine LAN-Adresse wie
// http://192.168.… fehlt es; getRandomValues ist dort verfügbar und liefert eine gleichwertige UUID v4.
export function createId() {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const clone = value => structuredClone(value);
const now = () => new Date().toISOString();
export function localCalendarDate(date = new Date()) {
    const year = String(date.getFullYear()).padStart(4, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function recordTemplate(projectId = '') {
    const timestamp = now();
    return {
        id: createId(),
        projectId,
        schemaVersion: SCHEMA_VERSION,
        currentStep: 1,
        enabledSections: /** @type {Record<keyof typeof SECTION_DEFAULTS, boolean>} */ ({ ...SECTION_DEFAULTS }),
        createdAt: timestamp,
        updatedAt: timestamp,
        allgemein: {
            gemeinde: '', strasse: '', nummer: '', parzelle: '', aufnahmedatum: localCalendarDate(), visum: '', notiz: ''
        },
        deckel: { form: '', durchmesser: '', material: '', verschluss: '', oberflaechenzulauf: '', zugaenglichkeit: '', baujahr: '' },
        schacht: { typ: '', medium: '', material: '', dimension: '', sohle: '', einstieg: '', einstieghilfe: '', eigentuemer: '', baujahr: '', zustand: '' },
        leitungen: [],
        zustandspruefung: { gruppen: {}, schadenstufe: '' },
        skizze: { strokes: [], grid: true, image: null, description: '' },
        fotos: []
    };
}

export function newProject(values = {}) {
    const timestamp = now();
    return normaliseProject({
        id: createId(), schemaVersion: SCHEMA_VERSION,
        name: '', nummer: '', auftraggeber: '', gemeinde: '', beschreibung: '', startdatum: '', enddatum: '',
        createdAt: timestamp, updatedAt: timestamp, ...values
    });
}

export function normaliseProject(input) {
    const timestamp = now();
    const project = input && typeof input === 'object' ? clone(input) : {};
    return {
        ...project,
        id: project.id || createId(), schemaVersion: SCHEMA_VERSION,
        name: String(project.name || '').trim(), nummer: String(project.nummer || '').trim(),
        auftraggeber: String(project.auftraggeber || '').trim(), gemeinde: String(project.gemeinde || '').trim(),
        beschreibung: String(project.beschreibung || '').trim(), startdatum: String(project.startdatum || ''),
        enddatum: String(project.enddatum || ''), createdAt: project.createdAt || timestamp, updatedAt: project.updatedAt || timestamp
    };
}

export function validationHintsProject(project, projects = [], projectTrash = []) {
    const hints = [];
    const name = String(project?.name || '').trim();
    const numberKey = value => String(value ?? '').trim().toLocaleLowerCase('de-CH');
    const nummer = numberKey(project?.nummer);
    const all = [...projects, ...projectTrash];
    const existing = all.find(other => other.id === project?.id);
    if (!name) hints.push({ field: 'name', text: 'Projektname ist erforderlich.' });
    if (nummer && nummer !== numberKey(existing?.nummer) && all.some(other => other.id !== project.id && numberKey(other.nummer) === nummer)) {
        hints.push({ field: 'nummer', text: 'Diese Projektnummer ist bereits vorhanden.' });
    }
    if (project?.startdatum && project?.enddatum && project.enddatum < project.startdatum) {
        hints.push({ field: 'enddatum', text: 'Das Enddatum darf nicht vor dem Startdatum liegen.' });
    }
    return hints;
}

/**
 * @param {{ projectId?: string, suggestions?: {gemeinde?: string, strasse?: string, parzelle?: string, visum?: string},
 *   enabledSections?: Partial<Record<keyof typeof SECTION_DEFAULTS, boolean>>, nummer?: string }} [options]
 */
export function newRecord({ projectId, suggestions = {}, enabledSections = SECTION_DEFAULTS, nummer = '' } = {}) {
    if (!projectId) throw new Error('Für einen neuen Schacht ist ein Projekt erforderlich.');
    const record = recordTemplate(projectId);
    record.enabledSections = { ...SECTION_DEFAULTS, ...enabledSections };
    record.allgemein = {
        ...record.allgemein, gemeinde: suggestions.gemeinde || '', strasse: suggestions.strasse || '', nummer,
        parzelle: suggestions.parzelle || '', visum: suggestions.visum || ''
    };
    return record;
}

export function normaliseRecord(input) {
    const record = clone(input || {});
    const base = recordTemplate(record.projectId || '');
    // Den Schachtstatus (Neu / In Bearbeitung / Exportiert) gibt es nicht mehr; alte Datensätze verlieren ihn hier.
    const { status, lastExportedAt, ...current } = record;
    return {
        ...base,
        ...current,
        id: record.id || createId(),
        projectId: record.projectId || '',
        schemaVersion: SCHEMA_VERSION,
        currentStep: Math.min(8, Math.max(1, Number(record.currentStep) || 1)),
        enabledSections: { ...SECTION_DEFAULTS, ...(record.enabledSections || {}) },
        allgemein: { ...base.allgemein, ...(record.allgemein || {}) },
        deckel: { ...base.deckel, ...(record.deckel || {}) },
        schacht: { ...base.schacht, ...(record.schacht || {}) },
        leitungen: numberLines(Array.isArray(record.leitungen) ? record.leitungen : []),
        zustandspruefung: { ...base.zustandspruefung, ...(record.zustandspruefung || {}) },
        skizze: { ...base.skizze, ...(record.skizze || {}) },
        fotos: Array.isArray(record.fotos) ? record.fotos : [],
        createdAt: record.createdAt || now(),
        updatedAt: record.updatedAt || now()
    };
}

// Leitungsnummern zählen je Richtung: Einläufe E1, E2 …, Ausläufe A1 …, Überläufe Ü1 … in Listenreihenfolge.
// Ohne Richtung bleibt die Nummer leer, bis eine Richtung gewählt ist.
const LINE_PREFIXES = Object.freeze({ Einlauf: 'E', Auslauf: 'A', Überlauf: 'Ü' });

export function numberLines(lines = []) {
    const counts = {};
    return lines.map(line => {
        const prefix = LINE_PREFIXES[line.richtung];
        if (!prefix) return { ...line, nr: '' };
        counts[prefix] = (counts[prefix] || 0) + 1;
        return { ...line, nr: `${prefix}${counts[prefix]}` };
    });
}

export function validationHints(record, records = [], projectId = record?.projectId) {
    const hints = [];
    const add = (field, text) => hints.push({ field, text });
    const general = record.allgemein || {};
    const enabled = section => record.enabledSections?.[section] !== false;
    if (!general.gemeinde) add('allgemein.gemeinde', 'Gemeinde ist leer.');
    if (!general.aufnahmedatum) add('allgemein.aufnahmedatum', 'Aufnahmedatum ist leer.');
    if (general.nummer && records.some(other => other.id !== record.id && other.projectId === projectId && String(other.allgemein?.nummer || '').trim().toLocaleLowerCase('de-CH') === general.nummer.trim().toLocaleLowerCase('de-CH'))) {
        add('allgemein.nummer', 'Diese Schacht-Nummer ist bereits vorhanden.');
    }
    for (const section of ['deckel', 'schacht']) {
        const value = record[section]?.baujahr;
        if (!enabled(section) || !value) continue;
        const year = Number(value);
        if (!/^\d{4}$/.test(value) || year < 1800 || year > new Date().getFullYear() + 1) add(`${section}.baujahr`, 'Das Baujahr ist ausserhalb des erwarteten Bereichs.');
    }
    if (enabled('leitungen')) {
        record.leitungen?.forEach((line, index) => {
            if (!line.richtung) add(`leitungen.${index}.richtung`, `Leitung ${index + 1}: Richtung ist leer.`);
            const depth = Number(String(line.tiefe || '').replace(',', '.'));
            if (line.tiefe && (!Number.isFinite(depth) || depth < 0 || depth > 3000)) add(`leitungen.${index}.tiefe`, `Leitung ${index + 1}: Tiefe ist ausserhalb des erwarteten Bereichs.`);
        });
    }
    if (enabled('zustand')) {
        const groups = record.zustandspruefung?.gruppen || {};
        const missing = ZUSTAND_GRUPPEN.filter(([key]) => !groups[key]?.length).map(([, label]) => label);
        if (missing.length === ZUSTAND_GRUPPEN.length) add('zustand.gruppen', 'Zustandsprüfung: noch kein Kreuz gesetzt.');
        else if (missing.length) add('zustand.gruppen', `Zustandsprüfung: kein Kreuz bei ${missing.join(', ')}.`);
    }
    if (enabled('fotos') && !record.fotos?.length) add('fotos.anzahl', 'Keine Fotos eingefügt.');
    return hints;
}

/**
 * @typedef {{ createdAt?: string, updatedAt?: string, deletedAt?: string }} ChangeDates
 * @param {ChangeDates[]} records
 * @param {string | null} lastBackupAt
 * @param {number} [at]
 * @param {number} [reminderDays]
 * @param {{ project?: ChangeDates, removedAt?: string }} [changes]
 */
export function backupStatus(records, lastBackupAt, at = Date.now(), reminderDays = BACKUP_REMINDER_DAYS, { project, removedAt } = {}) {
    const isChanged = timestamp => Boolean(timestamp && (!lastBackupAt || timestamp > lastBackupAt));
    const changed = records.filter(record => isChanged(record.updatedAt) || isChanged(record.deletedAt));
    const projectChanged = isChanged(project?.updatedAt) || isChanged(removedAt);
    if (!changed.length && !projectChanged) return { due: false, changed: 0, days: null, lastBackupAt };
    const reference = lastBackupAt || [...changed.map(record => record.createdAt || record.updatedAt || record.deletedAt),
        project?.createdAt, project?.updatedAt, removedAt].filter(Boolean).sort()[0];
    const days = Math.floor((at - Date.parse(reference)) / 86400000);
    return { due: days >= reminderDays, changed: changed.length, days, lastBackupAt };
}

export function dataUrlToBlob(value, { required = false } = {}) {
    if (value instanceof Blob) return value;
    const comma = typeof value === 'string' && value.startsWith('data:') ? value.indexOf(',') : -1;
    if (comma < 0) {
        if (required) throw new Error('Eingebettete Bilddaten fehlen oder sind ungültig.');
        return null;
    }
    const header = value.slice(5, comma);
    const type = header.split(';')[0] || 'application/octet-stream';
    const payload = value.slice(comma + 1);
    if (!header.toLowerCase().includes(';base64')) return new Blob([decodeURIComponent(payload)], { type });
    const body = payload.replace(/\s/g, '');
    const parts = [];
    for (let offset = 0; offset < body.length; offset += 65536) {
        const bytes = Uint8Array.from(atob(body.slice(offset, offset + 65536)), character => character.charCodeAt(0));
        parts.push(new Blob([bytes]));
    }
    return new Blob(parts, { type });
}

export function migrateLegacyRecord(raw, { projectId = '' } = {}) {
    const legacy = clone(raw || {});
    delete legacy.koordinaten_e;
    delete legacy.koordinaten_n;
    delete legacy.koordinaten_z;
    if (!projectId) throw new Error('Für den Import älterer Schächte ist ein geöffnetes Projekt erforderlich.');
    const record = newRecord({
        projectId,
        enabledSections: {
            deckel: legacy.formular_umfang?.deckel ?? true,
            schacht: legacy.formular_umfang?.schacht ?? true,
            leitungen: legacy.formular_umfang?.leitungen ?? true,
            zustand: legacy.formular_umfang?.zustand ?? true,
            skizze: true,
            fotos: true
        }
    });
    record.allgemein = {
        gemeinde: legacy.gemeinde || '', strasse: legacy.strasse || '', nummer: legacy.nummer || '',
        parzelle: legacy.parzelle || '', aufnahmedatum: legacy.aufnahmedatum || '', visum: legacy.visum || '', notiz: legacy.notiz || ''
    };
    record.deckel = {
        form: legacy.deckel_form || '', durchmesser: legacy.deckel_dm || '', material: legacy.deckel_material || '',
        verschluss: legacy.deckel_verschluss || '', oberflaechenzulauf: legacy.deckel_oberflaechenzulauf || '',
        zugaenglichkeit: legacy.deckel_zugaenglichkeit || '', baujahr: legacy.deckel_baujahr || ''
    };
    record.schacht = {
        typ: legacy.schacht_typ || '', medium: legacy.schacht_medium || '', material: legacy.schacht_material || '',
        dimension: legacy.schacht_dim || '', sohle: legacy.schacht_sohle || '', einstieg: legacy.schacht_einstieg || '',
        einstieghilfe: legacy.schacht_einstieghilfe || '', eigentuemer: legacy.schacht_eigentuemer || '',
        baujahr: legacy.schacht_baujahr || '', zustand: legacy.zustand || ''
    };
    record.leitungen = numberLines((legacy.leitungen || []).map((line, index) => ({
        id: createId(), nr: line.nr || String(index + 1), richtung: line.ltg_richtung || line.richtung || '',
        tiefe: line.tiefe || '', profil: line.ltg_profil || line.profil || '', material: line.rmat || line.material || '',
        nennweite: line.rdm || line.nennweite || '', funktion: line.ltg_funktion || line.funktion || '',
        art: line.ltg_art || line.art || '', betrieb: line.ltg_betrieb || line.betrieb || '',
        hydraulik: line.ltg_hydraulik || line.hydraulik || '', notiz: line.lnotiz || line.notiz || ''
    })));
    record.zustandspruefung = { gruppen: legacy.zustandsliste || {}, schadenstufe: legacy.schadenstufe || '' };
    record.skizze = {
        strokes: Array.isArray(legacy.skizze_strokes) ? legacy.skizze_strokes : [],
        grid: legacy.skizze_modus !== 'skizze', image: dataUrlToBlob(legacy.skizze), description: legacy.skizze_beschreibung || ''
    };
    record.fotos = (legacy.fotos || []).map((photo, index) => {
        const blob = dataUrlToBlob(photo);
        return blob ? { id: createId(), name: `foto_${index + 1}`, type: blob.type, order: index, blob } : null;
    }).filter(Boolean);
    record.createdAt = legacy.erstellt_am || record.createdAt;
    record.updatedAt = legacy.geaendert_am || record.updatedAt;
    return record;
}
