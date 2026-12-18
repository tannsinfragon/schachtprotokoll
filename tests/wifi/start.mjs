import { fileURLToPath } from 'node:url';
import { buildMeasurement } from './build.mjs';
import { startMeasurement, wifiAddress } from './server.mjs';

const directory = fileURLToPath(new URL('../results/devices/', import.meta.url));
try {
    const minutes = process.argv.find(arg => arg.startsWith('--minutes='))?.slice(10);
    if (minutes !== undefined && !/^[1-9]\d{0,3}$/.test(minutes)) throw new Error('Laufzeit mit --minutes=30 in ganzen Minuten angeben.');
    const port = process.argv.find(arg => arg.startsWith('--port='))?.slice(7);
    if (port !== undefined && (!/^\d+$/.test(port) || Number(port) < 1024 || Number(port) > 65535)) {
        throw new Error('Einen freien TCP-Port zwischen 1024 und 65535 mit --port=8787 angeben.');
    }
    const host = wifiAddress(process.argv.find(arg => arg.startsWith('--host='))?.slice(7));
    const server = await startMeasurement({ host, directory, minutes, port: Number(port || 0), ...await buildMeasurement() });
    console.log('QR-Code und Gerätevergleich auf diesem PC öffnen:', server.dashboard);
    console.log('Testadresse im privaten Netz:', server.url);
    console.log('Nur für synthetische Messungen im vertrauenswürdigen Netz. Strg+C beendet die Sitzung.');
    if (server.expiresAt) {
        console.log('Sitzungsende um', server.expiresAt.toLocaleTimeString('de-CH'));
        setTimeout(() => server.close(), server.expiresAt.getTime() - Date.now()).unref();
    }
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
