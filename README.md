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

- Projektübersicht mit Suche, Standard-Projektdaten und Backup-Erinnerung
- projektbezogene Schacht-Erfassung; Schacht-Nummern dürfen Buchstaben enthalten und werden nicht vorbelegt
- Einzel- und Sammelverschiebung von Schächten zwischen Projekten
- Schachtübersicht mit Suche, Sortierung, aufklappbaren Filtern und Mehrfachauswahl
- Öffnen per Doppelklick (Maus) bzw. Tippen (Touch) auf Projektkarte, Schacht- oder Leitungszeile
- Leitungsnummern je Richtung: E1, E2 … (Einlauf), A1 … (Auslauf), Ü1 … (Überlauf)
- Zustandsprüfung als Zeilenliste; Schadenstufe mit Hinweis «Wird durch GeP Ing. ausgefüllt»
- ein Export-Dialog für Auswahl oder ganzes Projekt
- achtstufiges Formular ohne Pflichtfelder
- Autosave und Wiederaufnahme beim zuletzt bearbeiteten Schritt
- Papierkorb mit 30 Tagen Aufbewahrung
- Originalfotos aus Kamera oder Galerie; auf Android und iOS über die Kamera-App des Geräts (mit «Weiteres Foto»), sonst eingebaute Kamera mit Serienaufnahme – umschaltbar über `CAMERA_MODE` in `src/lib/config.js`
- Fotos im Vollbild mit Wischen, Sortieren per Ziehen
- Skizze ohne Scrollen mit Raster, Farbmustern, Radiergummi (lässt das Raster stehen), Rückgängig und Wiederherstellen
- PDF-Vorschau; auf Android, wo Chrome keinen eingebauten PDF-Betrachter hat, über Teilen bzw. den PDF-Betrachter des Geräts
- Import bisheriger Projekt-JSONs, Komplett-ZIPs und JSON-Backups der bisherigen App bis Alt-Schema-Version 3
- vollständiges ZIP-Backup mit Originalmedien, Papierkörben und Einstellungen sowie Projekt-Backup
- Backupprüfung mit Prüfsummen und Wiederherstellung mit Rücksetzung bei Abbruch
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

Die Daten liegen unverschlüsselt im jeweiligen Browserprofil. Ein anderes Browserprofil oder eine andere App-Adresse hat einen eigenen Bestand. Das Löschen der Website-Daten entfernt die lokalen Datensätze. Regelmässige Backups sind erforderlich.

Die neue Sicherung verwendet weiterhin die bestehende Arbeitsdatenbank ohne Medienmigration. Temporäre Importdaten liegen in `schachtprotokollNextBackupTemporary`. Übertragungssperre und Rücksetzprotokoll verwenden reservierte Schlüssel `__backup/` in `settings`; diese internen Daten werden nicht mitgesichert. Die Übersicht lädt Zusammenfassungen, der geöffnete Schacht seine vollständigen Daten und Medien.

## Import

Der Import erkennt neue ZIP-Backups, bisherige Komplett-ZIPs, Projekt-JSONs und JSON-Backups der bisherigen App bis Alt-Schema-Version 3. Projekt-Backups stellen Projekte und Schächte anhand ihrer IDs wieder her. Nicht betroffene Daten bleiben bestehen. Unterschiedliche IDs mit widersprüchlichen Projekt- oder Schachtnummern führen zum Abbruch. Ältere Backups ohne Projektdaten werden in ein neues Projekt importiert, das nach der Datei benannt ist. Frühere Lagewerte werden beim Altformat bewusst verworfen.

Bei Teilsicherungen alle `.spbackup-part`-Dateien und die zugehörige `.parts.json` gemeinsam auswählen. Die Dateireihenfolge in der Auswahl spielt keine Rolle. Einzeln ausgewählte `backup.json`- oder Manifestdateien sind keine vollständige Sicherung.

