# Schachtprotokoll Next

Statische, browserbasierte Progressive Web App zur lokalen Erfassung und Dokumentation von Abwasserschächten. Die Oberfläche wird mit [Astro](https://astro.build) zu statischen Dateien gebaut (`dist/`); es gibt keine Serverkomponente und keine Cloud-Datenhaltung.

## Start

Voraussetzung ist Node.js ab Version 22 und ein moderner Browser mit IndexedDB, Service Worker, Canvas, File API und MediaDevices.

```sh
npm install
npm run dev                 # Entwicklung mit Neuladen, ohne Service Worker: http://localhost:4321/
npm run build               # statischer Build nach dist/
npm run preview -- --host   # gebauten Stand ausliefern, auch für Tablets im LAN
```

`dist/` ist der komplette Auslieferungsstand und kann auf jeden statischen Webserver kopiert werden. Liegt die App dort in einem Unterordner, beim Build den Pfad setzen: `BASE=/schachtprotokoll/ npm run build`.

PWA-Installation, Kamera, Offline-Cache und dauerhafter Speicher benötigen `localhost` oder HTTPS. Über eine LAN-Adresse wie `http://192.168.…:4321/` (z. B. vom Tablet aus) läuft die Erfassung, die App zeigt dann aber einen Hinweis, dass diese Funktionen fehlen; die Kamera fällt auf die Kamera-App des Geräts zurück.

`index.html?nosw` lädt den gebauten Stand ohne Service Worker und entfernt eine bestehende Registrierung, damit kein veralteter Cache-Stand weiter ausgeliefert wird. `?pdfteilen` erzwingt das Teilen des PDFs statt der Vorschau, wie es Android verwendet.

Der Service Worker liefert `index.html`, JavaScript und CSS aus dem Offline-Cache. Die Integration `src/integrations/service-worker.mjs` schreibt ihn beim Build aus `src/sw/service-worker.template.js`: Dateiliste und `VERSION` (Hash über alle Dateien und die Worker-Vorlage) entstehen automatisch. Erkennt die App online eine neue Version, erscheint «Update installieren». Beim Auslösen werden offene Änderungen zuerst gespeichert und die App neu geladen.

Auf der externen SSD legt macOS zu jeder Datei eine AppleDouble-Datei `._…` an. `npm run dev` und `npm run build` entfernen sie vorher (`scripts/clean-appledouble.mjs`), weil Astro sie sonst als Seiten oder Module lesen würde.

## Funktionen

- Projektübersicht mit Suche, Standard-Projektdaten und Statusauswertung
- projektbezogene Schacht-Erfassung; Schacht-Nummern dürfen Buchstaben enthalten und werden nicht vorbelegt
- Einzel- und Sammelverschiebung von Schächten zwischen Projekten
- Schachtübersicht mit Suche, Sortierung, aufklappbaren Filtern und Mehrfachauswahl
- Öffnen per Doppelklick (Maus) bzw. Tippen (Touch) auf Projektkarte, Schacht- oder Leitungszeile
- Leitungsnummern je Richtung: E1, E2 … (Einlauf), A1 … (Auslauf), Ü1 … (Überlauf)
- Zustandsprüfung als Zeilenliste; Schadenstufe mit Hinweis «Wird durch GeP Ing. ausgefüllt»
- ein Export-Dialog für Auswahl oder ganzes Projekt
- achtstufiges Formular ohne Pflichtfelder
- Autosave und Wiederaufnahme beim zuletzt bearbeiteten Schritt
- Status `Neu`, `In Bearbeitung` und `Exportiert`
- Papierkorb mit 30 Tagen Aufbewahrung
- Originalfotos aus Kamera oder Galerie; auf Android und iOS über die Kamera-App des Geräts (mit «Weiteres Foto»), sonst eingebaute Kamera mit Serienaufnahme – umschaltbar über `CAMERA_MODE` in `src/lib/config.js`
- Fotos im Vollbild mit Wischen, Sortieren per Ziehen
- Skizze ohne Scrollen mit Raster, Farbmustern, Radiergummi (lässt das Raster stehen), Rückgängig und Wiederherstellen
- PDF-Vorschau; auf Android, wo Chrome keinen eingebauten PDF-Betrachter hat, über Teilen bzw. den PDF-Betrachter des Geräts
- JSON-Import der bisherigen App bis Schema-Version 3
- PDF-, XLSX-, JSON- und vollständiger ZIP-Export
- Darstellung Hell, Dunkel (folgt ohne eigene Wahl dem System) und Sonne (kontrastreich für direktes Sonnenlicht) im BKW-Engineering-Erscheinungsbild
- Tastaturkürzel am Desktop (`?` zeigt die Übersicht)
- Offline-Nutzung nach dem ersten vollständigen Laden

## Datenhaltung

IndexedDB-Datenbank: `schachtprotokollNext`

| Store | Inhalt |
| --- | --- |
| `projects` | aktive Projekte und Projektdaten |
| `projectTrash` | gelöschte Projekte mit Löschzeitpunkt |
| `records` | aktive Schächte und Originalmedien |
| `trash` | gelöschte Schächte mit Löschzeitpunkt |
| `settings` | Bereichsvoreinstellung, Sortierung und Vorschläge |

Jeder Schacht ist über `projectId` genau einem Projekt zugeordnet. Beim Upgrade bestehender Installationen werden vorhandene Schächte dem Sammelprojekt `Bestehende Schächte` zugewiesen.

Projekte können jederzeit gelöscht werden. Das Projekt und seine Schächte werden gemeinsam für 30 Tage aufbewahrt. Bei der Wiederherstellung werden zuvor aktive Schächte wiederhergestellt; zuvor gelöschte Schächte bleiben im Papierkorb.

Die Daten liegen unverschlüsselt im jeweiligen Browserprofil. Ein Wechsel des Browserprofils oder das Löschen der Browserdaten entfernt die lokalen Datensätze. Regelmässige JSON- oder ZIP-Backups sind erforderlich.

## Import

Der Import erkennt Projekt-Backups von `Schachtprotokoll Next` sowie JSON-Backups der bisherigen App bis Schema-Version 3. Projekt-Backups stellen Projekte und Schächte anhand ihrer IDs wieder her. Ältere Backups ohne Projektdaten werden in ein neues Projekt importiert, das nach der Datei benannt ist. Frühere Lagewerte werden bewusst verworfen. Importierte Altbestände erhalten den Status `In Bearbeitung`.

## Export

- projektbezogene PDF-Vorschau und Einzel- oder Sammel-PDF
- separates PDF pro Schacht als ZIP
- XLSX mit Schacht- und Projektangaben sowie separaten Tabellen für Leitungen, Zustand, Fotos, Skizzenpunkte und Rohdaten
- JSON-Backup inklusive Medien
- Komplett-ZIP mit JSON, Originalfotos, Skizze, PDF, XLSX und Manifest

Das Komplett-ZIP ist pro Projekt und Schacht aufgebaut:

```text
Projekt_<Projektnummer>_<Projektname>/
├── manifest.json
├── uebersicht.xlsx
└── Schacht_<Schachtnummer>/
    ├── Schacht_<Schachtnummer>.pdf
    ├── schacht.json
    └── Bilder_Skizze/
        ├── foto_01.png
        └── skizze.png
```

Bei gleichen Dateinamen oder fehlenden Schachtnummern erhalten die Ordner eindeutige Zusätze. `schacht.json` enthält Fotos und Skizze ebenfalls, damit die Datei nach dem Entpacken einzeln importiert werden kann. Durch diese doppelte Ablage wird das ZIP grösser. Der Import erwartet JSON-Dateien; ZIP-Dateien müssen zuerst entpackt werden.

Die Excel-Datei enthält die Tabellenblätter `Schächte`, `Leitungen`, `Zustand`, `Fotos`, `Skizzenpunkte`, `Projekt` und `Rohdaten`. Im Blatt `Schächte` steht weiterhin ein Schacht pro Zeile. Zusätzliche oder sehr lange Textwerte stehen vollständig und bei Bedarf aufgeteilt im Blatt `Rohdaten`. Fotos und Skizzenbilder liegen als Dateien im Komplett-ZIP; Excel enthält dazu Angaben und relative Dateipfade, keine eingebetteten Bilder. Bei einem einzelnen Excel-Export verweisen diese Pfade auf die Struktur eines entsprechend entpackten Komplett-ZIP.

Die Excel-Spalte `RecordID` verbindet Projektnummer und Schachtnummer, zum Beispiel `001_0007`. Fehlt eine der Nummern, bleibt die RecordID leer. Mehrfach vergebene RecordIDs innerhalb des Exports sind im Blatt `Schächte` gekennzeichnet. Bei Änderungen der Nummern ändert sich diese sichtbare Kennung; die interne `Schacht-ID` bleibt für Zuordnung und Wiederherstellung bestehen.

## Projektstruktur

```text
.
├── astro.config.mjs
├── src/
│   ├── pages/index.astro          # setzt Ansichten und Dialoge zusammen
│   ├── layouts/AppShell.astro     # <head>, Banner, Skripte
│   ├── components/
│   │   ├── views/                 # Projekte, Schachtübersicht, Papierkorb, Formular
│   │   ├── steps/                 # Formularschritte 1–8
│   │   ├── dialogs/
│   │   └── SegmentedField.astro
│   ├── lib/                       # App-Logik als reines JavaScript: config, db, export, model, sketch
│   │   ├── app.js                 # Start, Ereignisbindung, Service Worker
│   │   └── app/                   # Oberfläche nach Bereichen: state, dom, feedback, navigation, form, projects,
│   │                              # overview, trash, lines, photos, transfer, interaction
│   ├── styles/global.css
│   ├── sw/service-worker.template.js
│   └── integrations/service-worker.mjs
├── public/                        # boot.js, manifest.json, assets/ (Logo, Schriften, Icons, vendor/)
├── scripts/clean-appledouble.mjs
└── tests/
```

## Tests

```sh
npm test                          # Build, dann Node- und Browsertests
node tests/node-tests.mjs         # Modell- und Strukturprüfungen gegen dist/index.html, ohne Browser
node tests/run-browser-tests.mjs  # Logik-, Datenbank-, Oberflächen- und Exporttests im headless Browser (braucht dist/)
npm run test:update               # Update, Speicherschutz und Offline-Neustart im headless Chromium (braucht dist/)
```

Der Browser-Runner startet einen lokalen Webserver und ein Wegwerf-Browserprofil; über `BROWSER=/pfad/zum/browser` lässt sich Firefox oder ein Chromium-Browser vorgeben. Er liefert die App aus `dist/`, die Testseiten aus `tests/` und die Module roh aus `src/lib/`. Die Browsertests laufen mit Service Worker; er liefert nur die App-Dateien aus seinem Cache. Die Abnahmecheckliste für alles, was sich nicht automatisieren lässt, steht in `tests/ABNAHME.md`.

Der Update-Test verwendet ein eigenes Chromium-Profil und einen lokalen Testserver. `CHROMIUM_BROWSER` kann den Pfad zu Chrome, Chromium oder Edge setzen. `npm run test:update -- legacy` prüft zusätzlich den Übergang von einer älteren App-Version.

Reine Text- und Statusanzeigen sind optional: Ihr Entfernen aus dem Markup darf den übrigen Ablauf nicht unterbrechen. Für neue optionale Anzeigen stehen `optional()` und `setOptionalText()` in `src/lib/app/dom.js` bereit. Bedienelemente, Eingabefelder und sicherheitsrelevante Bestätigungen bleiben für ihre jeweilige Funktion erforderlich. `npm run test:update -- optional` prüft den Ablauf mit entfernten Anzeigen.

## Drittbibliotheken

- jsPDF 4.2.1, MIT-Lizenz
- jsPDF-AutoTable 5.0.8, MIT-Lizenz
- SheetJS Community Edition 0.18.5, Apache-2.0-Lizenz
- lokaler ZIP-Writer aus der bestehenden App

Alle Laufzeitdateien sind lokal eingebunden bzw. werden beim Build mitgebündelt. Die App lädt im Betrieb keine Bibliotheken aus dem Internet.
