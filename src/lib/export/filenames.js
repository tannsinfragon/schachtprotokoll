export function safeFilename(value) {
  return (
    String(value || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9._-]+/g, "_")
      .replace(/^_+|_+$/g, "") || "ohne_angabe"
  );
}

export function recordFilename(record, extension = "pdf", project = null) {
  const data = record.allgemein || {};
  return (
    [
      project?.nummer,
      project?.name,
      data.gemeinde,
      data.strasse,
      data.nummer,
      data.aufnahmedatum,
    ]
      .map(safeFilename)
      .filter(Boolean)
      .join("_") + `.${extension}`
  );
}

export function projectFilename(project, suffix, extension) {
  const prefix =
    [project?.nummer, project?.name]
      .filter(Boolean)
      .map(safeFilename)
      .join("_") || "Projekt";
  return `${prefix}_${safeFilename(suffix)}.${extension}`;
}

export function mediaExtension(photo) {
  const type = String(photo.type || photo.blob?.type || "")
    .split(";")[0]
    .toLowerCase();
  const types = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/heic": "heic",
    "image/heif": "heif",
    "image/gif": "gif",
    "image/avif": "avif",
    "image/bmp": "bmp",
    "image/tiff": "tif",
    "image/svg+xml": "svg",
  };
  if (types[type]) return types[type];
  const extension = String(photo.name || "")
    .match(/\.([a-z0-9]{1,8})$/i)?.[1]
    ?.toLowerCase();
  if (
    [
      "jpg",
      "jpeg",
      "png",
      "webp",
      "heic",
      "heif",
      "gif",
      "avif",
      "bmp",
      "tif",
      "tiff",
      "svg",
    ].includes(extension)
  )
    return extension;
  return "bin";
}

export function archiveSegment(value, fallback) {
  const text = String(value || "").trim();
  return (
    (text
      ? safeFilename(text)
          .replace(/^\.+|\.+$/g, "")
          .slice(0, 180)
          .replace(/\.+$/g, "")
      : "") || fallback
  );
}

export function uniqueShaftFolder(record, used) {
  const number = archiveSegment(record.allgemein?.nummer, "ohne_Nummer");
  return uniqueArchiveName(`Schacht_${number}`, "", used);
}

export function uniqueArchiveName(base, extension, used) {
  let name = base + extension;
  let suffix = 2;
  while (used.has(name.toLowerCase())) name = `${base}_${suffix++}${extension}`;
  used.add(name.toLowerCase());
  return name;
}
