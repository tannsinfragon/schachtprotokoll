import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { medians } from './summary.js';

const duration = { type: 'number', minimum: 0, maximum: 600000 };
const text = maxLength => ({ type: 'string', maxLength, pattern: '^[^\\x00-\\x1f\\x7f]*$' });
const strict = (properties, optional = {}) => ({
    type: 'object', additionalProperties: false, required: Object.keys(properties),
    properties: { ...properties, ...optional }
});
const validate = addFormats(new Ajv()).compile(strict({
    runId: { type: 'string', pattern: '^[a-f0-9]{32}$' },
    label: { ...text(60), minLength: 1 },
    measuredAt: { type: 'string', format: 'date-time', maxLength: 40 },
    profile: { const: 'device' }, userAgent: text(1024),
    viewport: { type: 'array', minItems: 2, maxItems: 2, items: { type: 'integer', minimum: 1, maximum: 32768 } },
    pixelRatio: { type: 'number', exclusiveMinimum: 0, maximum: 32 },
    touchPoints: { type: 'integer', minimum: 0, maximum: 256 },
    cpuThrottle: { const: null }, imagePixels: { const: [4000, 3000] }, bytesPerImage: { const: 4194304 },
    samples: {
        type: 'array', minItems: 15, maxItems: 15,
        items: strict({
            run: { type: 'integer', minimum: 1, maximum: 5 }, photos: { enum: [0, 5, 40] },
            openMs: duration, recordReadMs: duration, previewImagesOnOpen: { const: 0 },
            inputHandlerMs: duration, inputToSavedMs: duration, inputToWriteMs: duration,
            recordWriteMs: duration, writeStartToSavedMs: duration
        })
    }
}, { deviceModel: text(150), platformVersion: text(60) }));

export function validReport(report) {
    return validate(report) && !!report.label.trim() &&
        new Set(report.samples.map(sample => sample.run + '/' + sample.photos)).size === 15;
}

export async function loadReports(directory) {
    await mkdir(directory, { recursive: true });
    const reports = [];
    for (const file of await readdir(directory)) {
        if (!/^[a-f0-9]{32}\.json$/.test(file)) continue;
        const data = await readFile(join(directory, file), 'utf8');
        try {
            const report = JSON.parse(data);
            if (!validReport(report) || file !== report.runId + '.json') throw new Error();
            reports.push(report);
        } catch { console.warn('Unvollständige Messdatei übersprungen:', file); }
    }
    return reports.sort((a, b) => Date.parse(b.measuredAt) - Date.parse(a.measuredAt));
}

export async function saveReport(directory, report) {
    if (!validReport(report)) return 400;
    const file = join(directory, report.runId + '.json');
    const data = JSON.stringify(report, null, 2) + '\n';
    try {
        await writeFile(file, data, { flag: 'wx', flush: true });
        return 201;
    } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        // Nach einer verlorenen Empfangsbestätigung ist derselbe Bericht bereits gesichert.
        return await readFile(file, 'utf8') === data ? 204 : 409;
    }
}

export function comparison(reports) {
    return reports.flatMap(report => medians(report).map(row => ({
        Gerät: report.label, Zeitpunkt: new Date(report.measuredAt).toLocaleString('de-CH'),
        Fotos: row.photos, Öffnen: row.open, Eingabe: row.input, Schreiben: row.write, 'Bis gespeichert': row.saved
    })));
}
