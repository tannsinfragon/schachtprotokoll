import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Unter Windows kann ein hart beendeter Chrome-Prozess gesperrte Profildateien hinterlassen.
// Nur den Browser ansprechen, der den Port in diesem Wegwerfprofil angelegt hat.
export async function closeChromium(profile, exited) {
    let socket;
    try {
        const [port, endpoint] = (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).trim().split(/\r?\n/);
        socket = new WebSocket(`ws://127.0.0.1:${port}${endpoint}`);
        socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
        const failed = new Promise(resolve => { socket.onerror = resolve; });
        await Promise.race([exited, failed, delay(3000, null, { ref: false })]);
    } catch { /* Ohne Debugging-Port beendet der Runner den eigenen Kindprozess. */ }
    finally { socket?.close(); }
}

export async function removeTestProfile(profile) {
    const folder = path.resolve(profile);
    if (path.dirname(folder) !== path.resolve(os.tmpdir()) ||
        !/^(schachtprotokoll-test|schacht-update-check)-[a-zA-Z0-9]{6}$/.test(path.basename(folder))) {
        throw new Error('Unerwarteter Testprofilpfad.');
    }
    // Wiederholungen für das ganze Profil begrenzen. Interne Wiederholungen pro gesperrter
    // Datei können sonst die Ausgabe der nächsten Testsuite minutenlang aufhalten.
    for (let attempt = 0; ; attempt++) {
        try {
            await fs.rm(folder, { recursive: true, force: true });
            return;
        } catch (error) {
            if (attempt >= 5 || !['EBUSY', 'EPERM', 'ENOTEMPTY', 'EACCES'].includes(error.code)) {
                console.warn('Temporäres Testprofil konnte nicht entfernt werden:', folder, error.message);
                return;
            }
            await delay(500);
        }
    }
}
