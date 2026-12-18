import { OPTION_LABELS, STEPS, ZUSTAND_GRUPPEN } from '../config.js';
import { createProjectWithRecord, projectsAll, recordGet, recordPut, recordSummaries, recordSummary } from '../db.js';
import { createId, newProject, normaliseRecord } from '../model.js';
import { $, $$, getPath } from './dom.js';
import { askConfirmation, clearError, errorMessage, toast } from './feedback.js';
import { captureSketch, displayRecord } from './form.js';
import { state } from './state.js';

let busy = false;

function comparison(draft, saved, projects) {
    const rows = $('#conflict-rows');
    function row(label, local, other, always = false) {
        if (!always && local === other) return;
        const tr = rows.insertRow();
        const heading = document.createElement('th');
        heading.scope = 'row';
        heading.textContent = label;
        tr.append(heading);
        for (const value of [local, other]) {
            const cell = tr.insertCell();
            cell.textContent = value || '–';
        }
        return tr;
    }
    const projectName = id => projects.find(project => project.id === id)?.name;
    row('Projekt', state.currentProject?.name || projectName(draft.projectId), saved && projectName(saved.projectId), true);
    for (const field of $$('.form-step [data-field]')) {
        const path = field.dataset.field;
        const label = field.closest('.segmented-field')?.querySelector('legend')?.textContent ||
            field.closest('label')?.querySelector('span')?.textContent || path;
        const value = record => {
            const raw = getPath(record, path);
            return field.tagName === 'SELECT' && raw ? [...field.options].find(option => option.value === raw)?.text || raw : raw;
        };
        const step = STEPS.find(item => item.number === Number(field.closest('.form-step').dataset.step));
        row([step?.label, label.trim()].filter(Boolean).join(' · '), value(draft) ?? '', value(saved) ?? '');
    }
    const sections = record => STEPS.filter(step => record?.enabledSections[step.id] === false).map(step => step.label).join(', ');
    row('Ausgeblendet', sections(draft), sections(saved));
    const lines = record => record?.leitungen.map(({ id, ...line }) => Object.entries(line)
        .filter(([, value]) => value !== '' && value != null)
        .map(([key, value]) => `${key === 'art' ? 'Medium' : key.charAt(0).toUpperCase() + key.slice(1)} ${value}`)
        .join(' · ') || 'Ohne Angaben').join('\n');
    row('Leitungen', lines(draft), lines(saved));
    for (const [key, label] of ZUSTAND_GRUPPEN) {
        const findings = record => record?.zustandspruefung.gruppen[key]?.map(code => OPTION_LABELS[code] || code).join(', ');
        row('Zustand · ' + label, findings(draft), findings(saved));
    }
    row('Schadenstufe', draft.zustandspruefung.schadenstufe, saved?.zustandspruefung.schadenstufe);
    // Auch gleich viele Fotos oder gleich benannte Dateien können andere Aufnahmen sein.
    function media(label, local, other) {
        if (!local.length && !other.length) return;
        const tr = row(label, String(local.length), String(other.length), true);
        for (const [column, files] of [local, other].entries()) {
            for (const { blob, name } of files) {
                if (!(blob instanceof Blob)) continue;
                const image = document.createElement('img');
                image.alt = image.title = name || label;
                image.loading = 'lazy';
                image.src = URL.createObjectURL(blob);
                tr.cells[column + 1].append(image);
            }
        }
    }
    media('Fotos', draft.fotos, saved?.fotos || []);
    const sketch = record => record?.skizze.image ? [{ blob: record.skizze.image }] : [];
    media('Skizze', sketch(draft), sketch(saved));
}

function setBusy(value) {
    busy = value;
    $$('#conflict-dialog bkw-button, #conflict-dialog input, #conflict-dialog select').forEach(button => { button.disabled = value; });
}

function report(error) {
    const message = $('#conflict-error');
    message.textContent = errorMessage(error);
    message.hidden = false;
}

