import fs from 'node:fs';
import {
    migrateLegacyRecord, newProject, newRecord, nextShaftNumber, validationHints, validationHintsProject
} from '../js/model.js';
import { jsonBlob, projectFilename } from '../js/export.js';

function assert(condition, message) {
    if (!condition) throw new Error(message);
}

const projectOne = newProject({ name: 'Projekt 1', nummer: 'P-1', gemeinde: 'Bern' });
const projectTwo = newProject({ name: 'Projekt 2', nummer: 'P-2' });
const records = [
    newRecord({ projectId: projectOne.id, nummer: '007', suggestions: { gemeinde: projectOne.gemeinde } }),
    newRecord({ projectId: projectOne.id, nummer: '010' }),
    newRecord({ projectId: projectTwo.id, nummer: '099' })
];

assert(nextShaftNumber(records, projectOne.id) === '011', 'Projektbezogene Nummerierung ist fehlerhaft.');
const otherProjectDuplicate = newRecord({ projectId: projectTwo.id, nummer: '007' });
assert(!validationHints(otherProjectDuplicate, [records[0], otherProjectDuplicate]).some(hint => hint.text.includes('bereits vorhanden')), 'Projektübergreifende Nummer wurde beanstandet.');

const invalidProject = newProject({ name: '', nummer: 'P-1', startdatum: '2026-02-02', enddatum: '2026-01-01' });
assert(validationHintsProject(invalidProject, [projectOne]).length === 3, 'Projektvalidierung ist unvollständig.');

const legacy = migrateLegacyRecord({ nummer: '4', koordinaten_e: '1' }, { projectId: projectOne.id });
assert(legacy.projectId === projectOne.id && !JSON.stringify(legacy).includes('koordinaten_e'), 'Legacy-Migration ist fehlerhaft.');

const backup = JSON.parse(await (await jsonBlob(projectOne, records, true)).text());
assert(backup.schema_version === 2 && backup.projects[0].id === projectOne.id, 'Projekt fehlt im JSON-Backup.');
assert(backup.records.every(record => record.projectId), 'Projektzuordnung fehlt im JSON-Backup.');
assert(projectFilename(projectOne, 'Backup', 'json').startsWith('P-1_Projekt_1_'), 'Projektdateiname ist fehlerhaft.');

const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const html = read('../index.html');
const app = read('../js/app.js');
const ids = [...html.matchAll(/id="([^"]+)"/g)].map(match => match[1]);
const duplicateIds = ids.filter((id, index) => ids.indexOf(id) !== index);
assert(duplicateIds.length === 0, `Doppelte HTML-IDs: ${duplicateIds.join(', ')}`);
// Jede per $('#id') bzw. pick('#id') angesprochene ID muss in index.html existieren – in der App wie in den Oberflächentests.
const usedIds = (source, pattern) => [...new Set([...source.matchAll(pattern)].map(match => match[1]))];
for (const [name, source, pattern] of [['js/app.js', app, /\$\('#([\w-]+)/g], ['tests/ui-tests.html', read('./ui-tests.html'), /pick\('#([\w-]+)/g]]) {
    const missing = usedIds(source, pattern).filter(id => !ids.includes(id));
    assert(missing.length === 0, `${name} verwendet fehlende HTML-IDs: ${missing.join(', ')}`);
}
assert(/id="project-view-cards"[^>]*data-view-mode="cards"[^>]*aria-pressed="true"/.test(html), 'Die Kachelansicht ist nicht als Standardansicht definiert.');
assert(/id="project-view-list"[^>]*data-view-mode="list"[^>]*aria-pressed="false"/.test(html), 'Der Umschalter für die Listenansicht fehlt.');
assert(html.includes('view-toggle__icon--grid') && html.includes('view-toggle__icon--list'), 'Die Ansichten sind nicht als Symbole umgesetzt.');
assert(html.includes('aria-label="Kachelansicht"') && html.includes('aria-label="Listenansicht"'), 'Die Ansichtssymbole sind nicht zugänglich beschriftet.');
assert(html.includes('data-action="import-json-project"') && html.includes('data-action="new-project"') && html.includes('data-action="show-trash"'), 'Die direkt sichtbaren Projektübersicht-Aktionen fehlen.');
assert(app.includes("projectViewMode: 'cards'") && app.includes('projects-grid--list'), 'Die Kachel- und Listenansicht ist in der Renderlogik nicht vorhanden.');
assert(app.includes('project-card__actions') && app.includes('data-project-action="edit"') && app.includes('data-project-action="delete"'), 'Die direkt sichtbaren Projekt-Aktionsbuttons fehlen.');
assert(html.includes('class="section-toggle-bar"'), 'Die Bereiche-Umschalter sind nicht direkt sichtbar.');
assert(!html.includes('<header'), 'Es darf keine globale Kopfzeile mehr geben.');
assert(ids.includes('record-project-dialog') && ids.includes('record-project'), 'Die globale Projektwahl für neue Schächte fehlt.');

console.log('Modell- und Strukturtests bestanden.');
