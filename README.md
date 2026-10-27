# Schachtprotokoll Next

Statische, browserbasierte Progressive Web App zur lokalen Erfassung und Dokumentation von Abwasserschächten. Es gibt keinen Build-Schritt, keine Serverkomponente und keine Cloud-Datenhaltung.

## Start

Voraussetzung ist ein moderner Browser mit IndexedDB, Service Worker, Canvas, File API und MediaDevices.

```powershell
python -m http.server 8000
```

Anschliessend `http://localhost:8000/` öffnen. PWA-Installation, Kamera, Offline-Cache und dauerhafter Speicher benötigen `localhost` oder HTTPS. Über eine LAN-Adresse wie `http://192.168.…:8000/` (z. B. vom iPad aus) läuft die Erfassung, die App zeigt dann aber einen Hinweis, dass diese Funktionen fehlen.

Für die Entwicklung lädt `http://localhost:8000/index.html?nosw` die App ohne Service Worker und entfernt eine bestehende Registrierung, damit kein veralteter Cache-Stand weiter ausgeliefert wird. Ohne den Parameter verhält sich die App auf `localhost` wie im Betrieb.

Der Service Worker liefert `index.html`, JavaScript und CSS immer aus demselben Versionsstand (`VERSION` in `service-worker.js`). Ein neuer Stand erreicht ein Gerät erst mit erhöhter `VERSION`: Ein Reload installiert ihn, danach lädt sich die App einmal selbst neu – ausser während einer Schacht-Bearbeitung oder mit ungespeicherten Eingaben.

## Funktionen

- Projektübersicht mit Suche, Standard-Projektdaten und Statusauswertung
- projektbezogene Schacht-Erfassung mit eigener Nummernfolge
- Einzel- und Sammelverschiebung von Schächten zwischen Projekten
- Schachtübersicht mit Suche, Sortierung, aufklappbaren Filtern und Mehrfachauswahl
- ein Export-Dialog für Auswahl oder ganzes Projekt
- achtstufiges Formular ohne Pflichtfelder
- Autosave und Wiederaufnahme beim zuletzt bearbeiteten Schritt
- Status `Neu`, `In Bearbeitung` und `Exportiert`
- Papierkorb mit 30 Tagen Aufbewahrung
- Originalfotos aus Kamera oder Galerie
- Skizze mit Raster, Farben, Radiergummi, Rückgängig und Wiederherstellen
- JSON-Import der bisherigen App bis Schema-Version 3
- PDF-, XLSX-, JSON- und vollständiger ZIP-Export
- helle Darstellung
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
- XLSX-Übersicht mit einer Zeile pro Schacht
- JSON-Backup inklusive Medien
- Komplett-ZIP mit JSON, Originalfotos, Skizze, PDF, XLSX und Manifest

## Projektstruktur

```text
.
├── index.html
├── styles.css
├── js/
│   ├── app.js
│   ├── config.js
│   ├── db.js
│   ├── export.js
│   ├── model.js
│   └── sketch.js
├── assets/
├── service-worker.js
├── manifest.json
└── tests/
```

## Tests

```sh
node tests/node-tests.mjs         # Modell- und Strukturprüfungen, ohne Browser
node tests/run-browser-tests.mjs  # Logik-, Datenbank- und Oberflächentests im headless Firefox
```

Der Browser-Runner startet einen lokalen Webserver und ein Wegwerf-Browserprofil; über `BROWSER=/pfad/zu/firefox` lässt sich der Browser vorgeben. Die Browsertests laufen mit Service Worker; er liefert nur die App-Dateien aus seinem Cache, die Testseiten kommen immer vom Server. `tests/db-tests.html`, `tests/ui-tests.html` und `tests/test-runner.html` können auch von Hand über einen lokalen Webserver geöffnet werden. Die Abnahmecheckliste für alles, was sich nicht automatisieren lässt, steht in `tests/ABNAHME.md`.

## Drittbibliotheken

- jsPDF 4.2.1, MIT-Lizenz
- jsPDF-AutoTable 5.0.8, MIT-Lizenz
- SheetJS Community Edition 0.18.5, Apache-2.0-Lizenz
- lokaler ZIP-Writer aus der bestehenden App

Alle Laufzeitdateien sind lokal eingebunden. Die App lädt im Betrieb keine Bibliotheken aus dem Internet.
