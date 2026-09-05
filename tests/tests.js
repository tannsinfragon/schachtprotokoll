import {
    legacyPayloadRecords, migrateLegacyRecord, newProject, newRecord, nextShaftNumber,
    validationHints, validationHintsProject
} from '../js/model.js';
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
    const record = newRecord({ projectId: 'projekt-1' });
    equal(record.status, STATUS.NEW);
    equal(record.enabledSections, SECTION_DEFAULTS);
    equal(record.projectId, 'projekt-1');
});

test('Nächste rein numerische Nummer bleibt auf das Projekt beschränkt', () => {
    const records = [
        newRecord({ projectId: 'projekt-1', nummer: '007' }), newRecord({ projectId: 'projekt-1', nummer: '010' }),
        newRecord({ projectId: 'projekt-1', nummer: 'A-11' }), newRecord({ projectId: 'projekt-2', nummer: '099' })
    ];
    equal(nextShaftNumber(records, 'projekt-1'), '011');
});

test('Doppelte Nummer erzeugt nur innerhalb des Projekts einen Hinweis', () => {
    const first = newRecord({ projectId: 'projekt-1', nummer: '12' });
    const second = newRecord({ projectId: 'projekt-1', nummer: '12' });
    const other = newRecord({ projectId: 'projekt-2', nummer: '12' });
    if (!validationHints(second, [first, second]).some(hint => hint.text.includes('bereits vorhanden'))) throw new Error('Dublettenhinweis fehlt.');
    if (validationHints(other, [first, other]).some(hint => hint.text.includes('bereits vorhanden'))) throw new Error('Projektübergreifende Nummer wurde fälschlich beanstandet.');
});

test('Projektvalidierung prüft Name, Nummer und Datumsbereich', () => {
    const existing = newProject({ name: 'Werk 1', nummer: 'P-10' });
    const invalid = newProject({ name: '', nummer: 'P-10', startdatum: '2026-05-10', enddatum: '2026-05-01' });
    const hints = validationHintsProject(invalid, [existing]);
    if (!hints.some(hint => hint.field === 'name') || !hints.some(hint => hint.field === 'nummer') || !hints.some(hint => hint.field === 'enddatum')) throw new Error('Projektprüfung ist unvollständig.');
});

test('Altimport verwirft Lagewerte und setzt In Bearbeitung', () => {
    const legacy = migrateLegacyRecord({ gemeinde: 'Bern', nummer: '8', koordinaten_e: '2600000', koordinaten_n: '1200000', koordinaten_z: '500' }, { projectId: 'projekt-1' });
    equal(legacy.status, STATUS.EDITING);
    equal(legacy.projectId, 'projekt-1');
    if (JSON.stringify(legacy).includes('2600000') || JSON.stringify(legacy).includes('1200000')) throw new Error('Lagewerte wurden übernommen.');
});

test('Legacy-Payload bis Schema-Version 3 wird erkannt', () => {
    equal(legacyPayloadRecords({ schema_version: 3, records: [{ nummer: '1' }] }).length, 1);
});
