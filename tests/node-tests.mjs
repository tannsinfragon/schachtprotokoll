import fs from 'node:fs';
import {
    backupStatus, createId, migrateLegacyRecord, newProject, newRecord, validationHints, validationHintsProject
} from '../src/lib/model.js';
import { jsonBlob, projectFilename } from '../src/lib/export.js';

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

const otherProjectDuplicate = newRecord({ projectId: projectTwo.id, nummer: '007' });
assert(!validationHints(otherProjectDuplicate, [records[0], otherProjectDuplicate]).some(hint => hint.text.includes('bereits vorhanden')), 'Projektübergreifende Nummer wurde beanstandet.');

const invalidProject = newProject({ name: '', nummer: 'P-1', startdatum: '2026-02-02', enddatum: '2026-01-01' });
assert(validationHintsProject(invalidProject, [projectOne]).length === 3, 'Projektvalidierung ist unvollständig.');

const legacy = migrateLegacyRecord({ nummer: '4', koordinaten_e: '1' }, { projectId: projectOne.id });
assert(legacy.projectId === projectOne.id && !JSON.stringify(legacy).includes('koordinaten_e'), 'Legacy-Migration ist fehlerhaft.');

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
try {
    const ids = new Set(Array.from({ length: 200 }, () => createId()));
    assert(ids.size === 200 && [...ids].every(id => uuid.test(id)), 'Ohne crypto.randomUUID (http über LAN) entstehen keine gültigen, eindeutigen IDs.');
} finally { delete crypto.randomUUID; }
assert(uuid.test(createId()), 'createId liefert mit crypto.randomUUID keine UUID.');

const day = 86400000, start = Date.parse('2026-10-01T08:00:00Z');
const aged = [{ createdAt: '2026-10-01T08:00:00Z', updatedAt: '2026-10-02T08:00:00Z' }];
assert(!backupStatus([], null, start + 30 * day).due, 'Ein leeres Projekt braucht kein Backup.');
assert(!backupStatus(aged, null, start + 6 * day).due && backupStatus(aged, null, start + 7 * day).due, 'Ohne Backup wird ab 7 Tagen nach der ersten Erfassung erinnert.');
assert(!backupStatus(aged, '2026-10-03T08:00:00Z', start + 40 * day).due, 'Ohne Änderung seit dem Backup wird nicht erinnert.');
const changedAfter = backupStatus(aged, '2026-09-20T08:00:00Z', start + 1 * day);
assert(changedAfter.due && changedAfter.changed === 1 && changedAfter.days === 12, 'Geänderte Schächte nach einem alten Backup werden gemeldet.');

const backup = JSON.parse(await (await jsonBlob(projectOne, records, true)).text());
assert(backup.schema_version === 2 && backup.projects[0].id === projectOne.id, 'Projekt fehlt im JSON-Backup.');
assert(backup.records.every(record => record.projectId), 'Projektzuordnung fehlt im JSON-Backup.');
assert(projectFilename(projectOne, 'Backup', 'json').startsWith('P-1_Projekt_1_'), 'Projektdateiname ist fehlerhaft.');

const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const html = read('../dist/index.html');
// Die Oberfläche liegt in src/lib/app.js und den Modulen unter src/lib/app/; geprüft wird alles zusammen.
const appFiles = ['../src/lib/app.js', ...fs.readdirSync(new URL('../src/lib/app/', import.meta.url)).filter(file => file.endsWith('.js') && !file.startsWith('.')).map(file => `../src/lib/app/${file}`)];
const app = appFiles.map(read).join('\n');
const ids = [...html.matchAll(/id="([^"]+)"/g)].map(match => match[1]);
const duplicateIds = ids.filter((id, index) => ids.indexOf(id) !== index);
assert(duplicateIds.length === 0, `Doppelte HTML-IDs: ${duplicateIds.join(', ')}`);
// Benötigte Bedienelemente müssen existieren; ausdrücklich optionale Anzeigen dürfen fehlen.
const usedIds = (source, pattern) => [...new Set([...source.matchAll(pattern)].map(match => match[1]))];
const optionalIds = new Set([...usedIds(app, /(?:optional|setOptionalText)\('#([\w-]+)/g), 'damage-level-note']);
for (const [name, source, pattern] of [['src/lib/app.js + src/lib/app/', app, /\$\('#([\w-]+)/g], ['tests/ui-tests.html', read('./ui-tests.html'), /pick\('#([\w-]+)/g]]) {
    const missing = usedIds(source, pattern).filter(id => !ids.includes(id) && (name !== 'tests/ui-tests.html' || !optionalIds.has(id)));
    assert(missing.length === 0, `${name} verwendet fehlende HTML-IDs: ${missing.join(', ')}`);
}
assert(!html.includes('data-view-mode'), 'Die Projektübersicht hat nur noch eine Listenansicht.');
assert(html.includes('data-action="import-json"') && html.includes('data-action="new-project"') && html.includes('data-action="show-trash"'), 'Die direkt sichtbaren Projektübersicht-Aktionen fehlen.');
assert((html.match(/data-action="import-json"/g) || []).length === 1, 'Es darf nur einen Import-Button geben.');
assert((html.match(/class="[^"]*\bbrand-mini\b/g) || []).length === 1, 'Das Logo erscheint nur in der Projektübersicht.');
assert(!/data-export="project-/.test(html) && ids.includes('export-dialog'), 'Exporte laufen über den einen Export-Dialog.');
assert(app.includes('project-card__actions') && app.includes('data-project-action="delete"') && !app.includes('data-project-action="edit"'), 'Projektkarten haben nur «Löschen»; bearbeitet wird in der Schachtübersicht.');
// Zahnrad «Einstellungen» in Projektübersicht (Darstellung) und Formular (Darstellung und Bereiche).
const settings = [...html.matchAll(/<details class="section-settings"[^>]*>([\s\S]*?)<\/details>/g)].map(match => match[1]);
assert(settings.length === 2 && settings.every(panel => panel.includes('data-action="set-theme"')) && settings.some(panel => panel.includes('class="section-toggle-bar"')), 'Darstellung und Bereiche-Umschalter liegen hinter «Einstellungen».');
assert(!/data-status-chip|id="record-status"|id="form-status"|STATUS_LABELS/.test(html + app), 'Den Schachtstatus gibt es nicht mehr.');
assert(['hell', 'dunkel', 'sonne'].every(theme => (html.match(new RegExp(`data-theme-choice="${theme}"`, 'g')) || []).length === 2), 'Die Darstellung ist in Projektübersicht und Formular wählbar.');
assert(!/var\(--(ink|line|muted|brand|surface|bg|accent|success|warning|danger)[,)]/.test(read('../src/styles/global.css')), 'Farben nur über die --color-… Tokens.');
assert(!html.includes('<header'), 'Es darf keine globale Kopfzeile mehr geben.');
assert(ids.includes('record-project-dialog') && ids.includes('record-project'), 'Die globale Projektwahl für neue Schächte fehlt.');

console.log('Modell- und Strukturtests bestanden.');
