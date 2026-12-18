// Fotos: Karten, Vollbild, Sortieren per Ziehen und Kamera.
import { CAMERA_MODE } from '../config.js';
import { createId } from '../model.js';
import { state } from './state.js';
import { escapeHtml, optional, setOptionalText, $, $$ } from './dom.js';
import { askConfirmation, removeWithUndo, toast } from './feedback.js';
import { markEdited } from './form.js';

export function clearPhotoPreviews() {
    $('#photos-grid').replaceChildren();
    $('#photos-empty').hidden = false;
    optional('#review-content')?.replaceChildren();
    state.photoUrls.forEach(url => URL.revokeObjectURL(url));
    state.photoUrls = [];
}

export function photoUrl(index) {
    return state.photoUrls[index] ??= URL.createObjectURL(state.current.fotos[index].blob);
}

// Fotokarte: Antippen des Bildes öffnet das Vollbild, Ziehen am Bild sortiert (siehe bindPhotoDrag),
// Löschen sitzt als Symbol oben rechts.
export function renderPhotos() {
    clearPhotoPreviews();
    if (state.currentStep !== 7) return;
    const photos = state.current?.fotos || [];
    $('#photos-empty').hidden = photos.length > 0;
    $('#photos-grid').innerHTML = photos.map((photo, index) => {
        const url = photoUrl(index);
        const label = `Foto ${index + 1}`;
        return `<figure class="photo-card" data-id="${escapeHtml(photo.id)}"><button type="button" class="photo-card__view" data-photo-view="${index}" data-id="${escapeHtml(photo.id)}" aria-label="${label} im Vollbild öffnen, mit Pfeiltasten sortieren"><img loading="lazy" decoding="async" src="${url}" alt="${label}"></button><bkw-button variant="secondary" class="photo-card__delete button--danger" data-photo-action="delete" data-id="${escapeHtml(photo.id)}" title="Löschen" icon="trash" hide-label>${label} löschen</bkw-button></figure>`;
    }).join('');
    if ($('#photo-viewer').open) showViewerPhoto(Math.min(state.viewerIndex, photos.length - 1));
}

// Vollbild: Wischen, Pfeiltasten und Buttons blättern.
export function openPhotoViewer(index) {
    if (!state.current?.fotos.length) return;
    $('#photo-viewer').showModal();
    showViewerPhoto(index);
}

export function showViewerPhoto(index) {
    const photos = state.current?.fotos || [];
    if (!photos.length) { $('#photo-viewer').close(); return; }
    state.viewerIndex = (index + photos.length) % photos.length;
    $('#photo-viewer-image').src = state.photoUrls[state.viewerIndex];
    $('#photo-viewer-image').alt = `Foto ${state.viewerIndex + 1}`;
    const label = `Foto ${state.viewerIndex + 1} von ${photos.length}`;
    if (!setOptionalText('#photo-viewer-count', label)) {
        $('#photo-viewer').removeAttribute('aria-labelledby');
        $('#photo-viewer').setAttribute('aria-label', label);
    }
    $$('.photo-viewer__nav').forEach(button => { button.hidden = photos.length < 2; });
}

export function bindPhotoViewer() {
    const stage = $('.photo-viewer__stage');
    let start = null;
    stage.addEventListener('pointerdown', event => { start = event.target.closest('button, bkw-button') ? null : { x: event.clientX, y: event.clientY }; });
    stage.addEventListener('pointercancel', () => { start = null; });
    stage.addEventListener('pointerup', event => {
        if (!start) return;
        const dx = event.clientX - start.x, dy = event.clientY - start.y;
        start = null;
        if (Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy)) showViewerPhoto(state.viewerIndex + (dx < 0 ? 1 : -1));
    });
    $('#photo-viewer').addEventListener('keydown', event => {
        if (event.key === 'ArrowRight') showViewerPhoto(state.viewerIndex + 1);
        if (event.key === 'ArrowLeft') showViewerPhoto(state.viewerIndex - 1);
    });
    $('#photo-viewer').addEventListener('close', () => { $('#photo-viewer-image').removeAttribute('src'); });
}

// Sortieren per Ziehen am Bild. Pointer-Events statt HTML-Drag-and-Drop, das auf Touch-Geräten nicht greift.
// Maus und Stift ziehen ab 8 px Bewegung; Touch erst nach kurzem Gedrückthalten, damit Wischen weiter scrollt.
// Die Karte wandert im DOM mit, beim Loslassen übernimmt state.current.fotos die neue Reihenfolge.
export const PHOTO_HOLD_MS = 350;

