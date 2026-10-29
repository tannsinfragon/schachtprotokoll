import { defineConfig } from 'astro/config';
import serviceWorker from './src/integrations/service-worker.mjs';

// Statischer Build nach dist/. Alle Verweise im Markup sind relativ («./assets/…»), damit die App
// auch in einem Unterordner läuft; für das gebündelte CSS/JS setzt BASE den Pfad (Standard «/»).
export default defineConfig({
    output: 'static',
    base: process.env.BASE || '/',
    build: { format: 'file', assets: '_astro' },
    integrations: [serviceWorker()],
    devToolbar: { enabled: false }
});
