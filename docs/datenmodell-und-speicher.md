# Datenmodell, Speicher und offene Verbesserungen

Stand: 2026-10-31, Branch `astro-migration`. Grundlage ist eine Code-Analyse von `src/lib/db.js`, `model.js`, `config.js` und der Anbindung in `src/lib/app/`. Dieses Dokument hält die Beschreibung, die Bewertung und die offenen Aufgaben fest.

ER-Diagramm (Artifact, privat): https://claude.ai/artifact/7USdmWxyotRzaUzZJ1XGM1

## 1. Datenbank

Die App hat kein Backend. Alle Daten liegen in **IndexedDB** im Browser des Geräts (Offline-PWA). Datenbankname `schachtprotokollNext`, `DB_VERSION = 2`, `SCHEMA_VERSION = 2`.

| Store | Key | Indizes | Inhalt |
|---|---|---|---|
| `projects` | `id` | `nummer`, `updatedAt` | aktive Projekte |
| `records` | `id` | `updatedAt`, `status`, `projectId` | aktive Schacht-Protokolle |
| `trash` | `id` | `deletedAt`, `projectId` | gelöschte Schächte |
| `projectTrash` | `id` | `deletedAt`, `nummer` | gelöschte Projekte |
| `settings` | `key` | – | Key-Value-Einstellungen |

`status` ist ein Überbleibsel: Das Feld wurde aus dem Modell entfernt (`normaliseRecord` streift es ab), der Index existiert noch.

Nur die Theme-Wahl liegt in `localStorage` (Geräteeinstellung).

## 2. Entitäten

Beziehung: **Projekt 1 : n Schacht**, verknüpft über `record.projectId`. IDs sind UUID v4 (`createId`, mit Fallback auf `getRandomValues` für HTTP im LAN).

### Projekt
`id`, `schemaVersion`, `name` (Pflicht), `nummer` (eindeutig, ohne Beachtung der Gross- und Kleinschreibung, auch gegenüber dem Papierkorb), `auftraggeber`, `gemeinde`, `beschreibung`, `startdatum`, `enddatum` (nicht vor dem Start), `createdAt`, `updatedAt`.

### Schacht (Record)
Ein verschachteltes Dokument pro Schacht, gegliedert nach den 8 Formularschritten:

- **Meta:** `id`, `projectId`, `schemaVersion`, `currentStep` (1–8), `enabledSections` (deckel, schacht, leitungen, zustand, skizze, fotos), `createdAt`, `updatedAt`
- **`allgemein`:** gemeinde, strasse, nummer (eindeutig pro Projekt), parzelle, aufnahmedatum, visum, notiz
- **`deckel`:** form, durchmesser, material, verschluss, oberflaechenzulauf, zugaenglichkeit, baujahr
- **`schacht`:** typ, medium, material, dimension, sohle, einstieg, einstieghilfe, eigentuemer, baujahr, zustand
- **`leitungen[]`:** `id`, `nr`, `richtung`, `tiefe`, `profil`, `material`, `nennweite`, `funktion`, `art`, `betrieb`, `hydraulik`, `notiz`. `nr` wird je Richtung neu gezählt (E1, E2, A1, Ü1) in `numberLines`.
- **`zustandspruefung`:** `gruppen` (11 Prüfgruppen auf Listen angekreuzter Schlüssel, z. B. `keine_mangel`) und `schadenstufe`
- **`skizze`:** `strokes[]`, `grid`, `image` (Blob), `description`
- **`fotos[]`:** `{id, name, type, order, blob}`

Fotos und Skizzenbild liegen als **Blob direkt im Record**. Es gibt keinen Medien-Store.

### Papierkorb
Gelöschte Einträge erhalten `deletedAt` und liegen 30 Tage in `trash` bzw. `projectTrash` (`TRASH_RETENTION_DAYS`). `cleanupTrash` löscht danach endgültig.

Beim Löschen eines Projekts wandern seine Schächte mit `projectDeleteState` in den Papierkorb:
- `'active'`: Schacht war aktiv und kommt mit dem Projekt zurück.
- `'trash'`: Schacht war schon vorher gelöscht, bleibt im Papierkorb und behält sein altes `deletedAt` (`projectDeletePreviousDeletedAt`).

