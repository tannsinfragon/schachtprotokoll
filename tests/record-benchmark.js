import { measureRecords } from './record-measure.js';

const profile = new URLSearchParams(location.search).get('profile');
const result = document.querySelector('#result');

try {
    const report = await measureRecords(profile);
    const saved = await fetch('/tests/benchmark', { method: 'POST', body: JSON.stringify(report) });
    if (!saved.ok) throw new Error('Der Messserver konnte den Bericht nicht speichern.');
    const lines = ['15 Messungen mit bestätigtem Autosave, Mediane in Millisekunden'];
    for (const photos of [0, 5, 40]) {
        const samples = report.samples.filter(sample => sample.photos === photos);
        const median = key => samples.map(sample => sample[key]).sort((a, b) => a - b)[Math.floor(samples.length / 2)];
        lines.push(photos + ' Fotos, Öffnen ' + median('openMs') + ', Eingabe verarbeiten ' + median('inputHandlerMs') +
            ', Eingabe bis gespeichert ' + median('inputToSavedMs') + ', Schacht schreiben ' + median('recordWriteMs'));
    }
    result.textContent = lines.join('\n');
    navigator.sendBeacon('/tests/result', 'OK  ' + profile + '\n' + result.textContent);
} catch (error) {
    result.textContent = error.stack || error.message;
    if (window.top === window) navigator.sendBeacon('/tests/result', 'FEHLER ' + result.textContent);
}
