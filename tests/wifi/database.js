// Nur im WLAN-Build. Ein neuer Tab hat auch bei derselben Testadresse eine eigene ID.
function runId() {
    if (location.pathname.endsWith('/test.html') && window === window.top) {
        return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
    }
    const id = new URLSearchParams(location.search).get('run');
    if (window !== window.top && /^[a-f0-9]{32}$/.test(id)) return id;
    throw new Error('Gerätetest über den QR-Code starten.');
}

export const wifiRun = runId();
export const DB_NAME = 'schachtprotokollMessung-' + wifiRun;
