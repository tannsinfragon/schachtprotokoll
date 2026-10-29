// PDF-Vorschau ohne eingebauten PDF-Betrachter. Chrome auf Android zeigt ein PDF im iframe nicht an
// (navigator.pdfViewerEnabled === false); pdf.js rendert die Seiten deshalb als Canvas.
// Das Modul wird erst bei Bedarf geladen und liegt als eigener Chunk im Offline-Cache.
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/build/pdf.min.mjs';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

export async function renderPdfPages(blob, container) {
    container.replaceChildren();
    const pdf = await getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
    try {
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const width = container.clientWidth - 2;
        for (let number = 1; number <= pdf.numPages; number++) {
            const page = await pdf.getPage(number);
            const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width * ratio });
            const canvas = document.createElement('canvas');
            canvas.width = Math.floor(viewport.width);
            canvas.height = Math.floor(viewport.height);
            canvas.setAttribute('aria-label', `Seite ${number} von ${pdf.numPages}`);
            container.append(canvas);
            await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
        }
    } finally { await pdf.destroy(); }
}
