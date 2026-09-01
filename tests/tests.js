import { legacyPayloadRecords, migrateLegacyRecord, newRecord, nextShaftNumber, validationHints } from '../js/model.js';
import { SECTION_DEFAULTS, STATUS } from '../js/config.js';

const results = document.querySelector('#results');
function test(name, operation) {
    const item = document.createElement('li');
    try { operation(); item.className = 'pass'; item.textContent = `Bestanden: ${name}`; }
    catch (error) { item.className = 'fail'; item.innerHTML = `Fehlgeschlagen: ${name}<pre>${error.stack || error}</pre>`; }
    results.appendChild(item);
}
function equal(actual, expected) { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Erwartet ${JSON.stringify(expected)}, erhalten ${JSON.stringify(actual)}`); }

test('Neuer Schacht startet mit Status Neu und allen Bereichen', () => {
    const record = newRecord();
    equal(record.status, STATUS.NEW);
    equal(record.enabledSections, SECTION_DEFAULTS);
});

test('Nächste rein numerische Nummer behält führende Nullen', () => {
    const records = [newRecord({ nummer: '007' }), newRecord({ nummer: '010' }), newRecord({ nummer: 'A-11' })];
    equal(nextShaftNumber(records), '011');
});

test('Doppelte Nummer erzeugt nur einen Hinweis', () => {
    const first = newRecord({ nummer: '12' });
    const second = newRecord({ nummer: '12' });
    if (!validationHints(second, [first, second]).some(hint => hint.text.includes('bereits vorhanden'))) throw new Error('Dublettenhinweis fehlt.');
});

test('Altimport verwirft Lagewerte und setzt In Bearbeitung', () => {
    const legacy = migrateLegacyRecord({ gemeinde: 'Bern', nummer: '8', koordinaten_e: '2600000', koordinaten_n: '1200000', koordinaten_z: '500' });
    equal(legacy.status, STATUS.EDITING);
    if (JSON.stringify(legacy).includes('2600000') || JSON.stringify(legacy).includes('1200000')) throw new Error('Lagewerte wurden übernommen.');
});

test('Legacy-Payload bis Schema-Version 3 wird erkannt', () => {
    equal(legacyPayloadRecords({ schema_version: 3, records: [{ nummer: '1' }] }).length, 1);
});