Vor Änderungen am Arbeitsbestand werden sämtliche Dateien, Prüfsummen, IDs und Medienzuordnungen geprüft. Die Übernahme erfolgt schachtweise mit einem Rücksetzprotokoll. Ein Fehler oder Abbruch setzt begonnene Änderungen zurück. Nach einem Browserabbruch wird die Rücksetzung beim nächsten Start fortgesetzt; gegebenenfalls zuerst eine Minute auf das Ablaufen der Übertragungssperre warten. Wiederhergestellte Papierkorbeinträge erhalten eine neue Aufbewahrungsfrist von 30 Tagen, ihre ursprünglichen Löschzeitpunkte und Projektlöschzustände bleiben erhalten.

«Backup prüfen» liest die Sicherung ohne Übernahme ihrer Aufnahmen und Projekte. Der Backupnachweis wird aktualisiert, wenn der Sicherungszeitpunkt bekannt ist und alle aktuellen Schacht-IDs des jeweiligen Projekts enthalten sind.

## Datensicherung

«Vollständiges Backup» in der Projektübersicht sichert alle Projekte, aktiven Schächte, beide Papierkörbe, Anwendungseinstellungen und die gewählte Darstellung. «Projekt-Backup (ZIP)» im Exportdialog sichert das ganze aktuelle Projekt einschliesslich zugehörigem Papierkorb. Die Schachtauswahl betrifft die übrigen Exporte.

Originalfotos, Skizzenbilder, bearbeitbare Skizzenstriche, Reihenfolge, IDs, Zeitpunkte, Zusatzfelder und ausgeblendete Bereiche bleiben erhalten. Die Medien werden einmal als Binärdateien abgelegt. Das Format verwendet relative Verweise innerhalb des ZIPs:

```text
Backup_<Datum>_<ID>.zip
├── backup.json                  # Formatversion, Sicherungsumfang, Mengen und Zeitpunkt
├── manifest.ndjson              # Pfade, Dateigrössen und SHA-256-Prüfsummen
├── complete.json                # Abschlussnachweis und Manifest-Prüfsumme
├── projects/<Projekt-ID>.json
├── records/<Schacht-ID>.json
├── trash/projects/<Projekt-ID>.json
├── trash/records/<Schacht-ID>.json
├── settings/<Schlüssel>.json
└── media/<Schacht-ID>/           # Originalfotos und Skizzenbild
```

Die Formatversion ist unabhängig von der Datenmodellversion. Unbekannte Versionen, fehlende Dateien, doppelte IDs und abweichende Prüfsummen werden abgewiesen. Es werden jeweils ein Schacht und Medienblöcke von höchstens 256 KiB verarbeitet. Der Arbeitsspeicher für Metadaten hängt zusätzlich von Dateianzahl und Grösse des einzelnen Schachtdatensatzes ab; einzelne JSON-Dateien sind auf 64 MiB begrenzt.

Unterstützt der Browser direktes Dateischreiben, wird das ZIP fortlaufend gespeichert. Sonst wird, falls verfügbar, eine temporäre OPFS-Datei erstellt und zum Download angeboten. Ohne beide Funktionen entstehen höchstens 32 MiB grosse `.spbackup-part`-Dateien und eine abschliessende `.parts.json`. Alle Teile sind für die Wiederherstellung erforderlich. Eine fertige Gesamtdatei wird dabei nicht im JavaScript-Speicher zusammengesetzt.

Downloads haben kein zuverlässiges Abschlussereignis. Deshalb gilt ein bereitgestellter Download zunächst als ungeprüft. Direktes erfolgreiches Dateischreiben oder eine erfolgreiche Backupprüfung kann die Erinnerung zurücksetzen. OPFS-Dateien sind Zwischenablagen im Browserspeicher; ältere temporäre Exporte werden bei einem späteren Export nach einem Tag bereinigt.

Vor der ersten Verwendung alle weiteren Tabs mit einer älteren App-Version schliessen. Die App-Adresse und das Browserprofil bei einem Update beibehalten. Für grosse Bestände die neue Datensicherung verwenden; PDF, Excel und «ZIP komplett» bleiben zusätzliche Dokumentationsexporte.

## Export

- projektbezogene PDF-Vorschau und Einzel- oder Sammel-PDF
- separates PDF pro Schacht als ZIP
- XLSX mit den festgelegten Tabellen für Schächte, Leitungen, Zustand und Fotos
- JSON-Backup inklusive Medien als Kompatibilitätsformat, schachtweise erzeugt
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

