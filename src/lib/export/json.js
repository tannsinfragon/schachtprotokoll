import { APP_VERSION, SCHEMA_VERSION } from '../config.js';
import { projectForExport } from '../backup/format.js';
import { arrayBufferToBase64 } from './format.js';

// Jeder volle Block enthält ganze Base64-Dreiergruppen. Nur der letzte Block erhält Padding.
async function* mediaJson(blob) {
  if (!blob) { yield "null"; return; }
  yield JSON.stringify(`data:${blob.type || "application/octet-stream"};base64,`).slice(0, -1);
  const blockSize = 3 * 256 * 1024;
  for (let offset = 0; offset < blob.size; offset += blockSize) {
    const bytes = new Uint8Array(await blob.slice(offset, offset + blockSize).arrayBuffer());
    yield 'toBase64' in bytes && typeof bytes.toBase64 === 'function'
      ? bytes.toBase64() : arrayBufferToBase64(bytes.buffer);
  }
  yield '"';
}

function objectStart(fields) {
  const json = JSON.stringify(fields);
  return json === "{}" ? "{" : json.slice(0, -1) + ",";
}

async function* projectJsonParts(project, records, includeMedia) {
  yield objectStart({
    app: "schachtprotokoll-next", app_version: APP_VERSION, schema_version: SCHEMA_VERSION,
    exported_at: new Date().toISOString(), projects: project ? [projectForExport(project)] : [],
  }) + '"records":[';
  let first = true;
  for await (const record of records) {
    if (!first) yield ",";
    first = false;
    const { deletedAt, skizze, fotos, _recordRevision, ...fields } = record;
    yield objectStart(fields);
    if (skizze) {
      const { image, ...drawing } = skizze;
      yield '"skizze":' + objectStart(drawing) + '"image":';
      yield* mediaJson(includeMedia && image);
      yield "},";
    } else if (skizze === null) yield '"skizze":null,';
    yield '"fotos":[';
    let separator = "";
    for (const photo of fotos || []) {
      const { blob, data, ...metadata } = photo;
      if (!metadata.type && blob?.type) metadata.type = blob.type;
      if (includeMedia) {
        yield separator + objectStart(metadata) + '"data":';
        yield* mediaJson(blob);
        yield "}";
      } else yield separator + JSON.stringify(metadata);
      separator = ",";
    }
    yield "]}";
  }
  yield "]}";
}

function projectJsonStream(project, records, includeMedia) {
  const parts = projectJsonParts(project, records, includeMedia);
  const encoder = new TextEncoder();
  return new ReadableStream({
    async pull(controller) {
      const part = await parts.next();
      if (part.done) controller.close();
      else controller.enqueue(encoder.encode(part.value));
    },
    async cancel() { await parts.return(); },
  });
}

export function jsonBlob(project, records, includeMedia = true) {
  return new Response(projectJsonStream(project, records, includeMedia), {
    headers: { "Content-Type": "application/json" },
  }).blob();
}
