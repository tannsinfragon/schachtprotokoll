import { openDatabase } from '../db.js';
import { createId } from '../model.js';
import { LOCK_KEY, LEASE_MS } from './constants.js';

export async function lockUpdate(operation) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('settings', 'readwrite');
        const store = tx.objectStore('settings');
        const request = store.get(LOCK_KEY);
        let result, problem;
        request.onsuccess = () => {
            try {
                result = operation(request.result?.value || null);
                if (result === null) store.delete(LOCK_KEY);
                else store.put({ key: LOCK_KEY, value: result });
            } catch (error) { problem = error; tx.abort(); }
        };
        tx.oncomplete = () => resolve(result);
        tx.onabort = tx.onerror = () => reject(problem || tx.error || request.error);
    });
}

export async function currentLock() {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const request = db.transaction('settings').objectStore('settings').get(LOCK_KEY);
        request.onsuccess = () => resolve(request.result?.value || null);
        request.onerror = () => reject(request.error);
    });
}

export async function acquireLock(kind, { recover = false } = {}) {
    const token = createId();
    const value = await lockUpdate(existing => {
        if (existing && (!recover || existing.expiresAt > Date.now())) throw new Error('Eine Übertragung läuft bereits. Nach einem Browserabbruch die App nach einer Minute neu laden.');
        return existing ? { ...existing, token, expiresAt: Date.now() + LEASE_MS } : { token, jobId: token, kind, phase: 'preparing', expiresAt: Date.now() + LEASE_MS };
    });
    const controller = new AbortController();
    const context = {
        ...value, signal: controller.signal, abort: reason => controller.abort(reason),
        async update(changes) {
            const next = await lockUpdate(lock => {
                if (lock?.token !== token) throw new Error('Die Übertragungssperre ist nicht mehr gültig.');
                return { ...lock, ...changes, token, expiresAt: Date.now() + LEASE_MS };
            });
            Object.assign(context, next);
        },
        async release() {
            clearInterval(heartbeat);
            await lockUpdate(lock => {
                if (lock && lock.token !== token) throw new Error('Die Übertragungssperre gehört einem anderen Fenster.');
                return null;
            });
        },
        stopHeartbeat() { clearInterval(heartbeat); }
    };
    const heartbeat = setInterval(() => context.update({}).catch(error => { clearInterval(heartbeat); controller.abort(error); }), 15000);
    return context;
}