Bei gleichen Dateinamen oder fehlenden Schachtnummern erhalten die Ordner eindeutige Zusätze. `schacht.json` enthält Fotos und Skizze ebenfalls, damit die Datei nach dem Entpacken einzeln importiert werden kann. Durch diese doppelte Ablage wird dieser Dokumentationsexport grösser. Der Import kann das komplette ZIP über sein Projektmanifest einlesen.

Die festgelegte Excel-Datei enthält die vier Tabellenblätter `Schächte`, `Leitungen`, `Zustand` und `Fotos`. Bereichsschalter und Skizzenangaben sind darin bewusst ausgeschlossen. Im Blatt `Schächte` steht ein Schacht pro Zeile. Überlange Zelltexte werden an der Excel-Zellgrenze gekürzt; vollständige Inhalte bleiben in den Backups erhalten. Fotos und Skizzenbilder liegen als Dateien im Komplett-ZIP, Excel enthält keine eingebetteten Bilder. Fotopfade beziehen sich auf die Struktur des entpackten Komplett-ZIP.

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
npm run test:backup:stress        # Grössentests mit 100 MiB, 500 MiB und 1 GiB synthetischen Medien
npm run check:backup -- "Pfad"   # ZIP oder entpacktes altes Komplett-ZIP ohne Änderungen prüfen
```

Der Browser-Runner startet einen lokalen Webserver und ein Wegwerf-Browserprofil; über `BROWSER=/pfad/zum/browser` lässt sich Firefox oder ein Chromium-Browser vorgeben. Er liefert die App aus `dist/`, die Testseiten aus `tests/` und die Module roh aus `src/lib/`. Die Browsertests laufen mit Service Worker; er liefert nur die App-Dateien aus seinem Cache. Die Abnahmecheckliste für alles, was sich nicht automatisieren lässt, steht in `tests/ABNAHME.md`.

Der Update-Test verwendet ein eigenes Chromium-Profil und einen lokalen Testserver. `CHROMIUM_BROWSER` kann den Pfad zu Chrome, Chromium oder Edge setzen. `npm run test:update -- legacy` prüft zusätzlich den Übergang von einer älteren App-Version.

Der Grössentest verwendet ebenfalls ein isoliertes Profil und prüft die Bytegleichheit aller wiederhergestellten Medien. Messwerte stehen in `tests/results/backup-stress.json`. Die JavaScript-Heap-Messung umfasst weder den gesamten Browserprozess noch Betriebssystem- und Blob-Caches. Die Desktopmessung ersetzt die Abnahme auf dem Samsung Tab Active 3 nicht.

Das Prüfskript schreibt keine Quelldateien um. Exit-Code `0` bedeutet bestanden, `2` meldet ein ungültiges oder unvollständiges Backup. Alte Archive ohne SHA-256 erlauben nur die jeweils verfügbaren Prüfungen. Teilsicherungen werden über «Backup prüfen» in der App geprüft.

Reine Text- und Statusanzeigen sind optional: Ihr Entfernen aus dem Markup darf den übrigen Ablauf nicht unterbrechen. Für neue optionale Anzeigen stehen `optional()` und `setOptionalText()` in `src/lib/app/dom.js` bereit. Bedienelemente, Eingabefelder und sicherheitsrelevante Bestätigungen bleiben für ihre jeweilige Funktion erforderlich. `npm run test:update -- optional` prüft den Ablauf mit entfernten Anzeigen.

## Drittbibliotheken

- jsPDF 4.2.1, MIT-Lizenz
- jsPDF-AutoTable 5.0.8, MIT-Lizenz
- SheetJS Community Edition 0.18.5, Apache-2.0-Lizenz
- lokaler ZIP-Writer aus der bestehenden App
- zip.js 2.25.0, BSD-3-Clause-Lizenz
- @noble/hashes 2.4.0, MIT-Lizenz
- @streamparser/json 0.0.26, MIT-Lizenz

Alle Laufzeitdateien sind lokal eingebunden bzw. werden beim Build mitgebündelt. `scripts/build-backup-vendor.mjs` erstellt vor Entwicklung und Build das gemeinsame lokale Backupmodul für App und Tests. Die App lädt im Betrieb keine Bibliotheken aus dem Internet.
