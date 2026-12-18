// Gemeinsame Hilfsmittel für die Browsertests. Ergebnisse landen in #results und,
// sofern ein Runner lauscht, zusätzlich als Textprotokoll unter /tests/result.
const protocol = [];
let finished = false;

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function line(ok, text) {
    const item = document.createElement('li');
    item.className = ok ? 'pass' : 'fail';
    item.textContent = text;
    document.querySelector('#results').appendChild(item);
}

function report(ok, name) {
    line(ok, `${ok ? 'Bestanden' : 'Fehlgeschlagen'}: ${name}`);
    protocol.push(`${ok ? 'OK  ' : 'FEHLER '} ${name}`);
}

export async function until(condition, label, tries = 100) {
    for (let index = 0; index < tries; index += 1) {
        try { if (await condition()) return true; } catch { /* Zustand noch nicht bereit */ }
        await wait(100);
    }
    throw new Error(`Zeitüberschreitung: ${typeof label === 'function' ? label() : label}`);
}

export async function test(name, operation) {
    try { await operation(); report(true, name); }
    catch (error) { report(false, `${name} – ${error?.message || error}`); }
}

export function finish() {
    if (finished) return;
    finished = true;
    const failed = protocol.filter(entry => entry.startsWith('FEHLER')).length;
    // Die Zusammenfassung ist keine eigene Prüfung: der Runner zählt FEHLER-Zeilen.
    const summary = `Durchlauf beendet: ${protocol.length} Prüfungen, ${failed} Fehler`;
    line(failed === 0, summary);
    protocol.push(`ENDE  ${summary}`);
    if (window.top === window) {
        try { navigator.sendBeacon('/tests/result', protocol.join('\n')); } catch { /* ohne Runner nicht nötig */ }
    }
}

// Meldet Laufzeitfehler eines Fensters als fehlgeschlagene Prüfung – für die Testseite selbst
// (mit andFinish: ein Fehler ausserhalb von test() beendet den Lauf, sonst wartet der Runner
// vergeblich) und für die App im Testrahmen.
export function watchErrors(target = window, { andFinish = false } = {}) {
    const fail = (prefix, detail) => { report(false, `${prefix}: ${detail}`); if (andFinish) finish(); };
    target.addEventListener('error', event => fail('Laufzeitfehler', event.message));
    target.addEventListener('unhandledrejection', event => fail('Unbehandelte Rejection', event.reason?.message || event.reason));
}

watchErrors(window, { andFinish: true });
