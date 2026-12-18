import { measureRecords } from '../record-measure.js';
import { wifiRun } from './database.js';
import { medians } from './summary.js';

const form = document.querySelector('form');
const device = document.querySelector('#device');
const status = document.querySelector('#status');
const bar = document.querySelector('progress');
const retry = document.querySelector('#retry');
const download = document.querySelector('#download');
document.querySelector('#destination').textContent = __SAVE_ON_TABLET__
    ? 'Den Bericht mit Geräteangaben und Messwerten nach dem Test als Datei speichern. Keine automatische Übertragung.'
    : 'An den PC gehen nur Messwerte und Geräteangaben. Die HTTP-Verbindung ist unverschlüsselt.';
const ipad = /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
device.value = ipad ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : '';
let report;

function offerDownload() {
    if (!download.href) {
        const json = new Blob([JSON.stringify(report, null, 2) + '\n'], { type: 'application/json' });
        download.href = URL.createObjectURL(json);
        download.download = report.runId + '.json';
    }
    download.hidden = false;
}

async function send() {
    retry.hidden = true;
    status.textContent = 'Messwerte werden an den PC übertragen.';
    try {
        const response = await fetch('./report', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(report), signal: AbortSignal.timeout(15000), redirect: 'error'
        });
        if (response.status !== 204) throw new Error('HTTP ' + response.status);
        status.textContent = '15 Messungen auf dem PC gespeichert.';
        download.hidden = true;
    } catch (error) {
        status.textContent = 'Speicherung nicht bestätigt. Verbindung zum PC prüfen. Seite offen lassen. ' + error.message;
        retry.hidden = false;
        offerDownload();
    }
}

form.addEventListener('submit', async event => {
    event.preventDefault();
    if (form.hidden) return;
    const label = device.value.trim();
    if (!label) { device.focus(); return; }
    form.hidden = true;
    const hint = document.querySelector('#hint');
    bar.hidden = hint.hidden = false;
    status.textContent = 'Testfotos werden erzeugt.';
    let interrupted = false;
    const detectInterruption = () => { if (document.hidden) interrupted = true; };
    document.addEventListener('visibilitychange', detectInterruption);
    try {
        const measurement = await measureRecords('device', {
            wifiRun,
            progress(done, run, photos) {
                if (interrupted) throw new Error('Seite war im Hintergrund. Messung wiederholen.');
                bar.value = done;
                status.textContent = (run ? 'Messung ' + (done + 1) + ' von 15' : 'Aufwärmen') + ' · ' + photos + ' Fotos';
            }
        });
        if (interrupted) throw new Error('Seite war im Hintergrund. Messung wiederholen.');
        report = { runId: wifiRun, label, ...measurement };
        bar.value = 15;
        for (const row of medians(report)) {
            const tr = document.querySelector('tbody').insertRow();
            for (const ms of [row.photos, row.open, row.write, row.saved]) {
                tr.insertCell().textContent = ms.toLocaleString('de-CH');
            }
        }
        document.querySelector('table').hidden = false;
    } catch (error) {
        status.textContent = 'Abgebrochen. ' + error.message + ' Zum Neustart die Seite neu laden.';
        return;
    } finally {
        document.removeEventListener('visibilitychange', detectInterruption);
        hint.hidden = bar.hidden = true;
    }
    if (__SAVE_ON_TABLET__) {
        status.textContent = '15 Messungen abgeschlossen. Bericht vor dem Schliessen speichern.';
        offerDownload();
    } else await send();
});
retry.addEventListener('click', send);
form.querySelector('button').disabled = false;
status.textContent = '';
