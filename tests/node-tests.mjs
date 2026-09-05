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

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const ids = [...html.matchAll(/id="([^"]+)"/g)].map(match => match[1]);
const duplicateIds = ids.filter((id, index) => ids.indexOf(id) !== index);
assert(duplicateIds.length === 0, `Doppelte HTML-IDs: ${duplicateIds.join(', ')}`);
const selectors = [...app.matchAll(/\$\('#([^']+)'\)/g)].map(match => match[1]).filter(id => !id.includes('$'));
const missingIds = [...new Set(selectors.filter(id => !ids.includes(id)))];
assert(missingIds.length === 0, `Fehlende HTML-IDs: ${missingIds.join(', ')}`);
assert(!html.includes('id="header-new-record"'), 'Der globale Button für neue Schächte ist noch vorhanden.');
assert(/id="project-view-cards"[^>]*data-view-mode="cards"[^>]*aria-pressed="true"/.test(html), 'Die Kachelansicht ist nicht als Standardansicht definiert.');
assert(/id="project-view-list"[^>]*data-view-mode="list"[^>]*aria-pressed="false"/.test(html), 'Der Umschalter für die Listenansicht fehlt.');
assert(html.includes('view-toggle__icon--grid') && html.includes('view-toggle__icon--list'), 'Die Ansichten sind nicht als Symbole umgesetzt.');
assert(html.includes('aria-label="Kachelansicht"') && html.includes('aria-label="Listenansicht"'), 'Die Ansichtssymbole sind nicht zugänglich beschriftet.');
assert(!html.includes('>Kacheln</button>') && !html.includes('>Liste</button>'), 'Der Ansichtsschalter enthält noch sichtbare Textlabels.');
assert(html.includes('class="project-page-menu"') && html.includes('data-action="import-json-project"') && html.includes('data-action="new-project"'), 'Das Projektübersicht-Menü fehlt.');
assert(app.includes("projectViewMode: 'cards'") && app.includes('projects-grid--list'), 'Die Kachel- und Listenansicht ist in der Renderlogik nicht vorhanden.');
assert(app.includes('project-card__menu') && app.includes('data-project-action="edit"') && app.includes('data-project-action="delete"'), 'Das Projektaktionsmenü fehlt.');
assert(ids.includes('record-project-dialog') && ids.includes('record-project'), 'Die globale Projektwahl für neue Schächte fehlt.');

console.log('Modell- und Strukturtests bestanden.');
