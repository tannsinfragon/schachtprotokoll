# Schachtprotokoll Next

Statische, browserbasierte Progressive Web App zur lokalen Erfassung und Dokumentation von Abwasserschächten. Es gibt keinen Build-Schritt, keine Serverkomponente und keine Cloud-Datenhaltung.

## Start

Voraussetzung ist ein moderner Browser mit IndexedDB, Service Worker, Canvas, File API und MediaDevices.

```powershell
python -m http.server 8000
```

Anschliessend `http://localhost:8000/` öffnen. PWA-Installation, Kamera und Offline-Cache benötigen `localhost` oder HTTPS.

## Funktionen

- Schachtübersicht mit Suche, Filtern, Sortierung und Mehrfachauswahl
- achtstufiges Formular ohne Pflichtfelder
- Autosave und Wiederaufnahme beim zuletzt bearbeiteten Schritt
- Status `Neu`, `In Bearbeitung` und `Exportiert`
- Papierkorb mit 30 Tagen Aufbewahrung
- Originalfotos aus Kamera oder Galerie
- Skizze mit Raster, Farben, Radiergummi, Rückgängig und Wiederherstellen
- JSON-Import der bisherigen App bis Schema-Version 3
- PDF-, XLSX-, JSON- und vollständiger ZIP-Export
- heller und dunkler Modus
- Offline-Nutzung nach dem ersten vollständigen Laden

## Datenhaltung

IndexedDB-Datenbank: `schachtprotokollNext`

| Store | Inhalt |
| --- | --- |
| `records` | aktive Schächte und Originalmedien |
| `trash` | gelöschte Schächte mit Löschzeitpunkt |
| `settings` | Bereichsvoreinstellung, Sortierung, Vorschläge und Darstellung |

Die Daten liegen unverschlüsselt im jeweiligen Browserprofil. Ein Wechsel des Browserprofils oder das Löschen der Browserdaten entfernt die lokalen Datensätze. Regelmässige JSON- oder ZIP-Backups sind erforderlich.

## Import

Der Import erkennt Backups von `Schachtprotokoll Next` sowie JSON-Backups der bisherigen App bis Schema-Version 3. Frühere Lagewerte werden beim Import bewusst verworfen und nicht in das neue Datenmodell übernommen. Importierte Altbestände erhalten den Status `In Bearbeitung`.

## Export

- PDF-Vorschau und Einzel- oder Sammel-PDF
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

## Drittbibliotheken

- jsPDF 4.2.1, MIT-Lizenz
- jsPDF-AutoTable 5.0.8, MIT-Lizenz
- SheetJS Community Edition 0.18.5, Apache-2.0-Lizenz
- lokaler ZIP-Writer aus der bestehenden App

Alle Laufzeitdateien sind lokal eingebunden. Die App lädt im Betrieb keine Bibliotheken aus dem Internet.