Ein einzelner Schacht lässt sich nur wiederherstellen, wenn sein Projekt existiert.

### Settings
- `backups`: Map `projectId → ISO-Zeitstempel` des letzten Backups
- `sectionPreset`: zuletzt gewählte Bereichs-Auswahl
- `suggestions`: Vorschläge (Gemeinde, Strasse, Parzelle, Visum) aus dem zuletzt gespeicherten Schacht

## 3. Konsistenz, Migration, Export

- **Transaktionen:** Alles über mehrere Stores läuft atomar (Projekt löschen und wiederherstellen, endgültig löschen, Schächte verschieben, Import).
- **Migration v1 → v2:** Ergänzt `projectId` und die neuen Stores. Alte Schächte landen im Projekt «Bestehende Schächte».
- **Normalisierung:** `normaliseRecord` und `normaliseProject` füllen fehlende Felder mit Defaults.
- **Altformat-Import:** `migrateLegacyRecord` wandelt das flache Schema 1–3 ins verschachtelte um, Base64-Bilder werden zu Blobs.
- **Robustheit:** `openDatabase` hat einen Timeout von 8 s (`DB_OPEN_TIMEOUT_MS`), falls ein anderer Tab das Upgrade blockiert.
- **Validierung:** `validationHints` liefert nur Hinweise und blockiert nichts. Ausgeblendete Bereiche erzeugen keine Hinweise.
- **Export:** JSON (mit Projekt und Records, optional mit Medien), ZIP (Excel, je Schacht JSON, PDF, Fotos, Skizze, `manifest.json`), einzelne PDF und Excel.

## 4. Grenzen des heutigen Designs

- Daten leben pro Browser und Gerät, ohne Sync und ohne Mehrbenutzerbetrieb.
- Löscht jemand die Browserdaten, sind die Daten weg.
- Eindeutigkeit von Projekt- und Schachtnummer und die `projectId`-Beziehung prüft nur die Anwendung.

## 5. Daten auf dem Gerät statt im Browser

Eine reine Web-App darf nicht frei aufs Dateisystem schreiben. Optionen:

| Option | Nutzen | Einschränkung |
|---|---|---|
| `navigator.storage.persist()` | keine automatische Räumung durch den Browser | Daten bleiben im Browser |
| File System Access API (`showDirectoryPicker`) | Backup-Ordner im Dateimanager | nur Chrome und Edge, auf Android nur neuere Versionen; nicht Safari, iOS, Firefox |
| OPFS | echte Dateien, schnell bei Blobs | immer noch Browser-Speicher, unsichtbar |
| Native Hülle (Capacitor, Tauri) | echter Gerätespeicher oder SQLite | App-Paket und Verteilung pro Plattform |

**Entscheid für gemischte Plattformen (Geräte sind «diverse Software»):** In Schichten bauen.
1. Alle Geräte: IndexedDB bleibt Arbeitsdatenbank, `persist()`, Installation auf dem Homescreen.
2. Wo die API existiert: Backup-Ordner, in den die App automatisch schreibt. Sonst bleibt der ZIP/JSON-Export über das Teilen-Menü.
3. Nur bei hartem Anspruch (Daten auf allen Geräten ausserhalb des Browsers): native Hülle oder Server-Sync.

Offene Frage an den Kunden: Dürfen Daten in eine Cloud? Das entscheidet über einen späteren Server-Sync.

## 6. Bewertung durch externes Review und Abgleich mit dem Code

Ein externes Review (nur auf Basis der Beschreibung) wurde gegen den Code geprüft.

### Bereits umgesetzt (Review hat es übersehen)
- **`persist()` und `estimate()`:** `src/lib/app/feedback.js:81` und `:99`. Offen ist nur der Hinweis auf iOS ohne Installation (`display-mode: standalone`); dazu gibt es keinen Treffer im Code.
- **Backup-Erinnerung:** `backupStatus()` in `model.js` zählt nur Records mit `updatedAt` nach dem letzten Backup.