export async function compareDraft() {
    const dialog = $('#conflict-dialog');
    if (!state.recordConflict || busy || dialog.open) return;
    const draft = state.current;
    const target = $('#conflict-project');
    const message = $('#conflict-message');
    $('#conflict-load').hidden = $('#conflict-copy').hidden = true;
    $('#conflict-error').hidden = $('#conflict-target').hidden = $('#conflict-new').hidden = true;
    message.textContent = 'Gespeicherten Stand laden …';
    dialog.oncancel = event => { if (busy) event.preventDefault(); };
    dialog.onclose = () => {
        $$('#conflict-rows img').forEach(image => URL.revokeObjectURL(image.src));
        $('#conflict-rows').replaceChildren();
    };
    dialog.showModal();
    setBusy(true);
    try {
        await captureSketch(draft);
        const [record, projects] = await Promise.all([recordGet(draft.id), projectsAll()]);
        const saved = record && normaliseRecord(record);
        comparison(draft, saved, projects);
        message.textContent = saved
            ? 'Der gespeicherte Stand hat sich geändert. Eine Kopie erhält eine neue Schacht-ID und behält die Schachtnummer.'
            : 'Der Schacht wurde gelöscht. Du kannst deinen Entwurf mit allen Fotos und der Skizze als Kopie speichern.';
        target.replaceChildren(...projects.map(project => new Option([project.nummer, project.name].filter(Boolean).join(' · '), project.id)));
        if (projects.some(project => project.id === draft.projectId)) target.value = draft.projectId;
        else if (projects.length) {
            target.prepend(new Option('Projekt wählen', ''));
            target.value = '';
        }
        $('#conflict-target').hidden = !projects.length;
        $('#conflict-new').hidden = Boolean(projects.length);
        $('#conflict-name').value = '';
        $('#conflict-load').hidden = !saved;
        $('#conflict-copy').hidden = false;
    } catch (error) { report(error); }
    finally { setBusy(false); }
}

export function closeConflict() {
    if (!busy) $('#conflict-dialog').close();
}

export async function resolveConflict(copy) {
    const dialog = $('#conflict-dialog');
    if (!dialog.open || !state.recordConflict || busy) return;
    setBusy(true);
    try {
        const draft = state.current;
        let record, newTarget;
        if (copy) {
            let projectId = $('#conflict-project').value;
            if (!$('#conflict-new').hidden) {
                const name = $('#conflict-name').value.trim();
                if (!name) throw new Error('Bitte einen Projektnamen eingeben.');
                newTarget = newProject({ name });
                projectId = newTarget.id;
            }
            if (!projectId) throw new Error('Bitte ein aktives Zielprojekt wählen.');
            const now = new Date().toISOString();
            record = { ...draft, id: createId(), projectId, currentStep: state.currentStep, createdAt: now, updatedAt: now };
        } else {
            const confirmed = await askConfirmation({
                title: 'Lokalen Entwurf verwerfen?',
                message: 'Alle ungespeicherten Eingaben, Fotos und Skizzenänderungen in diesem Fenster gehen verloren.',
                confirmLabel: 'Entwurf verwerfen'
            });
            if (!confirmed) return;
            record = await recordGet(draft.id);
            if (!record) throw new Error('Der Schacht wurde inzwischen gelöscht. Der Entwurf bleibt erhalten.');
        }
        const [projects, records] = await Promise.all([projectsAll(), newTarget ? [] : recordSummaries('records', record.projectId)]);
        let project = newTarget || projects.find(item => item.id === record.projectId);
        if (!project) throw new Error('Das Projekt wurde gelöscht. Bitte den Vergleich erneut öffnen und ein anderes Ziel wählen.');
        if (copy) {
            if (newTarget) {
                ({ project, record } = await createProjectWithRecord(newTarget, record));
                projects.push(project);
            } else record._recordRevision = await recordPut(record, { insertOnly: true });
            records.push(recordSummary(record));
        }
        state.projects = projects;
        state.currentProject = project;
        state.records = records;
        state.selected.clear();
        await displayRecord(record);
        clearError();
        dialog.close();
        toast(copy ? 'Kopie gespeichert und geöffnet.' : 'Aktueller Stand geladen.');
    } catch (error) { report(error); }
    finally { setBusy(false); }
}
