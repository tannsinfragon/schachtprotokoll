import { fileURLToPath } from 'node:url';
import { buildMeasurement } from './build.mjs';
import { startMeasurement, wifiAddress } from './server.mjs';

const directory = fileURLToPath(new URL('../results/devices/', import.meta.url));
try {
    const host = wifiAddress(process.argv.find(arg => arg.startsWith('--host='))?.slice(7));
    const server = await startMeasurement({ host, directory, ...await buildMeasurement() });
    console.log('QR-Code und Gerätevergleich auf diesem PC öffnen:', server.dashboard);
    console.log('Testadresse im privaten Netz:', server.url);
    console.log('Nur für synthetische Messungen im vertrauenswürdigen Netz. Strg+C beendet die Sitzung.');
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
