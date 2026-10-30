export const APP_VERSION = '2.1.0';
export const SCHEMA_VERSION = 2;
export const LEGACY_SCHEMA_MAX = 3;
export const DB_NAME = 'schachtprotokollNext';
export const DB_VERSION = 2;
export const TRASH_RETENTION_DAYS = 30;
// Nach so vielen Tagen ohne vollständiges Projekt-Backup (ZIP oder JSON) erinnert die App daran.
export const BACKUP_REMINDER_DAYS = 7;
// Notbremse für das Öffnen der Datenbank. Ein blockiertes Upgrade oder Löschen in
// einem anderen Fenster lässt jede weitere open()-Anfrage endlos offen: Sie erhält
// weder onsuccess noch onerror noch onblocked. Ohne diese Grenze wartet die App ewig.
export const DB_OPEN_TIMEOUT_MS = 8000;
// Welche Kamera «Kamera öffnen» verwendet:
// 'mobile-system' – auf Android und iOS die Kamera-App des Geräts (Bildverarbeitung, Blitz, Zoom), sonst die eingebaute
// 'system'        – überall die Kamera-App bzw. Dateiauswahl des Geräts
// 'builtin'       – überall die eingebaute Kamera mit Serienaufnahme (braucht HTTPS)
export const CAMERA_MODE = 'mobile-system';

export const STATUS = Object.freeze({
    NEW: 'neu',
    EDITING: 'in_bearbeitung',
    EXPORTED: 'exportiert'
});

// Fuse kennt nur einen Tag-Stil; die Status unterscheiden sich über das Icon.
export const STATUS_ICONS = Object.freeze({
    [STATUS.NEW]: 'plus',
    [STATUS.EDITING]: 'pencil-box',
    [STATUS.EXPORTED]: 'check'
});

export const STATUS_LABELS = Object.freeze({
    [STATUS.NEW]: 'Neu',
    [STATUS.EDITING]: 'In Bearbeitung',
    [STATUS.EXPORTED]: 'Exportiert'
});

export const SECTION_DEFAULTS = Object.freeze({
    deckel: true,
    schacht: true,
    leitungen: true,
    zustand: true,
    skizze: true,
    fotos: true
});

// label: kurzer Name für Schrittliste und Schrittauswahl (ohne Umbruch); title: Überschrift im Schritt und in der Kontrolle.
export const STEPS = Object.freeze([
    { number: 1, id: 'allgemein', label: 'Allgemein', title: 'Allgemeine Angaben', always: true },
    { number: 2, id: 'deckel', label: 'Deckel', title: 'Deckel und Zugänglichkeit' },
    { number: 3, id: 'schacht', label: 'Schacht', title: 'Schacht und Sohle' },
    { number: 4, id: 'leitungen', label: 'Leitungen', title: 'Leitungen' },
    { number: 5, id: 'zustand', label: 'Zustand', title: 'Zustandsprüfung' },
    { number: 6, id: 'skizze', label: 'Skizze', title: 'Skizze' },
    { number: 7, id: 'fotos', label: 'Fotos', title: 'Fotos' },
    { number: 8, id: 'kontrolle', label: 'Kontrolle', title: 'Kontrolle', always: true }
]);

export const ZUSTAND_GRUPPEN = Object.freeze([
    ['schacht', 'Schacht', ['keine_mangel', 'uberdeckt', 'kann_nicht_geoffnet_werden']],
    ['schachtdeckel', 'Schachtdeckel', ['keine_mangel', 'verschraubt', 'defekt']],
    ['schachtdeckelrahmen', 'Schachtdeckelrahmen', ['keine_mangel', 'mangelhaft_untermortelt', 'gerissen', 'lose', 'versetzt']],
    ['schachthals', 'Schachthals', ['keine_mangel', 'schlecht_verputzt', 'ausgebrochen', 'gerissen', 'versetzt']],
    ['schachtrohr', 'Schachtrohr', ['keine_mangel', 'fugen_schlecht_verputzt', 'ausgebrochen', 'gerissen', 'versetzt']],
    ['steigleiter_steigeisen', 'Steigleiter / Steigeisen', ['keine_mangel', 'verrostet', 'fehlt']],
    ['bankett_durchlaufrinne', 'Bankett / Durchlaufrinne', ['keine_mangel', 'ausgewaschen', 'kein_bankett', 'schlecht_ausgebildet', 'ausgebrochen']],
    ['grundwassereinbruch', 'Grundwassereinbruch', ['keine_mangel', 'bankett', 'sohle', 'schachtrohr']],
    ['anschlusse', 'Anschlüsse', ['keine_mangel', 'verkalkt', 'schlecht_eingefuhrt', 'nicht_verputzt', 'wurzeleinwuchs']],
    ['einlauf_hauptleitung', 'Einlauf (Hauptleitung)', ['keine_mangel', 'verkalkt', 'undicht', 'nicht_verputzt', 'wurzeleinwuchs']],
    ['auslauf_hauptleitung', 'Auslauf (Hauptleitung)', ['keine_mangel', 'verkalkt', 'undicht', 'nicht_verputzt', 'wurzeleinwuchs']]
]);

export const OPTION_LABELS = Object.freeze({
    keine_mangel: 'keine Mängel', uberdeckt: 'überdeckt', kann_nicht_geoffnet_werden: 'kann nicht geöffnet werden',
    verschraubt: 'verschraubt', defekt: 'defekt', mangelhaft_untermortelt: 'mangelhaft untermörtelt',
    gerissen: 'gerissen', lose: 'lose', versetzt: 'versetzt', schlecht_verputzt: 'schlecht verputzt',
    ausgebrochen: 'ausgebrochen', fugen_schlecht_verputzt: 'Fugen schlecht verputzt', verrostet: 'verrostet',
    fehlt: 'fehlt', ausgewaschen: 'ausgewaschen', kein_bankett: 'kein Bankett',
    schlecht_ausgebildet: 'schlecht ausgebildet', bankett: 'Bankett', sohle: 'Sohle', schachtrohr: 'Schachtrohr',
    verkalkt: 'verkalkt', schlecht_eingefuhrt: 'schlecht eingeführt', nicht_verputzt: 'nicht verputzt',
    wurzeleinwuchs: 'Wurzeleinwuchs', undicht: 'undicht'
});
