import { ZUSTAND_GRUPPEN, OPTION_LABELS } from '../config.js';
import { mediaExtension, uniqueShaftFolder } from './filenames.js';
import { loadExcel } from './libraries.js';

function exportRecordId(project, record) {
  const projectNumber = String(project?.nummer ?? "").trim();
  const shaftNumber = String(record?.allgemein?.nummer ?? "").trim();
  return projectNumber && shaftNumber ? `${projectNumber}_${shaftNumber}` : "";
}

function excelRow(
  project = {},
  record = {},
  recordId = "",
) {
  const a = record.allgemein || {},
    d = record.deckel || {},
    s = record.schacht || {};
  const check = record.zustandspruefung || {};
  const row = {
    RecordID: recordId,
    "RecordID-Hinweis": "",
    "Projekt-ID": record.projectId,
    Projekt: project?.name,
    Projektnummer: String(project?.nummer ?? ""),
    Auftraggeber: project?.auftraggeber,
    Gemeinde: a.gemeinde,
    Strasse: a.strasse,
    Parzelle: a.parzelle,
    Visum: a.visum,
    Aufnahmedatum: a.aufnahmedatum,
    "Erstellt am": record.createdAt,
    "Letzte Änderung": record.updatedAt,
    "Schacht-Nummer": String(a.nummer ?? ""),
    "Schacht-ID": record.id,
    Leitungen: record.leitungen?.length || 0,
    Fotos: record.fotos?.length || 0,
    Zustand: s.zustand,
    Bemerkungen: a.notiz,
    "Deckel Form": d.form,
    "Deckel Durchmesser (mm)": d.durchmesser,
    "Deckel Material": d.material,
    "Deckel Verschluss": d.verschluss,
    "Deckel Oberflächenzulauf": d.oberflaechenzulauf,
    "Deckel Zugänglichkeit": d.zugaenglichkeit,
    "Deckel Baujahr": d.baujahr,
    "Schacht Typ": s.typ,
    "Schacht Medium": s.medium,
    "Schacht Material": s.material,
    "Schacht Dimension": s.dimension,
    "Schacht Sohle D- (cm)": numericMeasurement(s.sohle),
    "Schacht Einstieg": s.einstieg,
    "Schacht Einstieghilfe": s.einstieghilfe,
    "Schacht Eigentümer": s.eigentuemer,
    "Schacht Baujahr": s.baujahr,
    Schadenstufe: check.schadenstufe,
  };
  for (const [key, label] of ZUSTAND_GRUPPEN) {
    const selections = check.gruppen?.[key];
    row[`Prüfung ${label}`] = Array.isArray(selections)
      ? selections.map((item) => OPTION_LABELS[item] || item).join(", ")
      : "";
  }
  return row;
}

function numericMeasurement(value) {
  if (typeof value !== "string") return value;
  const text = value.trim();
  if (!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(text)) return value;
  const number = Number(text.replace(",", "."));
  return Number.isFinite(number) ? number : value;
}

function excelLineRow(record = {}, line = {}, recordId = "") {
  return {
    RecordID: recordId,
    "Schacht-ID": record.id,
    "Schacht-Nummer": String(record.allgemein?.nummer ?? ""),
    "Leitung-ID": line.id,
    Leitungsnummer: line.nr,
    Richtung: line.richtung,
    "D- Tiefe (cm)": numericMeasurement(line.tiefe),
    Profil: line.profil,
    Material: line.material,
    "Nennweite (mm)": numericMeasurement(line.nennweite),
    Funktion: line.funktion,
    Art: line.art,
    Betrieb: line.betrieb,
    Hydraulik: line.hydraulik,
    Notiz: line.notiz,
  };
}

// Excel begrenzt Zelltexte auf 32767 Zeichen.
function excelCell(item) {
  if (item == null) return "";
  if (typeof item === "number")
    return Number.isFinite(item) ? item : String(item);
  if (typeof item === "boolean") return item;
  const text = typeof item === "string" ? item : JSON.stringify(item);
  const marker = " \u2026 [wegen Excel-Zellgrenze gek\u00FCrzt]";
  if (text.length <= 32767) return text;
  let end = 32767 - marker.length;
  if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--;
  return text.slice(0, end) + marker;
}