### Berechtigt
1. **Medien vom Record trennen (hoch).** `navigation.js:13` lädt mit `recordsAll()` und `trashAll()` alle Fotos aller Schächte in den Speicher. `recordPut` (`form.js:47`, `:224`) schreibt bei jedem Autosave den ganzen Record samt Blobs.
   - Vorschlag: Store `media` mit `{ id, recordId, kind: 'foto' | 'skizze', order, name, type, blob }` und Index `recordId`. Im Record bleibt `fotos: [{ id, name, order }]`, optional ein `thumb`.
   - Das Skizzenbild lässt sich aus `strokes` neu rendern und wäre ein Cache.
   - Records und Media lassen sich in einer Transaktion schreiben.
2. **Eindeutigkeit per Index (mittel).** `nummerKey` (getrimmt, klein geschrieben) mit `unique: true` in `projects`. In `records` ein Index `['projectId', 'nummerKey']` mit `unique: true`. Vorher auf bestehende Duplikate prüfen, sonst scheitert das Upgrade. Die Prüfung gegen den Papierkorb bleibt in der Logik.
3. **Indizes bereinigen (mittel).** `status` per `deleteIndex` entfernen, Index `['projectId', 'updatedAt']` ergänzen.
4. **Mehrere Tabs absichern (mittel).** Weder `BroadcastChannel` noch eine Revisionsprüfung vorhanden. Vorschlag: Feld `revision` im Record, Prüfung beim Speichern in der Transaktion, Konflikt melden. Alternativ `BroadcastChannel`.
5. **Ausgeblendete Bereiche (niedrig).** Das PDF respektiert `enabledSections` (`export.js:309` ff.). Zu prüfen: Excel und JSON.

### Teilweise berechtigt
6. **Stabile Leitungsnummern.** `numberLines` zählt `nr` bei jeder Normalisierung neu. Löschen oder Umsortieren verschiebt die Nummern. Das ist nur ein Problem, wenn Notizen, Skizzen oder Fotos auf «E2» verweisen oder die Nummer auf dem Papierprotokoll steht. Die Leitung hat schon eine stabile `id`. **Vor einer Änderung bei den Anwendern nachfragen.**
7. **Codes statt Beschriftungen.** Die Zustandsprüfung speichert schon Schlüssel. Auswahlfelder wie das Deckelmaterial speichern den Anzeigetext (`Step2Deckel.astro:9`). Risiko klein, relevant erst bei einer Umbenennung.
8. **Vorschläge breiter abstützen.** Komfortfunktion, keine Datenmodell-Frage.

### Abwägung Papierkorb
Getrennte Stores halten Abfragen auf aktive Daten einfach, erschweren aber die Eindeutigkeit über aktive und gelöschte Daten. Die Alternative `deletedAt` im selben Store mit Index braucht in jeder Abfrage einen Filter. Das bestehende Design bleibt vertretbar.

## 7. Empfohlene Reihenfolge

1. **Medien-Store trennen** zusammen mit dem Index-Upgrade auf `DB_VERSION = 3` (Punkte 1 bis 3). Beides braucht dieselbe Migration. Vorher einen Plan schreiben, weil bestehende Felddaten betroffen sind. Anpassungen nötig in `db.js`, `model.js`, `photos.js`, `export.js`, `transfer.js`, Papierkorb und Tests.
2. **Mehrere-Tabs-Schutz** (Punkt 4).
3. **Backup-Ordner** (File System Access API, mit Fallback auf den bestehenden Export) und **iOS-Hinweis** zur Installation. Berührt grob `db.js`, `transfer.js`, `export.js` und einen neuen Dialog.
4. **Leitungsnummern** erst nach Rückfrage.

## 8. Offene Fragen
- Dürfen Daten in eine Cloud (Server-Sync)?
- Welche Geräte und Browser sind im Feld im Einsatz? Das bestimmt, wie weit der Backup-Ordner trägt.
- Stehen die Leitungsnummern auf dem Papierprotokoll, oder verweisen Notizen und Skizzen darauf?
- Gelten die ausgeblendeten Bereiche auch in Excel und JSON?
