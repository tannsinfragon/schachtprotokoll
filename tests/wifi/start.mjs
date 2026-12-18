import { fileURLToPath } from 'node:url';
import { buildMeasurement } from './build.mjs';
import { startMeasurement, wifiAddress } from './server.mjs';

const directory = fileURLToPath(new URL('../results/devices/', import.meta.url));
try {
    const minutes = process.argv.find(arg => arg.startsWith('--minutes='))?.slice(10);
    if (minutes !== undefined && !/^[1-9]\d{0,3}$/.test(minutes)) throw new Error('Laufzeit mit --minutes=30 in ganzen Minuten angeben.');
    const host = wifiAddress(process.argv.find(arg => arg.startsWith('--host='))?.slice(7));
    const server = await startMeasurement({ host, directory, ...await buildMeasurement() });
    console.log('QR-Code und Gerätevergleich auf diesem PC öffnen:', server.dashboard);
    console.log('Testadresse im privaten Netz:', server.url);
    console.log('Nur für synthetische Messungen im vertrauenswürdigen Netz. Strg+C beendet die Sitzung.');
    if (minutes) {
        console.log('Sitzungsende um', new Date(Date.now() + Number(minutes) * 60000).toLocaleTimeString('de-CH'));
        setTimeout(() => server.close(), Number(minutes) * 60000).unref();
    }
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
