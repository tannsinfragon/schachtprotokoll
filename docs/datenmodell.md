# Datenmodell Schachtprotokoll Next

Ein Projekt umfasst beliebig viele Schachtprotokolle. Jeder Schacht gehört über `projectId` zu genau einem Projekt. Ein Protokoll enthält die Aufnahme, alle Leitungen, die Zustandsprüfung, die Skizze und die Fotos. Die App speichert das ganze Protokoll als ein Dokument in IndexedDB. [Modell](../src/lib/model.js) · [Datenbank](../src/lib/db.js)

## Beziehungen

```mermaid
erDiagram
    PROJEKT ||--o{ PROTOKOLL : umfasst
    PROTOKOLL ||--|| ALLGEMEIN : enthaelt
    PROTOKOLL ||--|| DECKEL : beschreibt
    PROTOKOLL ||--|| SCHACHT : beschreibt
    PROTOKOLL ||--o{ LEITUNG : enthaelt
    PROTOKOLL ||--|| ZUSTANDSPRUEFUNG : enthaelt
    PROTOKOLL ||--|| SKIZZE : enthaelt
    SKIZZE ||--o{ STRICH : enthaelt
    PROTOKOLL ||--o{ FOTO : enthaelt
    PROJEKT {
        string id PK
        string name
        string nummer
    }
    PROTOKOLL {
        string id PK
        string projectId FK
        int currentStep
    }
```

Die Verbindung zwischen Projekt und Protokoll ist eine Referenz, die die Anwendung verwaltet. Die übrigen Beziehungen zeigen eingebettete Objekte und Listen. Neue Projekte, Schächte, Leitungen und Fotos erhalten UUIDs. Importe können vorhandene Zeichenketten als IDs übernehmen. Die fachlichen Nummern dienen zur Identifikation im Feld und können leer sein. [Modell](../src/lib/model.js) · [Import](../src/lib/backup/reader.js)

## Projekt und Schachtprotokoll

Projekt und Protokoll führen je `id`, `schemaVersion`, `createdAt` und `updatedAt`. Die App erzeugt UTC-Zeitstempel. Ein Projekt enthält `name`, `nummer`, `auftraggeber`, `gemeinde`, `beschreibung`, `startdatum` und `enddatum`. Erfassungs- und Projektdaten haben im Formular das Format `JJJJ-MM-TT`. Für leere Text- und Datumsfelder verwendet die App die leere Zeichenkette. [Modell](../src/lib/model.js)

| Bereich im Protokoll | Inhalt und Bedeutung |
| --- | --- |
| `currentStep`, `enabledSections` | Der gespeicherte Schritt von 1 bis 8 dient als Rückfallwert. Beim Öffnen hat `schachtprotokoll.schritt.<ID>` aus `localStorage` Vorrang. Hinzu kommen sechs Bereichsschalter. Beim Anlegen sind alle Bereiche standardmässig aktiv. Ausgeblendete Bereiche behalten ihre Daten im JSON. |
| `allgemein` | Gemeinde, Strasse, Schachtnummer, Parzelle, Aufnahmedatum, Visum und Notiz. Die Schachtnummer ist Text und behält führende Nullen. |
| `deckel` | Form, Durchmesser in mm, Material, Verschluss, Oberflächenzulauf, Zugänglichkeit und Baujahr. |
| `schacht` | Typ, Medium, Material, Dimension, Sohle D- in cm, Einstieg, Einstiegshilfe, Eigentümer, Baujahr und allgemeiner Zustand. Dimensionen wie `900/1100` und Tiefen wie `1,25` werden als Text geführt. |
| `leitungen[]` | Je Leitung eine stabile `id`, die berechnete `nr`, Richtung, Tiefe in cm, Profil, Material, Nennweite in mm, Funktion, Medium (`art`), Betrieb, Hydraulik und Notiz. |
| `zustandspruefung` | `gruppen` ordnet jeder bearbeiteten Prüfgruppe eine Liste gewählter Befundcodes zu, etwa `{"anschlusse":["verkalkt"]}`. Der Katalog umfasst elf Gruppen. Bei der Eingabe schliesst `keine_mangel` andere Befunde derselben Gruppe aus. `schadenstufe` enthält im Formular `""` oder eine Ziffer von `"1"` bis `"5"`. |
| `skizze` | Rasteranzeige (`grid`), Beschreibung, optionales Bild und geordnete Zeichenstriche. Jeder Strich enthält Werkzeug, Farbe, Breite und eine Folge von `{x, y}`-Punkten in Canvas-Koordinaten. |
| `fotos[]` | Je Foto ID, Dateiname, MIME-Typ, Position (`order`, ab 0) und Originaldatei als Blob. Beim Umsortieren aktualisiert die App die Liste und die Positionen. |

