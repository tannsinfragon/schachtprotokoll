import { blobDigest } from '../src/lib/backup/digest.js';
import { imageForPdf } from '../src/lib/export/pdf-layout.js';
import { finish, test } from './harness.js';

// Gleiche Originalgrösse wie beim Tablet-Benchmark. Die Erzeugung zählt nicht zur Messzeit.
const canvas = document.createElement('canvas');
canvas.width = 4000;
canvas.height = 3000;
const drawing = canvas.getContext('2d');
for (let y = 0; y < canvas.height; y += 24) {
    drawing.fillStyle = `hsl(${y % 360}, 65%, 55%)`;
    drawing.fillRect(0, y, canvas.width, 24);
}
const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9));
const photo = new Blob([jpeg, new Uint8Array(4 * 1024 * 1024 - jpeg.size)], { type: jpeg.type });
const expected = await crypto.subtle.digest('SHA-256', await photo.arrayBuffer());
const hex = [...new Uint8Array(expected)].map(byte => byte.toString(16).padStart(2, '0')).join('');

async function measure(label, operation, verify) {
    const times = [], checks = [];
    for (let i = 0; i < 6; i++) {
        const start = performance.now();
        const result = await operation(photo);
        const elapsed = performance.now() - start;
        checks.push(verify(result));
        if (i > 0) times.push(Math.round(elapsed * 10) / 10);
    }
    const median = [...times].sort((a, b) => a - b)[2];
    await test(`${label} für 4 MiB, Median ${median} ms, Einzelwerte in ms ${times.join(' / ')}`, () => {
        if (!checks.every(Boolean)) throw new Error('Falsches Ergebnis für ' + label);
    });
}

await measure('SHA-256', blobDigest, digest => digest === hex);
await measure('PDF-Bild', imageForPdf, image => image.width === 1800 && image.height === 1350 &&
    image.data[0] === 0xff && image.data[1] === 0xd8);
finish();
