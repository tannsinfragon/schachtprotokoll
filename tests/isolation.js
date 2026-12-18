import { DB_NAME } from '/src/lib/config.js';

export async function requireTestOrigin() {
    try {
        if (!['localhost', '127.0.0.1'].includes(location.hostname)) throw new Error('Tests über den lokalen Browser-Runner starten.');
        const databases = await indexedDB.databases();
        if (databases.some(db => db.name === DB_NAME || db.name === 'schachtprotokollNextBackupTemporary')) {
            throw new Error('Dieser Testursprung enthält bereits eine Arbeitsdatenbank oder temporäre Sicherungsdaten.');
        }
        const run = new URL(location.href).searchParams.get('testRun');
        if (!run) throw new Error('Tests über den lokalen Browser-Runner starten.');
        const response = await fetch('/tests/session?' + new URLSearchParams({ run }), { cache: 'no-store', redirect: 'error' });
        if (!response.ok || await response.text() !== run) throw new Error('Die Sitzung des Browser-Runners fehlt oder ist abgelaufen.');
    } catch (error) {
        const message = document.createElement('p');
        message.dataset.testBlocked = '';
        message.textContent = error.message;
        document.body.prepend(message);
        throw error;
    }
}