Leitungsnummern entstehen pro Schacht und Richtung in Listenreihenfolge, etwa `E1`, `A1`, `E2` und `Ü1`. Fehlt eine bekannte Richtung, bleibt `nr` leer. Beim Löschen einer Leitung können sich die Nummern der folgenden Leitungen ändern. [Leitungsdialog](../src/components/dialogs/LineDialog.astro) · [Nummerierung](../src/lib/model.js) · [Formularschritte](../src/components/steps/) · [Prüfgruppenkatalog](../src/lib/config.js) · [Skizze](../src/lib/sketch.js) · [Fotos](../src/lib/app/photos.js)

## Speicherschema

Die Arbeitsdatenbank heisst `schachtprotokollNext`. Die Datenbank hat Version `4`, das Datenmodell Version `2`. Die Primärschlüssel gelten je Store. Alle aufgeführten Sekundärindizes erlauben mehrfache Werte. [Konfiguration](../src/lib/config.js) · [Store- und Indexdefinitionen](../src/lib/db/connection.js)

| IndexedDB-Store | Schlüsselpfad | Sekundärindizes | Gespeicherter Wert |
| --- | --- | --- | --- |
| `projects` | `id` | `nummer`, `updatedAt` | Aktives Projekt |
| `records` | `id` | `updatedAt`, `projectId` | Aktives Schachtprotokoll mit Medien. Das Upgrade entfernt den früheren Index `status`. |
| `projectTrash` | `id` | `deletedAt`, `nummer` | Gelöschtes Projekt mit Löschzeitpunkt |
| `trash` | `id` | `deletedAt`, `projectId` | Gelöschtes Protokoll mit Löschzeitpunkt und gegebenenfalls dem Zustand vor der Projektlöschung |
| `settings` | `key` | — | `{key, value}` mit dem zum Schlüssel passenden Wert |

- **Papierkorb.** Beim Löschen eines Projekts wechseln Projekt und aktive Schächte gemeinsam in den Papierkorb. `projectDeleteState` unterscheidet zuvor aktive (`active`) und bereits gelöschte Schächte (`trash`). Beim Wiederherstellen kehren die zuvor aktiven Schächte ins Projekt zurück. Die übrigen behalten über `projectDeletePreviousDeletedAt` ihren ursprünglichen Löschzeitpunkt. Einen einzelnen Schacht kann die App nur in ein aktives Projekt zurückholen. Die Bereinigung verwendet eine Frist von 30 Tagen. Nach einem Backupimport verlängert `restoredTrashUntil` die Aufbewahrung importierter Papierkorbeinträge. [Papierkorb](../src/lib/db/trash.js) · [Wiederherstellung](../src/lib/backup/restore.js)
- **Einstellungen.** `sectionPreset`, `suggestions` und `listSort` speichern Bereichsauswahl, letzte Eingabevorschläge und Sortierung. `backups` und `backupEvidence` ordnen jedem gesicherten Projekt Zeitpunkt und Nachweis zu. Schlüssel mit Präfix `__backup/` dienen der Übertragungssperre, dem Rücksetzprotokoll und der Erfassung von Änderungen ohne verbleibenden Schacht. Die Darstellungswahl liegt in `localStorage` unter `schachtprotokoll.darstellung`. [Formular](../src/lib/app/form.js) · [Einstellungen](../src/lib/db/settings.js) · [Backupnachweis](../src/lib/app/backup.js) · [Schlüssel](../src/lib/backup/constants.js)
- **Integrität.** Der Projektdialog verlangt einen Namen und prüft die zeitliche Reihenfolge von Start und Ende. Die Schreibtransaktion prüft neue Projektnummern gegen aktive und gelöschte Projekte. Bei Schachtnummern meldet das Formular Duplikate innerhalb des Projekts. Beim Nummernvergleich ignoriert es äussere Leerzeichen sowie Gross- und Kleinschreibung. Die Wiederherstellung prüft eindeutige interne IDs und gültige Projektzuordnungen. Gleiche fachliche Nummern bleiben bei der Übernahme erhalten. [Prüfregeln](../src/lib/model.js) · [Schreibtransaktion](../src/lib/db/records.js) · [Wiederherstellung](../src/lib/backup/restore.js)

