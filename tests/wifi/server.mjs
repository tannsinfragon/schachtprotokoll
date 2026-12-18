import { createServer } from 'node:http';
import { extname } from 'node:path';
import { networkInterfaces } from 'node:os';
import { renderSVG } from 'uqr';
import { comparison, loadReports, saveReport } from './reports.mjs';

const types = {
    '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
    '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf'
};

export function wifiAddress(host, interfaces = networkInterfaces()) {
    const addresses = Object.entries(interfaces).flatMap(([name, entries]) => entries
        .filter(ip => ip.family === 'IPv4' && !ip.internal && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(ip.address))
        .map(ip => ({ name, address: ip.address })));
    if (host && addresses.some(a => a.address === host)) return host;
    if (!host && addresses.length === 1) return addresses[0].address;
    if (!addresses.length) throw new Error('Keine private IPv4-Adresse gefunden. PC mit dem lokalen Netz verbinden.');
    throw new Error('Netzwerk für das Tablet auswählen. npm run test:wifi -- --host=<IPv4>\n' +
        addresses.map(a => a.name + '  ' + a.address).join('\n'));
}

async function listen(host, handler, port = 0) {
    const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Frame-Options', 'SAMEORIGIN');
        if (req.headers.host !== host + ':' + server.address().port) return res.writeHead(403).end();
        try {
            await handler(req, res);
        } catch (error) {
            console.error('Fehler beim Gerätetest:', error.message);
            res.writeHead(500).end();
        }
    });
    await new Promise((resolve, reject) => server.once('error', reject).listen(port, host, resolve));
    return { origin: 'http://' + host + ':' + server.address().port, close: () => server.close() };
}

async function receive(req, directory, reports) {
    if (req.headers.origin !== 'http://' + req.headers.host) return 403;
    if (req.headers['content-type'] !== 'application/json') return 415;
    const limit = 16384;
    if (Number(req.headers['content-length']) > limit) return 413;
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
        size += chunk.length;
        if (size > limit) return 413;
        chunks.push(chunk);
    }
    let report;
    try { report = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { return 400; }
    const status = await saveReport(directory, report);
    if (status !== 201) return status;
    reports.unshift(report);
    console.log('Gesichert in', directory, report.runId + '.json');
    console.table(comparison(reports.slice(0, 2)));
    return 204;
}

const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
function dashboard(url, qr, reports, lastContact, expiresAt) {
    const rows = comparison(reports);
    return `<!doctype html><html lang="de-CH"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="refresh" content="5">
    <title>Gerätevergleich · Schachtprotokoll</title>
    <style>
        body{margin:3rem auto;padding:0 1rem;max-width:65rem;font:1rem/1.5 system-ui;color:#142d3e}
        header{display:flex;flex-wrap:wrap;align-items:center;gap:2rem;border-top:5px solid #00705d}
        header div{flex:1;min-width:16rem;overflow-wrap:anywhere}svg{width:min(21rem,100%);height:auto}
        aside{background:#eaf4f2;padding:1rem;border-left:4px solid #00705d}aside p{margin:.3rem 0}
        a{color:#006655}section{overflow:auto}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
        th,td{text-align:right;padding:.6rem;border-bottom:1px solid #cad8dc}td:first-child,th:first-child{text-align:left}
        th{background:#eaf4f2}tr:nth-child(3n) td{border-bottom:2px solid #00705d}
    </style></head><body>
    <header>${qr}<div><h1>Gerätetest im WLAN</h1>
    <p>QR-Code mit dem Tablet scannen. Modell und Browser eintragen, Messung starten und die Seite im Vordergrund lassen.</p>
    <a href="${url}">${url}</a><p>Nur im vertrauenswürdigen lokalen Netz verwenden.</p>
    <strong>${expiresAt ? 'QR-Code gültig bis ' + expiresAt.toLocaleTimeString('de-CH') + ' Uhr.' : 'Mit Strg+C im Terminal beenden.'}</strong></div></header>
    <aside><strong>${lastContact || 'Noch keine Anfrage von einem anderen Gerät.'}</strong>
    <p>Falls der Scan scheitert, auf dem Tablet <b>${new URL(url).origin}/ping</b> in Safari eingeben.</p>
    <p>Steht dort «PC erreichbar», den aktuellen QR-Code erneut scannen. Sonst die Verbindung zum PC und die Firewall prüfen.</p></aside>
    <h2>Gerätevergleich</h2>
    <p>Mediane aus fünf Läufen in Millisekunden. «Bis gespeichert» umfasst die Wartezeit ab der Eingabe inklusive Schreibvorgang. Die Seite aktualisiert sich alle fünf Sekunden.</p>
    ${rows.length ? `<section><table><thead><tr>${Object.keys(rows[0]).map(key => '<th>' + key + '</th>').join('')}</tr></thead>
    <tbody>${rows.map(row => '<tr>' + Object.values(row).map(v => '<td>' + escape(v) + '</td>').join('') + '</tr>').join('')}</tbody></table></section>`
        : '<p>Warte auf den ersten Messbericht.</p>'}</body></html>`;
}

export async function startMeasurement({ host, directory, base, files, port = 0, minutes }) {
    const reports = await loadReports(directory);
    let lastContact;
    const mobile = await listen(host, async (req, res) => {
        function contact(message) {
            // Der Aufruf der Testadresse am PC ist kein Nachweis für die WLAN-Verbindung.
            if (req.socket.remoteAddress === host) return;
            lastContact = message + ' um ' + new Date().toLocaleTimeString('de-CH') + ' Uhr.';
            console.log(lastContact);
        }
        if (req.method === 'GET' && req.url === '/ping') {
            contact('Verbindungstest von einem anderen Gerät empfangen');
            return res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
                .end('PC erreichbar. Zum Starten den aktuellen QR-Code am PC scannen.');
        }
        if (!req.url.startsWith(base)) return res.writeHead(404).end();
        let name;
        try { name = decodeURIComponent(req.url.split('?')[0].slice(base.length)); }
        catch { return res.writeHead(400).end(); }
        if (req.method === 'POST' && name === 'report') {
            return res.writeHead(await receive(req, directory, reports)).end();
        }
        if (req.method !== 'GET' || !files.has(name)) return res.writeHead(404).end();
        if (name === 'test.html') contact('Testseite von einem anderen Gerät angefordert');
        res.writeHead(200, { 'Content-Type': types[extname(name)] }).end(files.get(name));
    }, port);
    try {
        const url = mobile.origin + base + 'test.html';
        const qr = renderSVG(url, { border: 4 });
        const expiresAt = minutes ? new Date(Date.now() + minutes * 60000) : null;
        // Der Vergleich bleibt ausschliesslich über die lokale PC-Adresse erreichbar.
        const pc = await listen('127.0.0.1', (req, res) => {
            if (req.method !== 'GET' || req.url !== '/') return res.writeHead(404).end();
            res.writeHead(200, { 'Content-Type': types['.html'] }).end(dashboard(url, qr, reports, lastContact, expiresAt));
        });
        return { url, dashboard: pc.origin, expiresAt, close() { pc.close(); mobile.close(); } };
    } catch (error) {
        mobile.close();
        throw error;
    }
}