export function bindPhotoDrag() {
    const grid = $('#photos-grid');
    let press = null;
    let drag = null;
    let suppressClick = false;
    const begin = () => {
        drag = { card: press.card, pointerId: press.pointerId, order: [...grid.children].map(card => card.dataset.id).join() };
        try { press.view.setPointerCapture(press.pointerId); } catch { /* ohne Capture weiter */ }
        drag.card.classList.add('is-dragging');
        navigator.vibrate?.(15);
    };
    grid.addEventListener('pointerdown', event => {
        const view = event.target.closest('.photo-card__view');
        if (!view || event.button > 0) return;
        press = { view, card: view.closest('.photo-card'), pointerId: event.pointerId, x: event.clientX, y: event.clientY, touch: event.pointerType === 'touch' };
        if (press.touch) press.timer = setTimeout(begin, PHOTO_HOLD_MS);
    });
    grid.addEventListener('pointermove', event => {
        if (!press || event.pointerId !== press.pointerId) return;
        if (!drag) {
            const distance = Math.hypot(event.clientX - press.x, event.clientY - press.y);
            if (press.touch) { if (distance > 10) { clearTimeout(press.timer); press = null; } return; }
            if (distance < 8) return;
            begin();
        }
        // Am Rand des Schrittbereichs mitscrollen, damit auch weit entfernte Plätze erreichbar sind.
        const viewport = $('#step-viewport').getBoundingClientRect();
        if (event.clientY < viewport.top + 40) $('#step-viewport').scrollBy(0, -12);
        if (event.clientY > viewport.bottom - 40) $('#step-viewport').scrollBy(0, 12);
        const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('.photo-card');
        if (!target || target === drag.card || target.parentElement !== grid) return;
        const cards = [...grid.children];
        grid.insertBefore(drag.card, cards.indexOf(target) > cards.indexOf(drag.card) ? target.nextSibling : target);
    });
    const finish = event => {
        if (!press || event.pointerId !== press.pointerId) return;
        clearTimeout(press.timer);
        press = null;
        if (!drag) return;
        const ids = [...grid.children].map(card => card.dataset.id);
        const changed = ids.join() !== drag.order;
        drag.card.classList.remove('is-dragging');
        drag = null;
        // Der click nach dem Loslassen soll nicht das Vollbild öffnen.
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 0);
        if (!changed) return;
        state.current.fotos.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
        state.current.fotos.forEach((photo, index) => { photo.order = index; });
        renderPhotos(); markEdited();
    };
    grid.addEventListener('pointerup', finish);
    grid.addEventListener('pointercancel', finish);
    // Während des Ziehens darf der Browser nicht scrollen; nach dem Gedrückthalten auch kein Bildmenü zeigen.
    grid.addEventListener('touchmove', event => { if (drag) event.preventDefault(); }, { passive: false });
    grid.addEventListener('contextmenu', event => { if (event.target.closest('.photo-card__view')) event.preventDefault(); });
    grid.addEventListener('click', event => { if (suppressClick) { event.preventDefault(); event.stopPropagation(); } }, true);
    grid.addEventListener('keydown', event => {
        const view = event.target.closest('.photo-card__view');
        const direction = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
        if (!view || !direction) return;
        event.preventDefault();
        movePhoto(view.dataset.id, direction);
        $(`#photos-grid .photo-card__view[data-id="${CSS.escape(view.dataset.id)}"]`)?.focus();
    });
}

export function deletePhoto(id) {
    const position = state.current.fotos.findIndex(photo => photo.id === id) + 1;
    removeWithUndo('fotos', id, `Foto ${position} gelöscht.`, () => {
        state.current.fotos.forEach((photo, index) => { photo.order = index; });
        renderPhotos(); markEdited();
    });
}

export async function addPhotoFiles(files) {
    const images = [...files].filter(file => file.type.startsWith('image/'));
    if (!images.length) { toast('Keine unterstützten Bilddateien ausgewählt.'); return; }
    for (const file of images) state.current.fotos.push({ id: createId(), name: file.name || `foto_${state.current.fotos.length + 1}`, type: file.type, order: state.current.fotos.length, blob: file });
    renderPhotos(); markEdited();
}

export function movePhoto(id, direction) {
    const index = state.current.fotos.findIndex(photo => photo.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= state.current.fotos.length) return;
    [state.current.fotos[index], state.current.fotos[target]] = [state.current.fotos[target], state.current.fotos[index]];
    state.current.fotos.forEach((photo, itemIndex) => { photo.order = itemIndex; });
    renderPhotos(); markEdited();
}

