import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { comparison, loadReports, saveReport } from './reports.mjs';

const directory = fileURLToPath(new URL('../results/devices/', import.meta.url));
const reports = await loadReports(directory);
for (const file of process.argv.slice(2)) {
    try {
        if ((await stat(file)).size > 16384) throw new Error('Datei zu gross.');
        const report = JSON.parse(await readFile(file, 'utf8'));
        const status = await saveReport(directory, report);
        if (status === 201) reports.unshift(report);
        if (status === 400) throw new Error('Kein vollständiger Gerätetest.');
        if (status === 409) throw new Error('Ein anderer Bericht mit dieser Laufkennung existiert bereits.');
    } catch (error) {
        console.error(file, error.message);
        process.exitCode = 1;
    }
}
if (reports.length) console.table(comparison(reports));
else console.log('Keine Messberichte vorhanden. JSON-Dateien mit npm run test:compare -- "Pfad" einlesen.');
