// Der Service Worker hält die lokalen UMD-Dateien bereit. Erst beim Export ausführen.
const pdf = './assets/vendor/jspdf.umd.min.js';
const tables = './assets/vendor/jspdf.plugin.autotable.min.js';
const excel = './assets/vendor/xlsx.full.min.js';
export const exportScripts = [pdf, tables, excel];
const pending = new Map();

function loadScript(src, ready) {
    if (ready()) return Promise.resolve();
    if (pending.has(src)) return pending.get(src);
    const loading = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        const failed = () => {
            script.remove();
            reject(new Error(`Exportbibliothek konnte nicht geladen werden: ${src}`));
        };
        script.src = src;
        script.onload = () => ready() ? resolve() : failed();
        script.onerror = failed;
        document.head.append(script);
    }).finally(() => pending.delete(src));
    pending.set(src, loading);
    return loading;
}

export async function loadPdf() {
    await loadScript(pdf, () => window.jspdf?.jsPDF);
    await loadScript(tables, () => window.jspdf.jsPDF.API.autoTable);
    return window.jspdf.jsPDF;
}

export async function loadExcel() {
    await loadScript(excel, () => window.XLSX?.utils);
    return window.XLSX;
}