function appendExcelSheet(workbook, name, rows, headers) {
  if (rows.length > 1048575)
    throw new Error(
      `Das Tabellenblatt «${name}» enthält mehr Zeilen als Excel unterstützt.`,
    );
  const values = rows.map((row) =>
    Object.fromEntries(
      headers.map((header) => [header, excelCell(row[header])]),
    ),
  );
  const sheet = window.XLSX.utils.json_to_sheet(values, { header: headers });
  sheet["!cols"] = headers.map((header) => ({
    wch: Math.min(45, Math.max(14, header.length + 2)),
  }));
  if (rows.length) sheet["!autofilter"] = { ref: sheet["!ref"] };
  window.XLSX.utils.book_append_sheet(workbook, sheet, name);
}

export function workbookRows(project) {
  const shafts = [], identifierCounts = new Map();
  const groups = new Map(ZUSTAND_GRUPPEN.map(([key, label]) => [key, label]));
  const lines = [],
    conditions = [],
    photos = [];
  function add(record, folder) {
    const id = exportRecordId(project, record);
    if (id) {
      const key = id.toLocaleLowerCase("de-CH");
      identifierCounts.set(key, (identifierCounts.get(key) || 0) + 1);
    }
    shafts.push(excelRow(project, record, id));
    const shaft = {
      RecordID: id,
      "Schacht-ID": record.id,
      "Schacht-Nummer": String(record.allgemein?.nummer ?? ""),
    };
    (record.leitungen || []).forEach((line) =>
      lines.push(excelLineRow(record, line, id)),
    );
    for (const [key, values] of Object.entries(
      record.zustandspruefung?.gruppen || {},
    )) {
      if (!Array.isArray(values)) continue;
      values.forEach((item, index) =>
        conditions.push({
          ...shaft,
          Gruppe: groups.get(key) || key,
          "Gruppen-Code": key,
          Position: index + 1,
          Auswahl: OPTION_LABELS[item] || item,
          "Auswahl-Code": item,
        }),
      );
    }
    (record.fotos || []).forEach((photo, index) =>
      photos.push({
        ...shaft,
        Position: index + 1,
        "Foto-ID": photo.id,
        Originalname: photo.name,
        Dateityp: photo.type || photo.blob?.type,
        Reihenfolge: photo.order,
        "Grösse (Bytes)": photo.blob?.size,
        "Pfad im Komplett-ZIP": `${folder}/Bilder_Skizze/foto_${String(index + 1).padStart(2, "0")}.${mediaExtension(photo)}`,
      }),
    );
  }

  async function finish() {
    await loadExcel();
    const workbook = window.XLSX.utils.book_new();
    for (const row of shafts) {
      const missingProject = !String(project?.nummer ?? "").trim();
      const missingShaft = !String(row["Schacht-Nummer"] ?? "").trim();
      if (missingProject && missingShaft) row["RecordID-Hinweis"] = "Projektnummer und Schachtnummer fehlen";
      else if (missingProject) row["RecordID-Hinweis"] = "Projektnummer fehlt";
      else if (missingShaft) row["RecordID-Hinweis"] = "Schachtnummer fehlt";
      else if (identifierCounts.get(row.RecordID.toLocaleLowerCase("de-CH")) > 1) row["RecordID-Hinweis"] = "Im Export mehrfach vorhanden";
    }
    appendExcelSheet(workbook, "Schächte", shafts, Object.keys(excelRow()));
    appendExcelSheet(workbook, "Leitungen", lines, Object.keys(excelLineRow()));
    appendExcelSheet(workbook, "Zustand", conditions, [
      "RecordID",
      "Schacht-ID",
      "Schacht-Nummer",
      "Gruppe",
      "Auswahl",
    ]);
    appendExcelSheet(workbook, "Fotos", photos, [
      "RecordID",
      "Schacht-ID",
      "Schacht-Nummer",
      "Foto-ID",
      "Originalname",
      "Pfad im Komplett-ZIP",
    ]);
    const data = window.XLSX.write(workbook, {
      type: "array",
      bookType: "xlsx",
      compression: true,
    });
    return new Blob([data], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  }
  return { add, finish };
}

export async function xlsxBlob(project, records) {
  const rows = workbookRows(project);
  const used = new Set();
  for await (const record of records) rows.add(record, uniqueShaftFolder(record, used));
  return rows.finish();
}
