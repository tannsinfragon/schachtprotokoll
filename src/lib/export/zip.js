import { ZipWriter, BlobWriter } from '../backup/generated/vendor.js';
import { checkAbort, MAX_ARCHIVE_FILES } from '../backup/constants.js';
import { DELIVERY_FORMAT, DELIVERY_VERSION } from '../backup/delivery.js';
import { jsonBytes, packRecord, projectForExport } from '../backup/format.js';
import { APP_VERSION, SCHEMA_VERSION } from '../config.js';
import { mediaExtension, uniqueShaftFolder, archiveSegment, safeFilename, recordFilename, uniqueArchiveName } from './filenames.js';
import { workbookRows } from './excel.js';
import { pdfBlob } from './pdf.js';

// ZIP-Header und kleine Datenblöcke zusammen schreiben. Gerade bei Dateizielen
// verursacht jeder einzelne write()-Aufruf einen eigenen asynchronen Dateizugriff.
function bufferedZipOutput(destination) {
  const blockSize = 2 * 1024 * 1024;
  let buffer = new Uint8Array(blockSize);
  let used = 0, first = true;
  return new WritableStream({
    async write(bytes) {
      if (first) { first = false; await destination.write(bytes); return; }
      let offset = 0;
      while (offset < bytes.length) {
        const count = Math.min(buffer.length - used, bytes.length - offset);
        buffer.set(bytes.subarray(offset, offset + count), used);
        offset += count;
        used += count;
        if (used === blockSize) {
          await destination.write(buffer);
          buffer = new Uint8Array(blockSize);
          used = 0;
        }
      }
    },
    async close() { if (used) await destination.write(buffer.subarray(0, used)); }
  });
}

// Das Dateiziel bleibt bis zum ausdrücklichen Speichern oder Verwerfen beim Aufrufer.
export async function writeCompleteZip(project, records, writable, options = {}) {
  const destination = writable.getWriter();
  try {
    await writeProjectEntries(project, records, bufferedZipOutput(destination), options);
  } finally { destination.releaseLock(); }
}

async function writeProjectEntries(project, records, writable, { signal, onRecord, single = false }) {
  const zip = new ZipWriter(writable, { level: 0, bufferedWrite: false, useWebWorkers: false });
  const manifest = [], ids = [], used = new Set();
  const rows = single ? null : workbookRows(project);
  const exportedProject = projectForExport(project);
  const createdAt = new Date().toISOString();
  const root = `Projekt_${archiveSegment([project?.nummer, project?.name].filter(Boolean).join("_"), "ohne_Namen")}`;
  async function add(path, source, type, recordId) {
    checkAbort(signal);
    // Der Importer zählt Dateien einschliesslich des Manifests, ohne Verzeichnisse.
    if (manifest.length + 2 > MAX_ARCHIVE_FILES) throw new Error("Das Komplett-ZIP überschreitet die Importgrenze von 50'000 Dateien.");
    const blob = source instanceof Blob;
    await zip.add(path, blob ? source.stream() : source, { signal, uncompressedSize: blob ? source.size : undefined });
    manifest.push({ path, type, recordId, size: blob ? source.size : undefined });
  }
  for await (const record of records) {
    checkAbort(signal);
    const shaft = uniqueShaftFolder(record, used);
    const folder = root + "/" + shaft;
    if (single && ids.length) throw new Error("Das Einzel-ZIP unterstützt genau einen Schacht.");
    rows?.add(record, shaft);
    const { envelope, media } = packRecord(record);
    const fileRefs = media.map(({ path, blob, ...ref }) => ({
      ...ref,
      path: ref.kind === "photo"
        ? `Bilder_Skizze/foto_${String(ref.index + 1).padStart(2, "0")}.${mediaExtension(record.fotos[ref.index])}`
        : `Bilder_Skizze/skizze.${mediaExtension({ blob })}`,
      blob
    }));
    const payload = {
      app: "schachtprotokoll-next", app_version: APP_VERSION, schema_version: SCHEMA_VERSION, exported_at: createdAt,
      format: DELIVERY_FORMAT, formatVersion: DELIVERY_VERSION, projects: [exportedProject],
      records: [envelope.data], media: fileRefs.map(({ blob, ...ref }) => ref)
    };
    await zip.add(folder + "/Bilder_Skizze/", undefined, { directory: true, signal });
    await add(folder + "/schacht.json", new Blob([jsonBytes(payload)]), "json", record.id);
    if (!single) {
      checkAbort(signal);
      await add(folder + "/" + shaft + ".pdf", await pdfBlob(project, [record]), "pdf", record.id);
    }
    for (const ref of fileRefs) {
      await add(folder + "/" + ref.path, ref.blob, ref.kind === "photo" ? "foto" : "skizze", record.id);
    }
    ids.push(record.id);
    onRecord?.(ids.length);
    checkAbort(signal);
  }
  checkAbort(signal);
  if (rows) await add(root + "/uebersicht.xlsx", await rows.finish(), "excel");
  const index = { format: DELIVERY_FORMAT, formatVersion: DELIVERY_VERSION, createdAt, project: exportedProject, records: ids, files: manifest };
  await zip.add(root + "/manifest.json", new Blob([JSON.stringify(index)]).stream(), { signal });
  checkAbort(signal);
  await zip.close();
}

export async function completeZipBlob(project, records, options) {
  const output = new BlobWriter("application/zip");
  try {
    await writeCompleteZip(project, records, output.writable, options);
    await output.writable.close();
    return await output.getData();
  } catch (error) {
    await output.writable.abort(error).catch(() => {});
    throw error;
  }
}

export async function separatePdfZipBlob(project, records) {
  const output = new BlobWriter("application/zip");
  const zip = new ZipWriter(output, { level: 0, useWebWorkers: false, bufferedWrite: false });
  const used = new Set();
  const projectFolder = safeFilename(
    [project?.nummer, project?.name].filter(Boolean).join("_"),
  );
  try {
    for await (const record of records) {
      const base = recordFilename(record, "pdf", project).slice(0, -4);
      const name = uniqueArchiveName(base, ".pdf", used);
      const pdf = await pdfBlob(project, [record]);
      await zip.add(`${projectFolder}/${name}`, pdf.stream(), { uncompressedSize: pdf.size });
    }
    return await zip.close();
  } catch (error) {
    await output.writable.abort(error).catch(() => {});
    throw error;
  }
}
