import { APP_VERSION } from '../config.js';
import { registerPdfFonts, cachedAsset, loadPdfLogos, renderRecord, addFooters } from './pdf-layout.js';
import { loadPdf } from './libraries.js';

export async function pdfBlob(project, records) {
  const jsPDF = await loadPdf();
  const doc = new jsPDF({
    unit: "mm",
    format: "a4",
    compress: true,
  });
  doc.setProperties({
    title: "Schachtprotokoll Abwasser",
    creator: `Schachtprotokoll Next ${APP_VERSION}`,
  });
  try {
    await registerPdfFonts(doc);
    doc.__pdfFonts = true;
  } catch (error) {
    console.warn(
      "BKW-Favorit-Schriften für PDF nicht verfügbar, verwende Standardschrift.",
      error,
    );
  }
  const logos = await cachedAsset("pdf-logos", loadPdfLogos).catch(() => null);
  for (let index = 0; index < records.length; index++)
    await renderRecord(doc, project, records[index], index === 0, logos);
  addFooters(doc);
  return doc.output("blob");
}
