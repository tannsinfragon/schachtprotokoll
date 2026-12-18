# Schachtprotokoll Next

Statische, browserbasierte Progressive Web App zur lokalen Erfassung und Dokumentation von Abwasserschächten. Die Oberfläche wird mit [Astro](https://astro.build) zu statischen Dateien gebaut (`dist/`); es gibt keine Serverkomponente und keine Cloud-Datenhaltung.

Der [Review zur Felderfassung mit priorisierter Aufgabenliste](docs/review-felderfassung.md) dokumentiert die Prüfergebnisse, umgesetzten Korrekturen und offenen Aufgaben.

Der [Arbeitsstand](docs/weiterarbeiten.md) hält fest, wie die Geräteprüfung nach einer Unterbrechung weitergeht.

## Start

Für den Build wird Node.js ab 22.23.4 benötigt. Die automatisierten Prüfungen verwenden Node.js 24. Die App benötigt einen modernen Browser mit IndexedDB, Service Worker, Canvas, File API und MediaDevices.

```sh
npm ci
npm run dev                 # Entwicklung mit Neuladen, ohne Service Worker: http://localhost:4321/
npm run build               # statischer Build nach dist/
npm run preview -- --host   # gebauten Stand ausliefern, auch für Tablets im LAN
```

`dist/` ist der komplette Auslieferungsstand und kann auf jeden statischen Webserver kopiert werden. Liegt die App dort in einem Unterordner, beim Build den Pfad setzen: `BASE=/schachtprotokoll/ npm run build`.

PWA-Installation, Kamera, Offline-Cache und dauerhafter Speicher benötigen `localhost` oder HTTPS. Über eine LAN-Adresse wie `http://192.168.…:4321/` (z. B. vom Tablet aus) läuft die Erfassung, die App zeigt dann aber einen Hinweis, dass diese Funktionen fehlen; die Kamera fällt auf die Kamera-App des Geräts zurück.

`index.html?nosw` entfernt die Service-Worker-Registrierung des aktuellen App-Pfads und setzt die Registrierung für diesen Aufruf aus. Die Cache-Reparatur entfernt zusätzlich die zugehörigen Offline-Dateien. Andere App-Pfade und die IndexedDB bleiben erhalten. `?pdfteilen` erzwingt das Teilen des PDFs statt der Vorschau, wie es Android verwendet.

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

Das [Datenmodell](docs/datenmodell.md) beschreibt Entitäten, Beziehungen und IndexedDB-Stores. Das [JSON-Schema](docs/projektexport.schema.json) dient zur Prüfung exportierter Projektdateien und einzelner `schacht.json`.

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

Die Daten liegen unverschlüsselt im jeweiligen Browserprofil. Andere Browserprofile und andere Ursprünge (Protokoll, Host oder Port) haben eigene Bestände. Zwei Installationen auf unterschiedlichen Pfaden desselben Ursprungs teilen sich die Datenbank. Ihre Offline-Caches sind getrennt. Das Löschen der Website-Daten entfernt die lokalen Datensätze. Regelmässige Backups sind erforderlich.

Die neue Sicherung verwendet weiterhin die bestehende Arbeitsdatenbank ohne Medienmigration. Temporäre Importdaten liegen in `schachtprotokollNextBackupTemporary`. Übertragungssperre und Rücksetzprotokoll verwenden reservierte Schlüssel `__backup/` in `settings`; diese internen Daten werden nicht mitgesichert. Die Übersicht lädt Zusammenfassungen, der geöffnete Schacht seine vollständigen Daten und Medien.

### Bearbeitung in mehreren Fenstern

Speichert ein anderes Fenster denselben Schacht, bleibt der abgewiesene Entwurf im Formular offen. «Änderungen vergleichen» zeigt die Feldwerte, Leitungen, Fotos und die Skizze beider Fassungen. «Als Kopie speichern» legt den Entwurf mit neuer Schacht-ID und derselben Schachtnummer im gewählten Projekt ab. Wurde das ursprüngliche Projekt gelöscht, muss ein aktives Ziel gewählt werden. Gibt es kein aktives Projekt mehr, lässt sich eines anlegen.

«Aktuellen Stand laden» verwirft die lokalen Änderungen erst nach Bestätigung. Bei einem gelöschten Schacht steht nur das Sichern als Kopie zur Verfügung. «Abbrechen» lässt den Entwurf im Fenster. Vor dem Schliessen den Konflikt lösen, da der Entwurf nur im aktuellen Fenster vorliegt.

Beim Wechsel in eine andere App startet das Speichern offener Änderungen ohne die übliche Wartezeit. Ein erzwungenes Beenden des Browsers kann den Vorgang unterbrechen.

## Import

Der Import erkennt ZIP-Backups, Übergabe-ZIPs, Projekt-JSONs und JSON-Backups der bisherigen App bis Alt-Schema-Version 3. Die Wiederherstellung ordnet Projekte und Schächte über ihre internen IDs zu. Doppelte fachliche Nummern bleiben erhalten. Die App zeigt Überschreibungen und Nummernkollisionen beim Zusammenführen vor der Übernahme. Ältere Backups ohne Projektdaten werden in ein neues Projekt importiert, das nach der Datei benannt ist.

Bei Teilsicherungen alle `.spbackup-part`-Dateien und die zugehörige `.parts.json` gemeinsam auswählen. Die Dateireihenfolge in der Auswahl spielt keine Rolle. Einzeln ausgewählte `backup.json`- oder Manifestdateien sind keine vollständige Sicherung.

Vor Änderungen am Arbeitsbestand werden sämtliche Dateien, Prüfsummen, IDs und Medienzuordnungen geprüft. Die Übernahme erfolgt schachtweise mit einem Rücksetzprotokoll. Ein Fehler oder Abbruch setzt begonnene Änderungen zurück. Nach einem Browserabbruch wird die Rücksetzung beim nächsten Start fortgesetzt; gegebenenfalls zuerst eine Minute auf das Ablaufen der Übertragungssperre warten. Wiederhergestellte Papierkorbeinträge erhalten eine neue Aufbewahrungsfrist von 30 Tagen, ihre ursprünglichen Löschzeitpunkte und Projektlöschzustände bleiben erhalten.

«Backup prüfen» kontrolliert die Sicherungsdatei. Für einen lokalen Sicherungsnachweis müssen der Sicherungszeitpunkt bekannt sein und Projektkopf, aktive Schächte, Papierkorb und Originalmedien mit dem aktuellen Bestand übereinstimmen. Bei einem gültigen Archiv mit abweichendem Projektstand bleibt der bisherige Nachweis erhalten. Nach einer Wiederherstellung leitet die App den Nachweis für vollständig enthaltene Projekte aus dem tatsächlich eingespielten Archiv ab.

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

Die Formatversion ist unabhängig von der Datenmodellversion. Unbekannte Versionen, fehlende Dateien, doppelte IDs und abweichende Prüfsummen werden abgewiesen. Projekt-Backups lesen die Schächte über den Projektindex in Seiten von bis zu 16 Datensätzen. Der Export schreibt die Medien eines Schachts in Blöcken von höchstens 256 KiB. Ein Backup unterstützt bis zu 50'000 Dateien einschliesslich Kopf, Manifest und Abschluss. Einzelne JSON-Datensätze sind auf 64 MiB begrenzt.

«Backup prüfen» berechnet für jedes Originalmedium die SHA-256-Prüfsumme direkt beim Lesen. Bei Sicherungen im Format 1 belegt die temporäre Datenbank dafür nur Platz für Metadaten und Prüfnachweise. Die Wiederherstellung legt die Medienblöcke temporär ab und setzt jedes Original bei der Übernahme in den Schacht einmal zusammen.

Unterstützt der Browser direktes Dateischreiben, wird das ZIP fortlaufend gespeichert. Sonst wird, falls verfügbar, eine temporäre OPFS-Datei erstellt und zum Download angeboten. Ohne beide Funktionen entstehen höchstens 32 MiB grosse `.spbackup-part`-Dateien und eine abschliessende `.parts.json`. Alle Teile sind für die Wiederherstellung erforderlich. Eine fertige Gesamtdatei wird dabei nicht im JavaScript-Speicher zusammengesetzt.

Downloads haben kein zuverlässiges Abschlussereignis. Deshalb gilt ein bereitgestellter Download zunächst als ungeprüft. Direktes erfolgreiches Dateischreiben oder eine Backupprüfung mit übereinstimmendem Projektstand kann die Erinnerung zurücksetzen. OPFS-Dateien dienen als Zwischenablage im Browserspeicher. Ältere temporäre Exporte werden bei einem späteren Export nach einem Tag bereinigt.

Vor der ersten Verwendung alle weiteren Tabs mit einer älteren App-Version schliessen. Die App-Adresse und das Browserprofil bei einem Update beibehalten. Für grosse Bestände die neue Datensicherung verwenden; PDF, Excel und «ZIP komplett» bleiben zusätzliche Dokumentationsexporte.

## Export

Der [Review zur Felderfassung](docs/review-felderfassung.md#messwerte-zu-export-und-datensicherung) enthält die Messwerte für grosse Archive.

- projektbezogene PDF-Vorschau und Einzel- oder Sammel-PDF
- separates PDF pro Schacht als ZIP
- XLSX mit den festgelegten Tabellen für Schächte, Leitungen, Zustand und Fotos
- JSON-Backup inklusive Medien als Kompatibilitätsformat, schachtweise erzeugt
- Komplett-ZIP mit JSON, Originalfotos, Skizze, PDF, XLSX und Manifest
- Einzelschacht-ZIP mit JSON, Originalfotos, Skizze und Manifest

«ZIP komplett» schreibt eine ZIP-Datei für alle markierten Schächte. Ohne Markierung enthält sie alle aktiven Schächte im geöffneten Projekt. Jeder Schacht hat einen eigenen Ordner. Excel und Manifest gelten für das gesamte Archiv.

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

Bei gleichen Dateinamen oder fehlenden Schachtnummern erhalten die Ordner eindeutige Zusätze. Im Übergabeformat 2 verweist die Medienliste in `schacht.json` relativ auf `Bilder_Skizze/`. Jedes Original liegt einmal im ZIP. Bei genau einem Schacht im Exportumfang steht zusätzlich «Einzelschacht (ZIP)» zur Verfügung. Für beide Varianten beim Import das ZIP auswählen. Ältere ZIPs und JSON-Dateien mit eingebetteten Medien bleiben importierbar.

Bei PDF, Excel, JSON und Übergabe-ZIP liest die App den aktuellen Projektstand unter einer Übertragungssperre. Wurde ein ausgewählter Schacht in einem anderen Fenster verschoben oder gelöscht, bricht der Export mit einem Hinweis ab. Ohne Auswahl liest die App alle aktuell aktiven Schächte des Projekts. Das Projekt-JSON erhält auch importierte Zusatzfelder der Fotos.

Die festgelegte Excel-Datei enthält die vier Tabellenblätter `Schächte`, `Leitungen`, `Zustand` und `Fotos`. Bereichsschalter und Skizzenangaben sind darin bewusst ausgeschlossen. Im Blatt `Schächte` steht ein Schacht pro Zeile. Überlange Zelltexte werden an der Excel-Zellgrenze gekürzt; vollständige Inhalte bleiben in den Backups erhalten. Fotos und Skizzenbilder liegen als Dateien im Komplett-ZIP, Excel enthält keine eingebetteten Bilder. Fotopfade beziehen sich auf die Struktur des entpackten Komplett-ZIP.

Die Excel-Spalte `RecordID` verbindet Projektnummer und Schachtnummer, zum Beispiel `001_0007`. Fehlt eine der Nummern, bleibt die RecordID leer. Mehrfach vergebene RecordIDs innerhalb des Exports sind im Blatt `Schächte` gekennzeichnet. Bei Änderungen der Nummern ändert sich diese sichtbare Kennung; die interne `Schacht-ID` bleibt für Zuordnung und Wiederherstellung bestehen.

Excel erhält eindeutig numerische Tiefen und Nennweiten als Zahlen. Kennungen mit führenden Nullen und kombinierte Nennweiten wie `200/300` bleiben Text.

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
│   ├── lib/
│   │   ├── app.js                 # Start der Anwendung
│   │   ├── app/                   # Oberfläche, Ereignisse, Konfliktlösung und Updates
│   │   ├── db.js, db/             # IndexedDB, Abfragen, Projekte, Schächte und Papierkorb
│   │   ├── export.js, export/     # PDF, Excel, JSON, Übergabe-ZIP und Downloads
│   │   ├── backup/                # Sicherung, Prüfung, Import und Wiederherstellung
│   │   └── config.js, model.js, sketch.js
│   ├── styles/                    # global.css legt die Reihenfolge der Teilmodule fest
│   ├── sw/service-worker.template.js
│   └── integrations/service-worker.mjs
├── public/                        # boot.js, manifest.json, assets/ (Logo, Schriften, Icons, vendor/)
├── scripts/clean-appledouble.mjs
└── tests/
```

## Tests

```sh
npm test                          # Build, Typprüfung, Node- und Browsertests
npm run test:types                # JavaScript mit TypeScript und JSDoc prüfen
npm run test:node                 # Modell, Struktur, Sicherungen, JSON-Schema und Datenbank (braucht Build)
npm run test:browser              # Sechs Browsersuiten (braucht Build)
npm run test:tablet               # Touch, Stift, Kamera-Rückgabe, App-Wechsel, Offline-Backup (braucht Build)
npm run test:update               # Zwei Tabs, Update, Offline-Neustart und Exporte (braucht Build)
npm run test:media                # Prüfsumme und Bildaufbereitung für ein 4-MiB-Foto (braucht Build)
npm run test:backup:stress        # Grössentests mit 100 MiB, 500 MiB und 1 GiB synthetischen Medien
npm run test:backup:stress -- --no-save  # Messwerte nur im Terminal, bestehende Berichte bleiben erhalten
npm run test:export:stress        # «ZIP komplett», drei Exporte mit je 500 MiB nach OPFS
node tests/run-browser-tests.mjs --export-stress=blob  # «ZIP komplett» als einzelner Blob-Download ohne OPFS
node tests/run-browser-tests.mjs --record-benchmark=desktop  # Schacht öffnen und Text automatisch speichern
node tests/run-browser-tests.mjs --record-benchmark=tablet   # Gleicher Ablauf im gedrosselten Galaxy-Tab-Active3-Profil
npm run test:device               # Messserver für das über USB verbundene Feldtablet (braucht Build)
npm run test:wifi                 # QR-Code, Messung auf iPad oder Android und Vergleich auf dem PC
npm run test:wifi:check           # WLAN-Ablauf lokal mit Chrome prüfen
npm run test:package              # Testseite als ZIP für einen internen HTTPS-Webserver
npm run test:compare -- "Pfad"    # Messbericht importieren und mit den bisherigen Läufen vergleichen
npm run check:backup -- "Pfad"   # ZIP oder entpacktes altes Komplett-ZIP ohne Änderungen prüfen
```

Der [Browser-Runner](tests/run-browser-tests.mjs) startet einen lokalen Webserver. Er liefert die App aus `dist/`, die Testseiten aus `tests/` und die Module aus `src/lib/`. In Chrome und Edge öffnet Playwright pro Suite einen eigenen leeren Browserkontext. Die App-Daten der anderen Testsuiten sind darin nicht sichtbar. `BROWSER` legt die ausführbare Browserdatei fest. Firefox und die Grössenmessungen verwenden separate temporäre Profile. Mit `node tests/run-browser-tests.mjs --suite=test-runner --disk-profile` lassen sich Browserende und Profilbereinigung getrennt messen.

Der [Update-Test](tests/update-tests.mjs) nutzt einen lokal installierten Chrome, Chromium oder Edge. `CHROMIUM_BROWSER` kann den Pfad setzen. Zwei Tabs prüfen einen Speicherkonflikt. Anschliessend schaltet der Test das Netzwerk aus, stoppt den Server und prüft den Neustart sowie den ersten PDF- und Excel-Download. `npm run test:update -- legacy` prüft den Übergang von einer älteren App-Version.

Der [GitHub-Workflow](.github/workflows/ci.yml) führt bei Push und Pull Request `npm ci`, `npm test`, die Tablet-Simulation, den lokalen WLAN-Prüflauf und die drei Update-Varianten aus. Die [Grössentests](.github/workflows/stress.yml) starten separat unter **Actions → Grössentests → Run workflow**. Die [Abnahme auf dem Feldgerät](tests/ABNAHME.md) bleibt eine manuelle Prüfung.

Der Grössentest verwendet ein isoliertes Profil. Er misst Export, Prüfung und Wiederherstellung separat und vergleicht jedes wiederhergestellte Medium mit dem SHA-256-Wert des Originals. Die JavaScript-Heap-Werte sind Stichproben während dieser drei Vorgänge. Der ZIP64-Grenztest lässt sich nach dem Build mit `python tests/zip64-grenzen.py` ausführen. Er prüft den Archivinhalt mit Pythons ZIP-Leser. [Messwerte](tests/results/backup-stress.json) · [Tablet-Simulation](docs/review-felderfassung.md#4-leistung-auf-dem-feldtablet)

### Tablet prüfen

Der [Tablet-Test](tests/tablet-flow.mjs) simuliert Touch-Eingaben in Chrome bei 960 × 600 CSS-Pixeln. Er prüft den ersten Tipp nach einer Eingabe, eine zweite Berührung beim Zeichnen, die Rückgabe einer Bilddatei über den Android-Kameraeingang, den App-Wechsel mit 40 Fotos und den Offline-Neustart. Ein zweiter leerer Browserkontext stellt das vollständige Backup wieder her. Der Test vergleicht Foto-IDs, Reihenfolge, Prüfsummen, Skizzenbild und Striche. Die physische Kamera, der Stift und die Bildschirmtastatur gehören zur [Geräteabnahme](tests/ABNAHME.md).

#### iPad und Android über WLAN

1. PC und Tablet mit demselben vertrauenswürdigen lokalen Netz verbinden. Am PC im Projektordner `npm run test:wifi` ausführen. Bei mehreren Netzwerken die angezeigte private Adresse auswählen, zum Beispiel `npm run test:wifi -- --host=192.168.1.20`.
2. Die im Terminal angezeigte PC-Adresse mit `127.0.0.1` am PC öffnen. Den QR-Code mit dem Tablet scannen. Auf dem iPad Safari, auf Android Chrome in einem normalen Tab verwenden.
3. Gerätemodell und Browser eintragen und «Messung starten» antippen. Den Bildschirm eingeschaltet und die Seite im Vordergrund lassen. Nach einem Aufwärmlauf pro Fall folgen je fünf Messungen mit 0, 5 und 40 Fotos.
4. Auf «15 Messungen auf dem PC gespeichert» warten. Bei Verbindungsproblemen die Seite offen lassen und «Ergebnisse erneut senden» wählen. Ein wiederholter Versand desselben Laufs erzeugt keine zweite Datei.
5. Für ein weiteres Gerät denselben QR-Code verwenden. Die PC-Seite zeigt pro Lauf die Mediane für Öffnen, Eingabeverarbeitung, Schreiben und Zeit bis zur Speicherbestätigung. Die letzte Spalte enthält auch die geplante Wartezeit von 500 ms.
6. Mit `Strg+C` im Terminal beenden. Die nächste Sitzung erzeugt einen neuen QR-Code und liest frühere Ergebnisse aus `tests/results/devices/`. Diese lokalen JSON-Dateien sind von Git ausgeschlossen. Zum Übertragen auf einen anderen PC den Ordner separat sichern.

Der [WLAN-Server](tests/wifi/server.mjs) verwendet HTTP mit einer zufälligen Sitzungsadresse. Die Übertragung ist unverschlüsselt. Der [Testbuild](tests/wifi/build.mjs) hat eine eigene Datenbank je Lauf. Die 45 synthetischen Fotos zu je 4 MiB entstehen auf dem Tablet. Nach dem Lauf wird die Messdatenbank gelöscht. Der PC erhält Geräteangaben, Browserkennung, Zeitstempel und Messwerte. Nur der PC kann die Vergleichsseite öffnen.

**Falls sich der QR-Code nicht öffnen lässt**

1. Die aktuelle PC-Seite und die angezeigte Laufzeit prüfen. Jeder Neustart erzeugt einen neuen QR-Code. Die Adresse mit `127.0.0.1` ist nur für den PC bestimmt.
2. Die auf der PC-Seite angezeigte kurze Adresse mit `/ping` in Safari auf dem Tablet eingeben. Der Verbindungstest gibt keine Sitzungsadresse oder Messdaten zurück. Sobald der Aufruf den Server erreicht, zeigt die PC-Seite nach spätestens einer Aktualisierung die Uhrzeit des letzten externen Aufrufs.
3. Bei «PC erreichbar» den aktuellen QR-Code scannen oder die vollständige Testadresse darunter öffnen. Wenn der PC keinen Aufruf anzeigt, die gewählte Netzwerkkarte, die Trennung der Geräte im Gastnetz und die eingehenden Firewall-Regeln für den Testport prüfen.
4. Für einen festen Testport `npm run test:wifi -- --port=8787 --minutes=120` verwenden. Ist eine [Firewallfreigabe](https://learn.microsoft.com/de-de/windows/security/operating-system-security/network-security/windows-firewall/rules) nötig, durch die Administration auf Node.js, das private Netzwerk, die PC-Adresse, den TCP-Testport und die IP des Tablets für die Testdauer begrenzen.

Für den Offline-Neustart und die Kamera die [separate Geräteabnahme](tests/ABNAHME.md) mit der regulären App über vertrauenswürdiges HTTPS durchführen.

Mit `npm run test:wifi -- --minutes=30` endet die Sitzung nach 30 Minuten automatisch. Ohne Zeitangabe bleibt sie bis zum Beenden des Befehls aktiv.

#### Test ohne direkte Verbindung zum PC

Wenn eine verwaltete Netzwerkrichtlinie direkte Verbindungen sperrt, Zscaler und Firewall eingeschaltet lassen. Die IT kann den Test auf einem freigegebenen internen HTTPS-Webserver bereitstellen.

1. Mit `npm run test:package` das lokale Archiv `schacht-geraetetest.zip` erzeugen. Es enthält eine Anleitung und die statische Testseite. Die IT stellt den Ordner `schacht-test` in einem eigenen zugriffsgeschützten Verzeichnis bereit.
2. Die bereitgestellte Adresse mit der Endung `/schacht-test/test.html` in Safari öffnen. Direkt in der ZIP-Vorschau funktioniert die Messung nicht.
3. Nach 15 Messungen «Messbericht als JSON speichern» antippen. Die Testseite lädt keine Messberichte hoch. Die Datei enthält Geräteangaben und Messwerte. Auch beim WLAN-Test ist dieser Download möglich, wenn der PC die Speicherung nicht bestätigt.
4. Die JSON-Datei über einen freigegebenen Weg auf den Rechner übertragen und mit `npm run test:compare -- "Pfad/zur/Datei.json"` einlesen. Der Befehl prüft den Bericht und legt ihn in `tests/results/devices/` ab. `npm run test:compare` zeigt die bisherigen Mediane an.

Der lokale Prüflauf `npm run test:wifi:check -- --package` verwendet das erzeugte ZIP und prüft den Download ohne Upload.

#### Android über USB

Die [Zeitmessung](tests/record-benchmark.js) auf dem Android-Gerät verwendet dieselben [synthetischen Testdaten](tests/record-measure.js).

1. Auf dem Rechner `npm run build` ausführen. Das Tablet per USB verbinden und mit `adb devices` die Verbindung prüfen.
2. `npm run test:device` starten. Der Runner zeigt den Befehl für die Portweiterleitung und eine Adresse mit Sitzungskennung an.
3. Den angezeigten `adb reverse`-Befehl in einem zweiten Terminal ausführen. Die vollständige Adresse in Chrome auf dem Tablet öffnen. Während der Messung die Seite im Vordergrund lassen.
4. Der Runner schreibt die 15 Messwerte nach `tests/results/record-device.json`. Die Testseite prüft vor Beginn, dass der Testursprung keine Arbeitsdatenbank enthält, und löscht anschliessend die eigene Testdatenbank. Die Portweiterleitung mit `adb reverse --remove tcp:<Port>` für den verwendeten Port entfernen.

Die Messung unterscheidet das Öffnen, die synchrone Eingabeverarbeitung, den Start und die Dauer der Schreibtransaktion sowie die Speicherbestätigung. `--no-save` gibt die Ergebnisse im Terminal aus und erhält vorhandene Messdateien. [Vergleich der Messungen](docs/review-felderfassung.md#4-leistung-auf-dem-feldtablet)

Das Prüfskript schreibt keine Quelldateien um. Exit-Code `0` bedeutet bestanden, `2` meldet ein ungültiges oder unvollständiges Backup. Alte Archive ohne SHA-256 erlauben nur die jeweils verfügbaren Prüfungen. Teilsicherungen werden über «Backup prüfen» in der App geprüft.

Reine Text- und Statusanzeigen sind optional: Ihr Entfernen aus dem Markup darf den übrigen Ablauf nicht unterbrechen. Für neue optionale Anzeigen stehen `optional()` und `setOptionalText()` in `src/lib/app/dom.js` bereit. Bedienelemente, Eingabefelder und sicherheitsrelevante Bestätigungen bleiben für ihre jeweilige Funktion erforderlich. `npm run test:update -- optional` prüft den Ablauf mit entfernten Anzeigen.

## Drittbibliotheken

- jsPDF 4.2.1, MIT-Lizenz
- jsPDF-AutoTable 5.0.8, MIT-Lizenz
- SheetJS Community Edition 0.18.5, Apache-2.0-Lizenz
- zip.js 2.25.0, BSD-3-Clause-Lizenz
- @noble/hashes 2.4.0, MIT-Lizenz
- @streamparser/json 0.0.26, MIT-Lizenz

Alle Laufzeitdateien sind lokal eingebunden oder werden beim Build mitgebündelt. `scripts/build-backup-vendor.mjs` erstellt vor Entwicklung und Build das gemeinsame lokale Backupmodul für App und Tests. Der Service Worker speichert jsPDF, AutoTable und SheetJS bei der Installation. Die [Exportmodule](src/lib/export/libraries.js) führen sie erst beim ersten Gebrauch aus. Die App lädt im Betrieb keine Bibliotheken aus dem Internet.
