import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Die Verbindung bleibt bis zum Ende der Messung offen, damit die
// Emulationsparameter auf der Testseite und ihrem gleichnamigen iframe gelten.
export async function startTabletPage(profile, url, child) {
    let port;
    for (let attempt = 0; attempt < 100 && child.exitCode === null; attempt++) {
        try {
            port = Number((await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/)[0]);
            if (port) break;
        } catch (error) { if (error.code !== 'ENOENT') throw error; }
        await delay(100);
    }
    if (!port) throw new Error('Chrome-Debugging-Port fehlt.');
    const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(5000) })).json();
    const page = targets.find(target => target.type === 'page' && target.url === 'about:blank');
    if (!page) throw new Error('Leere Testseite fehlt.');
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    let id = 0;
    async function send(method, params = {}) {
        const response = new Promise((resolve, reject) => {
            const timer = setTimeout(() => finish(new Error('Chrome antwortet nicht auf ' + method)), 10000);
            function finish(error, result) {
                clearTimeout(timer);
                socket.removeEventListener('message', read);
                if (error) reject(error);
                else resolve(result);
            }
            function read(event) {
                const reply = JSON.parse(event.data);
                if (reply.id === id) finish(reply.error && new Error(reply.error.message), reply.result);
            }
            socket.addEventListener('message', read);
        });
        socket.send(JSON.stringify({ id: ++id, method, params }));
        return response;
    }
    try {
        await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('Chrome-Verbindung fehlgeschlagen.')); });
        const { product } = await send('Browser.getVersion');
        await send('Emulation.setDeviceMetricsOverride', { width: 960, height: 600, deviceScaleFactor: 2, mobile: true,
            screenOrientation: { type: 'landscapePrimary', angle: 90 } });
        await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-T575) AppleWebKit/537.36 (KHTML, like Gecko) ' + product.replace('HeadlessChrome/', 'Chrome/') + ' Safari/537.36' });
        await send('Emulation.setCPUThrottlingRate', { rate: 4 });
        await send('Page.navigate', { url });
        return socket;
    } catch (error) { socket.close(); throw error; }
}