// Ohne Auflösungsvorgabe liefern viele Android-Geräte nur 640×480. ideal statt min: Kameras mit
// weniger Auflösung starten trotzdem, mit ihrer höchsten möglichen.
export const CAMERA_CONSTRAINTS = { video: { facingMode: { ideal: 'environment' }, width: { ideal: 4096 }, height: { ideal: 3072 } }, audio: false };

// iPadOS meldet sich wie ein Mac, unterscheidet sich aber durch Touchpunkte.
export const isMobileDevice = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export function useSystemCamera() {
    return CAMERA_MODE === 'system' || (CAMERA_MODE === 'mobile-system' && isMobileDevice());
}

export async function openCamera() {
    if (useSystemCamera()) { $('#camera-fallback').click(); return; }
    // getUserMedia gibt es nur in sicheren Kontexten (HTTPS, localhost); über http im LAN bleibt die Kamera-App des Systems.
    if (!navigator.mediaDevices?.getUserMedia) {
        if (window.isSecureContext === false) toast('Direkte Kamera nur über HTTPS – die Kamera-App des Geräts wird geöffnet.');
        $('#camera-fallback').click();
        return;
    }
    try {
        state.cameraStream = await navigator.mediaDevices.getUserMedia(CAMERA_CONSTRAINTS);
        $('#camera-video').srcObject = state.cameraStream;
        $('#camera-dialog').showModal();
    } catch (error) {
        console.warn('Kamera nicht direkt verfügbar:', error);
        $('#camera-fallback').click();
    }
}

// Der Kamera-Dialog sammelt eine Serie: Jede Aufnahme landet in der Leiste unten, erst «n Fotos einfügen»
// übernimmt sie in den Schacht. Schliessen ohne Einfügen verwirft die Serie.
export function closeCamera() {
    state.cameraStream?.getTracks().forEach(track => track.stop());
    state.cameraStream = null;
    state.cameraShots.forEach(shot => URL.revokeObjectURL(shot.url));
    state.cameraShots = [];
    renderCameraShots();
    $('#camera-video').srcObject = null;
    if ($('#camera-dialog').open) $('#camera-dialog').close();
}

export function renderCameraShots() {
    const shots = state.cameraShots;
    $('#camera-shots').hidden = shots.length === 0;
    $('#camera-shots').innerHTML = shots.map((shot, index) => `<button type="button" class="camera-shot" data-camera-shot="${index}" aria-label="Foto ${index + 1} verwerfen" title="Verwerfen"><img src="${shot.url}" alt=""></button>`).join('');
    $('#camera-done').disabled = shots.length === 0;
    $('#camera-done').textContent = shots.length ? `${shots.length} ${shots.length === 1 ? 'Foto' : 'Fotos'} einfügen` : 'Einfügen';
}

export async function cancelCamera() {
    const count = state.cameraShots.length;
    if (count && !await askConfirmation({ title: 'Aufnahmen verwerfen', message: `${count} ${count === 1 ? 'Foto wird' : 'Fotos werden'} nicht eingefügt.`, confirmLabel: 'Verwerfen' })) return;
    closeCamera();
}

export async function finishCamera() {
    const files = state.cameraShots.map(shot => shot.file);
    closeCamera();
    if (files.length) await addPhotoFiles(files);
}

export async function capturePhoto() {
    const track = state.cameraStream?.getVideoTracks()[0];
    if (!track || state.capturing) return;
    // takePhoto braucht auf Android bis zu einer Sekunde; ein zweites Auslösen in dieser Zeit wird ignoriert.
    state.capturing = true;
    $('#camera-shutter').disabled = true;
    $('#camera-flash').classList.remove('is-flashing');
    void $('#camera-flash').offsetWidth;
    $('#camera-flash').classList.add('is-flashing');
    try { await takeCameraShot(track); } finally { state.capturing = false; $('#camera-shutter').disabled = false; }
}

export async function takeCameraShot(track) {
    let blob;
    if ('ImageCapture' in window) {
        try { blob = await new ImageCapture(track).takePhoto(); } catch (error) { console.warn('ImageCapture-Fallback:', error); }
    }
    if (!blob) {
        const video = $('#camera-video');
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth; canvas.height = video.videoHeight;
        canvas.getContext('2d').drawImage(video, 0, 0);
        blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .95));
    }
    if (!blob || !state.cameraStream) return;
    const file = new File([blob], `kamera_${Date.now()}.${blob.type.includes('png') ? 'png' : 'jpg'}`, { type: blob.type });
    state.cameraShots.push({ file, url: URL.createObjectURL(file) });
    renderCameraShots();
}
