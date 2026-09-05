// Gemeinsame Hilfsmittel für die Browsertests. Ergebnisse landen in #results und,
// sofern ein Runner lauscht, zusätzlich als Textprotokoll unter /tests/result.
const protocol = [];

export const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export function report(ok, name) {
    const item = document.createElement('li');
    item.className = ok ? 'pass' : 'fail';
    item.textContent = `${ok ? 'Bestanden' : 'Fehlgeschlagen'}: ${name}`;
    document.querySelector('#results').appendChild(item);
    protocol.push(`${ok ? 'OK  ' : 'FEHLER '} ${name}`);
}

export function section(title) {
    const item = document.createElement('h2');
    item.textContent = title;
    document.querySelector('#results').appendChild(item);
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
    const failed = protocol.filter(line => line.startsWith('FEHLER')).length;
    report(failed === 0, `Durchlauf beendet: ${protocol.length} Prüfungen, ${failed} Fehler`);
    try { navigator.sendBeacon('/tests/result', protocol.join('\n')); } catch { /* ohne Runner nicht nötig */ }
}
