import {
    legacyPayloadRecords, migrateLegacyRecord, newProject, newRecord, normaliseRecord, numberLines,
    validationHints, validationHintsProject
} from '../src/lib/model.js';
import { SECTION_DEFAULTS } from '../src/lib/config.js';
import { finish, test } from './harness.js';

function equal(actual, expected) { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Erwartet ${JSON.stringify(expected)}, erhalten ${JSON.stringify(actual)}`); }

await test('Neuer Schacht startet mit allen Bereichen und ohne Status', () => {
    const record = newRecord({ projectId: 'projekt-1' });
    if ('status' in record) throw new Error('Neuer Schacht hat noch einen Status.');
    equal(record.enabledSections, SECTION_DEFAULTS);
    equal(record.projectId, 'projekt-1');
});

await test('Schacht-Nummer mit Buchstaben oder leer erzeugt keinen Hinweis', () => {
    const records = [newRecord({ projectId: 'projekt-1', nummer: 'K12a' }), newRecord({ projectId: 'projekt-1' })];
    equal(records[1].allgemein.nummer, '');
    if (records.some(record => validationHints(record, records).some(hint => hint.field === 'allgemein.nummer'))) throw new Error('Hinweis zur Schacht-Nummer trotz gültiger Eingabe.');
});

await test('Doppelte Nummer erzeugt nur innerhalb des Projekts einen Hinweis', () => {
    const first = newRecord({ projectId: 'projekt-1', nummer: '12' });
    const second = newRecord({ projectId: 'projekt-1', nummer: '12' });
    const other = newRecord({ projectId: 'projekt-2', nummer: '12' });
    if (!validationHints(second, [first, second]).some(hint => hint.text.includes('bereits vorhanden'))) throw new Error('Dublettenhinweis fehlt.');
    if (validationHints(other, [first, other]).some(hint => hint.text.includes('bereits vorhanden'))) throw new Error('Projektübergreifende Nummer wurde fälschlich beanstandet.');
});

await test('Projektvalidierung prüft Name, Nummer und Datumsbereich', () => {
    const existing = newProject({ name: 'Werk 1', nummer: 'P-10' });
    const invalid = newProject({ name: '', nummer: 'P-10', startdatum: '2026-05-10', enddatum: '2026-05-01' });
    const hints = validationHintsProject(invalid, [existing]);
    if (!hints.some(hint => hint.field === 'name') || !hints.some(hint => hint.field === 'nummer') || !hints.some(hint => hint.field === 'enddatum')) throw new Error('Projektprüfung ist unvollständig.');
});

await test('Gespeicherte Schächte verlieren ihren alten Status', () => {
    const record = normaliseRecord({ ...newRecord({ projectId: 'projekt-1' }), status: 'exportiert', lastExportedAt: '2026-01-01T00:00:00Z' });
    if ('status' in record || 'lastExportedAt' in record) throw new Error('Alter Status bleibt erhalten.');
});

await test('Altimport verwirft Lagewerte', () => {
    const legacy = migrateLegacyRecord({ gemeinde: 'Bern', nummer: '8', koordinaten_e: '2600000', koordinaten_n: '1200000', koordinaten_z: '500' }, { projectId: 'projekt-1' });
    if ('status' in legacy) throw new Error('Altimport setzt einen Status.');
    equal(legacy.projectId, 'projekt-1');
    if (JSON.stringify(legacy).includes('2600000') || JSON.stringify(legacy).includes('1200000')) throw new Error('Lagewerte wurden übernommen.');
});

await test('Leitungsnummern zählen je Richtung', () => {
    const lines = numberLines([{ richtung: 'Einlauf' }, { richtung: 'Auslauf' }, { richtung: '' }, { richtung: 'Einlauf' }, { richtung: 'Überlauf' }, { richtung: 'Auslauf' }]);
    equal(lines.map(line => line.nr), ['E1', 'A1', '', 'E2', 'Ü1', 'A2']);
    equal(migrateLegacyRecord({ leitungen: [{ nr: '1', ltg_richtung: 'Auslauf' }] }, { projectId: 'projekt-1' }).leitungen[0].nr, 'A1');
});

await test('Hinweise zu Fotos und Zustand nur für aktive Bereiche', () => {
    const record = newRecord({ projectId: 'projekt-1' });
    const fields = () => validationHints(record).map(hint => hint.field);
    if (!fields().includes('fotos.anzahl') || !fields().includes('zustand.gruppen')) throw new Error('Hinweise zu Fotos oder Zustand fehlen.');
    record.enabledSections.fotos = false;
    record.enabledSections.zustand = false;
    if (fields().includes('fotos.anzahl') || fields().includes('zustand.gruppen')) throw new Error('Ausgeblendete Bereiche erzeugen Hinweise.');
});

await test('Legacy-Payload bis Schema-Version 3 wird erkannt', () => {
    equal(legacyPayloadRecords({ schema_version: 3, records: [{ nummer: '1' }] }).length, 1);
});

finish();
