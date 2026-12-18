import { writeFile } from 'node:fs/promises';
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js';
import { buildMeasurement } from './build.mjs';

const { files } = await buildMeasurement({ downloadOnly: true });
const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
for (const [name, bytes] of files) {
    await zip.add('schacht-test/' + name, new Uint8ArrayReader(bytes));
}
const instructions = `Schachtprotokoll – interner Gerätetest

Den Ordner schacht-test auf einem freigegebenen internen HTTPS-Webserver
in einem eigenen, zugriffsgeschützten Verzeichnis bereitstellen. Keine
bestehende App überschreiben. Die Seite braucht statische Dateien mit
passenden MIME-Typen für JavaScript und CSS sowie ein gleichursprüngliches
iframe. Es gibt keinen Upload und keine serverseitige Anwendung.

In Safari die bereitgestellte URL mit der Endung /schacht-test/test.html
öffnen. Keine lokalen HTML-Dateien aus der ZIP-Vorschau starten.
Nach 15 Messungen den JSON-Bericht speichern. Er enthält Messwerte und
Geräteangaben. Die synthetischen Fotos verbleiben auf dem Gerät.
`;
await zip.add('Anleitung.txt', new Uint8ArrayReader(Buffer.from(instructions)));
await writeFile('schacht-geraetetest.zip', await zip.close());
console.log('schacht-geraetetest.zip erstellt. Für die interne Bereitstellung Anleitung.txt beachten.');