### Bearbeitungsstände und Aufbewahrung

Die internen Felder `_projectRevision` und `_recordRevision` unterscheiden Bearbeitungsstände auch bei identischen Zeitstempeln. Beim Speichern vergleicht die App die geöffnete Revision mit der gespeicherten und prüft die aktive Projektzuordnung in derselben Transaktion. Eine Konfliktkopie erhält eine neue Schacht-ID und neue Zeitstempel. Beim Export entfallen die internen Revisionen. [Schreibzugriff](../src/lib/db/records.js) · [Konfliktlösung](../src/lib/app/conflict.js) · [Backupformat](../src/lib/backup/format.js)

Für die Anzeige und die automatische Bereinigung gilt der spätere der beiden Zeitpunkte aus ursprünglichem Löschdatum plus 30 Tagen und `restoredTrashUntil`. Der ursprüngliche Löschzeitpunkt bleibt beim Import erhalten. [Anzeige](../src/lib/app/trash.js) · [Berechnung](../src/lib/db/trash.js)

## JSON-Schema anwenden

Das [JSON-Schema des Projektexports](./projektexport.schema.json) beschreibt Projekt-JSONs und die `schacht.json` im Übergabe-ZIP. Auf Dateiebene heisst die Modellversion `schema_version`, in Projekt und Protokoll `schemaVersion`. `projects` enthält das exportierte Projekt, `records` die ausgewählten Schächte. Bei einem direkten Aufruf ohne Projekt erzeugt `jsonBlob()` ein leeres Projektarray. Im Übergabeformat 2 ordnet `media` die Dateien über relative Pfade einem Foto oder der Skizze zu. [Projekt-JSON](../src/lib/export/json.js) · [Übergabe-ZIP](../src/lib/export/zip.js)

| Medium | IndexedDB | JSON mit Medien | JSON ohne Medien |
| --- | --- | --- | --- |
| Foto | `fotos[].blob` als Blob | `fotos[].data` als Base64-Daten-URL | Metadaten bleiben, `data` fehlt |
| Skizzenbild | `skizze.image` als Blob oder `null` | Daten-URL oder `null` | `null` |

Die [Schematests](../tests/schema-tests.mjs) erzeugen Projekt-JSON mit und ohne eingebettete Medien sowie ein Einzel-ZIP. Sie prüfen die JSON-Dateien mit Ajv für Draft 2020-12 und `ajv-formats`. Zusätzlich vergleichen sie Projekt-IDs, Fotoreferenzen und Originalbytes. Nach dem Build läuft die Prüfung mit `npm run test:node`. Das Schema lässt Zusatzfelder und ältere Auswahltexte zu. Die Anwendung prüft beim Import die internen IDs und die Zuordnung jeder `record.projectId` zu einer vorhandenen Projekt-ID datenübergreifend. [Export](../src/lib/export.js) · [Importprüfung](../src/lib/backup/restore.js)

Die vollständige ZIP-Datensicherung verwendet das eigene Format `schachtprotokoll-backup` in Formatversion `1`. Dort liegen Originalmedien als Dateien mit relativen Verweisen. Projektsicherungen umfassen auch den zugehörigen Papierkorb. Gesamtsicherungen enthalten beide Papierkörbe, Einstellungen und die Darstellung. Ältere flache JSON-Dateien der Schema-Versionen 1 bis 3 durchlaufen beim Import eine Migration. [Backupformat](../src/lib/backup/format.js) · [Importleser](../src/lib/backup/reader.js) · [Migration](../src/lib/model.js)
