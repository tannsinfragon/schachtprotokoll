import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { comparison, loadReports, validReport } from './reports.mjs';
import { startMeasurement, wifiAddress } from './server.mjs';

const data = JSON.parse(await readFile(new URL('../results/record-input.json', import.meta.url), 'utf8'));
const report = { ...data.after.desktop, profile: 'device', label: 'Tablet <Test>', runId: 'a'.repeat(32) };

test('Nur eine ausgewählte private IPv4-Adresse zulassen', () => {
    const address = value => ({ address: value, family: 'IPv4', internal: false });
    const network = { LAN: [address('192.168.8.1'), address('203.0.113.10')] };
    assert.equal(wifiAddress(undefined, network), '192.168.8.1');
    network.VPN = [address('172.16.0.8')];
    assert.throws(() => wifiAddress(undefined, network));
    assert.throws(() => wifiAddress('0.0.0.0', network));
    assert.throws(() => wifiAddress('203.0.113.10', network));
    assert.equal(wifiAddress('172.16.0.8', network), '172.16.0.8');
});

test('Nur vollständige Gerätemessungen ohne Projektinhalte akzeptieren und Mediane berechnen', () => {
    assert.ok(validReport(report));
    const [first, ...rest] = report.samples;
    for (const invalid of [
        { samples: rest }, { samples: [rest[0], ...rest] }, { samples: [{ ...first, recordWriteMs: -1 }, ...rest] },
        { samples: [{ ...first, blob: 'Foto' }, ...rest] }, { project: {} }, { runId: '../pfad' }, { label: '\n' }
    ]) assert.equal(validReport({ ...report, ...invalid }), false);
    assert.deepEqual(comparison([report]).map(row => [row.Fotos, row.Schreiben]), [[0, 0.8], [5, 21.4], [40, 153.6]]);
});

test('Sitzung schützt Dateien, begrenzt Uploads und speichert jeden Lauf nur einmal', async t => {
    const directory = await mkdtemp(join(tmpdir(), 'schacht-wlan-'));
    const server = await startMeasurement({
        host: '127.0.0.1', directory, base: '/sitzung/', files: new Map([['test.html', 'Test']]), minutes: 30
    });
    t.after(async () => {
        server.close();
        await rm(directory, { recursive: true, force: true });
    });
    const { origin } = new URL(server.url);
    const ping = await fetch(origin + '/ping');
    assert.equal(ping.status, 200);
    const message = await ping.text();
    assert.ok(message.includes('PC erreichbar') && !message.includes('/sitzung/'));
    assert.equal((await fetch(origin + '/ping', { method: 'POST' })).status, 404);
    const endpoint = new URL('./report', server.url);
    const post = (body, headers = {}) => fetch(endpoint, {
        method: 'POST', headers: { origin, 'content-type': 'application/json', ...headers }, body
    }).then(response => response.status);
    for (const path of ['/', '/test.html', '/sitzung/%2e%2e%2fpackage.json', '/sitzung/src/lib/config.js',
        '/sitzung/tests/results/record-input.json', '/sitzung/report', '/sitzung/service-worker.js']) {
        assert.equal((await fetch(origin + path)).status, 404);
    }
    assert.equal(await (await fetch(server.url)).text(), 'Test');
    const body = JSON.stringify(report);
    assert.equal(await post(body, { origin: 'http://fremd.invalid' }), 403);
    assert.equal(await post(body, { 'content-type': 'text/plain' }), 415);
    assert.equal(await post('x'.repeat(16385)), 413);
    assert.equal(await post('{'), 400);
    assert.equal(await post('{}'), 400);
    assert.equal(await post(body), 204);
    assert.equal(await post(body), 204);
    assert.equal(await post(JSON.stringify({ ...report, label: 'Konflikt' })), 409);
    assert.equal(await post(JSON.stringify({ ...report, label: 'Zweites Gerät', runId: 'b'.repeat(32) })), 204);
    const reports = await loadReports(directory);
    assert.equal(reports.length, 2);
    assert.equal(comparison(reports).length, 6);
    const html = await (await fetch(server.dashboard)).text();
    assert.ok(html.includes(origin + '/ping') && html.includes('Noch keine Anfrage von einem anderen Gerät'));
    assert.ok(html.includes('QR-Code gültig bis ' + server.expiresAt.toLocaleTimeString('de-CH')));
    assert.ok(html.includes('Tablet &lt;Test&gt;') && html.includes('Zweites Gerät') && !html.includes('<Test>'));
});
