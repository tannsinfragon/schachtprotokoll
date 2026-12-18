# Review und Aufgaben für die Felderfassung

Stand des Reviews am 18. Dezember 2026. Grundlage ist die lokale Arbeitskopie auf Basis von `08dbb76` einschliesslich der damals noch nicht eingecheckten Änderungen. Hier stehen die aktuellen Aufgaben, die Prüfergebnisse und die Messwerte aus dem [früheren Review](../protokoll.md). Das [Datenmodell](datenmodell.md) beschreibt die gespeicherten Daten.

## Entscheidung und Prüfumfang

Astro, die statische Offline-PWA und IndexedDB bleiben die Grundlage. Die App behält ihre Originalfotos, die Unterscheidung zwischen Sicherung und Übergabe, ZIP64, SHA-256, das Rücksetzprotokoll, den Sonnenmodus und das bestehende BKW-Designsystem. Für die nächsten Schritte ist kein Server erforderlich.

Beim Review bestanden die [Modell- und Strukturtests](../tests/node-tests.mjs), vier [Backup-Audits](../tests/backup-audit-tests.mjs) und der [Update-Test mit Offline-Neustart](../tests/update-tests.mjs). Die sechs vorhandenen Browser-Testsuiten bestanden mit 104 Prüfungen gegen den vorhandenen Build. Wegen gesperrter Chrome-Profildateien unter Windows lief die Wiederholung über einen temporären Runner mit je einem eigenen lokalen Ursprung. Die drei folgenden Fehler wurden zusätzlich mit synthetischen Daten reproduziert. Auf einem physischen Feldtablet fand keine Messung statt.

## Umsetzungsstand vom 18. Dezember 2026

Die sieben Aufgaben in den Abschnitten 1 und 2 sind umgesetzt und im Browser geprüft. Abschnitt 3 dokumentiert die automatischen Prüfungen und die neue Modulstruktur. Die nächsten fachlichen Prüfungen auf dem Feldtablet stehen in Abschnitt 4.

| Prüfung | Ergebnis nach der Umsetzung |
| --- | --- |
| Build, [Modell und Struktur](../tests/node-tests.mjs), [Typprüfung](../tsconfig.check.json) | Bestanden. Die Strukturprüfung kontrolliert auch die bisherigen öffentlichen Funktionen für Datenbank und Export. |
| [Backup-Audits](../tests/backup-audit-tests.mjs), [Schema](../tests/schema-tests.mjs), [IndexedDB in Node](../tests/storage-tests.mjs) | Alle 10 Tests bestanden, davon 4 für Backups, 3 für das Schema und 3 für Datenbankzugriffe. |
| [Logik](../tests/tests.js), [Testisolation](../tests/isolation-tests.html), [Datenbank](../tests/db-tests.html) | 8, 9 und 15 Prüfungen bestanden |
| [Oberfläche](../tests/ui-tests.html) und [Backups](../tests/backup-tests.js) | 50 und 21 Prüfungen bestanden |
| [Exporte](../tests/export-tests.js) | 11 Prüfungen bestanden. Die Prüfung einer veralteten Auswahl erfolgt vor dem ersten Datenblock, damit Chromium die Meldung im JSON-Stream nicht durch «Failed to fetch» ersetzt. |
| [Update und Offline-Neustart](../tests/update-tests.mjs) | Standard, frühere Version und Variante ohne 29 optionale Anzeigen bestanden. Die Eingabe blieb erhalten. PDF und Excel liessen sich in allen Varianten erstmals offline herunterladen. |

Nach Abschnitt 1 bestanden 109 Browserprüfungen über mehrere Läufe hinweg. Nach Abschnitt 2 bestanden alle 114 Prüfungen im selben [Browserlauf](../tests/run-browser-tests.mjs). Die Anwendung verwendet weiterhin Datenbankversion 4, Datenmodellversion 2 und Backupformat 1. Es ist keine Datenmigration nötig. Bei bereits fehlerhaften Zuordnungen meldet die App den Fehler und bricht das betroffene Backup ab.

## 1. Datenintegrität zuerst

Der Aufgabenstand wird hier gepflegt. Eine Aufgabe gilt nach erfolgreicher Prüfung des beschriebenen Ablaufs als erledigt.

### 1.1 Projektzuordnung beim Anlegen und Sichern

- [x] **Kritisch.** Vor dem Einfügen eines Schachts das aktive Projekt in derselben IndexedDB-Schreibtransaktion prüfen. Beim Backup fehlerhafte Zuordnungen vor dem Schreiben erkennen.

**Befund.** Fenster A zeigt ein Projekt, Fenster B verschiebt es in den Papierkorb. Mit der alten Projekt-ID kann A weiterhin einen aktiven Schacht anlegen. Der Backup-Writer erstellt ein Archiv, das die eigene Prüfung wegen der ungültigen Projektzuordnung ablehnt.

**Abnahme.** Den Vorgang mit gelöschtem und endgültig entferntem Projekt nachstellen. Es entsteht kein verwaister Schacht. Für bereits inkonsistente Bestände muss der Export eine verständliche Meldung zeigen und die Zieldatei erhalten. Ein gültiger Projektpapierkorb bleibt sicherbar und wiederherstellbar.

[Schacht anlegen](../src/lib/app/form.js) · [Datenbank](../src/lib/db.js) · [Backup schreiben](../src/lib/backup/writer.js) · [Zuordnung beim Import](../src/lib/backup/restore.js)

### 1.2 Einheitlicher Projektstand für Exporte

- [x] **Kritisch.** Projektkopf, Umfang und Schachtdaten für JSON, Excel, PDF und Vorschau konsistent lesen. Die vorhandene Übertragungssperre und die Projektprüfung von «ZIP komplett» wiederverwenden.

**Befund.** Nach dem Verschieben eines Schachts von A nach B erzeugte die veraltete Übersicht ein JSON mit Projektkopf A und einem Schacht aus B. Die anderen genannten Formate verwenden denselben Lesepfad. Reproduziert wurde die falsche Zuordnung im JSON.

**Abnahme.** Bei einer veralteten Auswahl den Export mit verständlichem Hinweis abbrechen. Für das ganze Projekt die aktuell zugehörigen IDs laden. Während der Erstellung darf kein anderer Tab Schächte verschieben. Sperre bei Erfolg, Fehler und Abbruch freigeben. Die Vorschau und das Teilen dürfen die Datenbank anschliessend nicht blockieren.

[Exportsteuerung](../src/lib/app/transfer.js) · [Übertragungssperre](../src/lib/backup/lock.js) · [Exporttests](../tests/export-tests.js)

### 1.3 Fotometadaten im Projekt-JSON

- [x] **Hoch.** Zusatzfelder beim Serialisieren übernehmen. Die Binärdaten einmal als Daten-URL ausgeben und interne Transportfelder weglassen.

**Befund.** Ein synthetisches Foto mit `kommentar` behielt den Wert im Einzel-ZIP. Im Projekt-JSON fehlte das Feld.

**Abnahme.** Projekt-JSON exportieren und wieder importieren. Kommentar, verschachtelte Zusatzfelder, Foto-ID, Reihenfolge, Dateityp und Originalbytes vergleichen. Die Variante ohne Medien enthält keine Bilddaten.

[JSON-Export](../src/lib/export/json.js) · [Import](../src/lib/backup/reader.js) · [Medien im ZIP](../src/lib/backup/format.js)

## 2. Weitere Korrekturen

Die [Oberflächentests](../tests/ui-tests.html) prüfen die folgenden Abläufe in einem getrennten Browserprofil. Die [Geräteabnahme](../tests/ABNAHME.md) ergänzt die Simulation um Kamera, Stift und App-Wechsel auf dem Tablet.

- [x] **Hoch · Speicherkonflikte auflösen.** Zwei Fenster mit unterschiedlichen Änderungen und Fotos geprüft. Der Vergleich zeigt beide Stände. «Aktuellen Stand laden» verlangt eine Bestätigung. «Als Kopie speichern» erhält den Entwurf mit neuer Schacht-ID. Fehlt das Quellprojekt, kann ein aktives Ziel gewählt werden. Fehlen alle Projekte, werden neues Projekt und Kopie gemeinsam gespeichert. Ein simulierter Schreibfehler hinterliess kein leeres Projekt. [Autosave](../src/lib/app/form.js) · [Vergleich](../src/lib/app/conflict.js) · [Schreibtransaktion](../src/lib/db/records.js)
- [x] **Hoch · Wechsel der mobilen App.** Beim Wechsel auf `hidden` löst die App den Speichervorgang sofort aus. Der Test blockiert den üblichen 500-ms-Timer und prüft den Eintrag in IndexedDB. Ein erzwungener Prozessabbruch kann das Speichern weiterhin unterbrechen. [Ereignisse](../src/lib/app/events.js) · [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Document/visibilitychange_event)
- [x] **Mittel · Papierkorbfrist.** Anzeige und Bereinigung verwenden dieselbe Frist. Für ein altes Projekt und einen alten Schacht mit verlängerter Importfrist wurde das angezeigte Löschdatum geprüft. [Anzeige](../src/lib/app/trash.js) · [Frist beim Import](../src/lib/backup/restore.js) · [Bereinigung](../src/lib/db/trash.js)
- [x] **Mittel · Service Worker eingrenzen.** Bei Cache-Reparatur und `?nosw` bleiben Registrierung und Cache einer zweiten Installation unter einem anderen Pfad desselben Ursprungs erhalten. Wenn ein offenes Fenster den Worker aktiv hält, baut er den fehlenden Cache wieder auf und übernimmt das neu geladene Fenster. Die IndexedDB bleibt pro Ursprung gemeinsam. [Startüberwachung](../public/boot.js) · [Registrierung](../src/lib/app/updates.js) · [Service Worker](../src/sw/service-worker.template.js)

## 3. Tests und Wartbarkeit

- [x] Die Testergebnisse vor der Profilbereinigung ausgeben. Verbleibende Chrome-Prozesse und blockierte Dateien verdecken das Resultat eines Testlaufs nicht mehr. [Browser-Runner](../tests/run-browser-tests.mjs)
- [x] Die regulären Chromium-Suiten verwenden pro Lauf eine Browserinstanz mit sechs getrennten Kontexten. Das Entfernen eines Profils nach jeder Suite entfällt. Zuvor meldeten fünf von sechs Suiten unter Windows gesperrte Dateien. Der neue [Runner](../tests/run-browser-tests.mjs) lief zweimal vollständig ohne diese Meldung. Für Messungen mit Festplattenprofil protokolliert er Browserende und [Profilbereinigung](../tests/browser-profile.mjs) getrennt. Der Kontrolllauf `node tests/run-browser-tests.mjs --suite=test-runner --disk-profile` ergab 100 ms bis zum Browserende und 21 ms bis zur Entfernung des Profils. Die frühere Sperre war in diesem Lauf nicht reproduzierbar. Ihre genaue Ursache bleibt offen.
- [x] [Playwright](https://playwright.dev/docs/api/class-browsercontext) steuert die regulären Chromium-Tests mit einem isolierten Kontext je Suite. Zwei Tabs im selben Kontext prüfen im [Update-Test](../tests/update-tests.mjs) den Vergleich und das Auflösen eines Speicherkonflikts. Die bisherigen Tests für Datenbank und Backups bleiben erhalten. [fake-indexeddb](https://github.com/dumbmatter/fakeIndexedDB) ergänzt sie um [Node-Tests](../tests/storage-tests.mjs) zu Revisionen, Transaktionsabbruch und Papierkorbfristen.
- [x] Die [Schematests](../tests/schema-tests.mjs) prüfen Projekt-JSON mit und ohne Bilder und die `schacht.json` eines erzeugten Einzel-ZIPs mit [Ajv](https://ajv.js.org/json-schema.html) und [ajv-formats](https://github.com/ajv-validator/ajv-formats) gegen das [Schema Draft 2020-12](projektexport.schema.json). Sie vergleichen auch Projektbeziehungen, Fotoreferenzen und Originalbytes. Ungültige Datumswerte, Leitungsnummern und fehlende Pflichtfelder müssen abgewiesen werden.
- [x] Der [GitHub-Workflow](../.github/workflows/ci.yml) führt Build, Typprüfung, Node-Tests, sechs Browser-Testsuiten und alle drei Update-Varianten aus. Der separate [Workflow für Grössentests](../.github/workflows/stress.yml) wird manuell ausgelöst. Beide YAML-Dateien wurden lokal gelesen und die npm-Befehle mit [package.json](../package.json) abgeglichen. Die Grössentests bestanden lokal. Die Ausführung auf GitHub steht aus. [Checkout](https://github.com/actions/checkout) · [Node.js](https://github.com/actions/setup-node) · [Chrome auf Ubuntu 24.04](https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md)
- [x] Die Einstiegsmodule [export.js](../src/lib/export.js) und [db.js](../src/lib/db.js) behalten ihre öffentlichen Funktionen. Die Implementierungen liegen nach Aufgabe getrennt in [export/](../src/lib/export/) und [db/](../src/lib/db/). Der [App-Start](../src/lib/app.js) bindet [Ereignisse](../src/lib/app/events.js) und [Updates](../src/lib/app/updates.js) ein. [global.css](../src/styles/global.css) legt die Reihenfolge der sieben CSS-Dateien fest.
- [x] `npm run test:types` prüft die JavaScript-Module für Datenmodell, Datenbank, Backupformat und Projekt-JSON mit TypeScript und JSDoc. Die [Konfiguration](../tsconfig.check.json) erzeugt keine Ausgabedateien. Für diese erste Prüfung bleiben dynamische Zusatzfelder zulässig. Eine vollständige Umstellung ist aktuell nicht erforderlich.
- [x] jsPDF, AutoTable und SheetJS werden beim ersten Gebrauch ausgeführt. Der Service Worker speichert sie bereits bei der Installation. Die [Offline-Prüfung](../src/lib/app/updates.js) kontrolliert ihre Verfügbarkeit. [Lademodul](../src/lib/export/libraries.js) · [Service-Worker-Build](../src/integrations/service-worker.mjs)

### Aufwand pro Foto

`npm run test:media` misst die [SHA-256-Prüfsumme](../src/lib/backup/digest.js) und die [PDF-Bildaufbereitung](../src/lib/export/pdf-layout.js) separat. Der [Test](../tests/media-benchmark.js) verwendet ein synthetisches JPEG mit 4000 × 3000 Pixeln, auf 4 MiB aufgefüllt. Er prüft den Hash gegen Web Crypto und das JPEG-Ergebnis auf 1800 × 1350 Pixel. In Chrome unter Windows ergaben fünf Läufe nach einem Aufwärmlauf folgende Werte.

| Vorgang | Median | Einzelwerte in ms |
| --- | ---: | --- |
| SHA-256 | 50,5 ms | 51,5 / 50,5 / 51,9 / 50,1 / 48,2 |
| PDF-Bild | 45,4 ms | 60,8 / 45,4 / 42,6 / 46,3 / 43,1 |

Die Werte messen die verstrichene Zeit einschliesslich asynchroner Arbeit. Sie zeigen nicht, wie lange die Bedienung blockiert ist. Vor dem Einsatz von Web Workers die Eingabeverzögerung mit echten Fotos auf dem Feldtablet messen.

## 4. Leistung auf dem Feldtablet

- [x] [WLAN-Messung](../README.md#ipad-und-android-über-wlan) mit QR-Code, getrennter Messdatenbank, automatischer Übertragung und Gerätevergleich auf dem PC eingerichtet. [Wiedereinstieg](weiterarbeiten.md)
- [x] [Automatisierter Tablet-Ablauf](../tests/tablet-flow.mjs) im [GitHub-Workflow](../.github/workflows/ci.yml) ergänzt. Die lokale Simulation prüft den Wechsel aus einem Eingabefeld, das Zeichnen mit einer zweiten Berührung, die Kamerarückgabe per Testdatei, einen simulierten App-Wechsel, den Offline-Neustart und die Wiederherstellung in einem zweiten leeren Browserkontext.
- [x] [Formulareingaben](../src/lib/app/form.js) beim Fokusverlust nur speichern, wenn sich der Wert tatsächlich geändert hat. Zuvor startete ein unverändertes `change` nach `input` einen zweiten Speichervorgang. Beim ersten Tipp auf «Skizze» wurde zudem die angetippte Schaltfläche vor dem Klick ersetzt. Die Schrittliste wird beim Tippen jetzt nur aktualisiert, wenn sich der Ausfüllstand ändert oder die Kontrolle sichtbar ist.
- [x] In der [Skizze](../src/lib/sketch.js) bis zum Ende eines Strichs nur die Eingaben des Zeigers übernehmen, der ihn begonnen hat. Im Test verdrängte eine zweite Berührung zuvor den laufenden Stiftstrich.
- [ ] Die [Geräteabnahme](../tests/ABNAHME.md) mit einem getrennten Testbestand durchführen. Kamera, schnelle App-Wechsel, Texteingaben mit vielen Fotos, Stift, Offline-Neustart und Wiederherstellung prüfen. Vor dem Update des Arbeitsbestands ein vollständiges Backup ausserhalb des Browserprofils sichern und in einem zweiten Profil probeweise wiederherstellen.
- [ ] Den [Gerätebenchmark](../tests/record-measure.js) auf dem eingesetzten Tablet und dem iPad durchführen. Öffnen, Eingabe bis Speicherbestätigung und reine Schreibzeit für 0, 5 und 40 Fotos vergleichen. Dazu die [Messanleitung](../README.md#tablet-prüfen) verwenden.

### Eingabeverarbeitung und Speichern am 18. Dezember 2026

Die [45 Einzelmessungen](../tests/results/record-input.json) vergleichen den Build von `98a1bfa` mit der überarbeiteten Eingabeverarbeitung. Jede Zeile zeigt den Median aus fünf Läufen nach einem Aufwärmlauf. Das Tablet-Profil verwendet vierfache CPU-Drosselung, 960 × 600 CSS-Pixel und Touch-Eingabe. Die Fotos in dieser Zeitmessung umfassen je 4 MiB bei 4000 × 3000 Pixeln. Der separate Funktionsablauf verwendet kleine, unterscheidbare JPEG-Testdateien.

| Profil | Fotos | Öffnen | Eingabe verarbeiten | Schreibtransaktion | Eingabe bis gespeichert |
| --- | ---: | ---: | ---: | ---: | ---: |
| Tablet-Simulation vorher | 0 | 45,5 ms | 2,0 ms | 4,7 ms | 1'852,3 ms |
| Tablet-Simulation vorher | 5 | 57,4 ms | 1,8 ms | 29,6 ms | 1'182,6 ms |
| Tablet-Simulation vorher | 40 | 40,4 ms | 2,3 ms | 209,4 ms | 1'756,7 ms |
| Tablet-Simulation nachher | 0 | 36,1 ms | 0,3 ms | 3,8 ms | 947,3 ms |
| Tablet-Simulation nachher | 5 | 37,8 ms | 0,2 ms | 31,2 ms | 1'776,0 ms |
| Tablet-Simulation nachher | 40 | 40,4 ms | 0,2 ms | 199,4 ms | 1'436,5 ms |
| Desktop nachher | 0 | 3,9 ms | 0,1 ms | 0,8 ms | 510,7 ms |
| Desktop nachher | 5 | 3,8 ms | < 0,1 ms | 21,4 ms | 537,9 ms |
| Desktop nachher | 40 | 4,6 ms | < 0,1 ms | 153,6 ms | 657,1 ms |

Die Eingabeverarbeitung misst die synchrone Verarbeitung des Notizfelds. Die Zeit bis zur Speicherbestätigung umfasst zusätzlich den 500-ms-Timer, die Wartezeit bis zum Schreibbeginn und den Datenbankzugriff. Der Schreibbeginn schwankte im neuen Tablet-Profil zwischen 808 und 2'236 ms nach der Eingabe. Bei fünf Fotos dauerte die Bestätigung länger als zuvor. Eine allgemeine Beschleunigung des Speicherns lässt sich daraus nicht ableiten. Die Datenbankstruktur bleibt bis zur Messung auf dem Feldgerät unverändert.

### Frühere Tablet-Simulation

Die [Tablet-Simulation](../tests/results/record-tablet.json) in Desktop-Chrome mit vierfacher CPU-Drosselung, Touch-Eingabe und 960 × 600 CSS-Pixeln ergab folgende Mediane aus fünf Läufen. Die synthetischen Fotos hatten jeweils 4 MiB und 4000 × 3000 Pixel. Die Speicherbestätigung enthält die vorgesehene Wartezeit von 500 ms. Die Simulation bildet den Flash-Speicher und Arbeitsspeicher des Galaxy Tab Active3 nicht ab. [Ausgangsmessung](../tests/results/record-tablet-before.json) · [Desktop](../tests/results/record-desktop.json) · [Emulation](../tests/tablet-emulation.mjs)

| Fotos | Öffnen | Eingabe bis gespeichert | Schreibtransaktion |
| ---: | ---: | ---: | ---: |
| 0 | 289 ms | 958 ms | 4 ms |
| 5 | 187 ms | 1'112 ms | 73 ms |
| 40 | 341 ms | 2'272 ms | 706 ms |

Wenn die Schreibzeit auf dem Feldgerät mit der Anzahl Originalfotos stark steigt, separate Stores für Originalmedien und Vorschaubilder erproben. Stabile Medien-IDs, fortsetzbare Migration, volle Speicherquote, Papierkorb und Rücksetzung mit bytegleichen Originalen prüfen. Die Migration bleibt bis zur Gerätemessung offen.

### Messwerte zu Export und Datensicherung

Nach der Modulaufteilung prüfte der [ZIP-Grössentest](../tests/export-stress.js) drei Exporte mit jeweils 500 MiB Originalmedien nach OPFS. Sie dauerten 11,719 s, 11,561 s und 11,386 s. Die letzte ZIP-Datei enthielt 527'017'224 Byte.

Der [Backup-Grössentest](../tests/backup-stress.js) stellte in drei getrennten Durchläufen alle 406 Originalmedien bytegleich wieder her. Die maximale Blockgrösse betrug 256 KiB. Der Lauf mit `--no-save` liess die frühere Messdatei unverändert.

| Originalmedien | Schächte | Export | Prüfen | Wiederherstellen |
| ---: | ---: | ---: | ---: | ---: |
| 100 MiB | 25 | 1,7 s | 1,6 s | 3,5 s |
| 500 MiB | 125 | 9,3 s | 8,3 s | 15,4 s |
| 1 GiB | 256 | 56,6 s | 44,7 s | 91,2 s |

Die Zeiten stammen aus einzelnen Läufen im Desktop-Browser. Die Unterschiede zu den früheren Messwerten erlauben keine Aussage über einen Geschwindigkeitsgewinn durch die Modulaufteilung.

### Frühere Vergleichswerte

Beim Wechsel auf Übergabeformat 2 sank die Grösse des Komplett-ZIPs für 500 MiB Originalfotos von 1'226'049'719 auf 527'017'189 Byte. Die Originale liegen einmal im Archiv. Die früheren [Messungen zum Blob-Download](../tests/results/export-blob.json) mit eingebetteten Bildkopien sind nur mit dem alten Format vergleichbar. [Exporttest](../tests/export-stress.js) · [Übergabeformat](../src/lib/backup/delivery.js)

Der [Backup-Lasttest](../tests/results/backup-stress.json) vom Dezember 2026 lief unter Windows mit Chrome 159, OPFS und einem synthetischen Medium von 4 MiB pro Schacht. Alle 406 Originale waren nach dem Rückimport gemäss SHA-256 bytegleich. Diese Werte betreffen das binäre Projekt-Backup. [Testablauf](../tests/backup-stress.js)

| Originalmedien | Schächte | Export | Prüfen | Wiederherstellen |
| ---: | ---: | ---: | ---: | ---: |
| 100 MiB | 25 | 7,4 s | 7,2 s | 10,7 s |
| 500 MiB | 125 | 40,4 s | 36,6 s | 52,6 s |
| 1 GiB | 256 | 84,1 s | 77,4 s | 124,4 s |

## 5. Fachliche Erweiterungen zur Auswahl

Diese Ideen sind noch keine beschlossenen Änderungen am Datenmodell.

| Bereich | Vorschlag | Nutzen und Grenze |
| --- | --- | --- |
| Wiederkehrende Aufnahmen | Projektvorlagen und Schacht duplizieren | Standardwerte übernehmen. Neue IDs vergeben und individuelle Angaben sowie Fotos auslassen. |
| Skizze | Schematische Darstellung aus Leitungsrichtung und Durchmesser | Die vorhandene Freihandskizze erhalten. Für räumliche Winkel braucht es entsprechende Eingaben. |
| Fotos | Kategorien und Bildbeschriftungen | Übersicht, Deckel, Innenraum, Einlauf, Auslauf und Schäden gezielt dokumentieren. |
| Qualität | Änderungsverlauf, Plausibilitätsprüfung, Speicherprognose | Frühere Stände wiederfinden, auffällige Werte melden und verbleibenden Speicher abschätzen. |
| GIS und Büro | Optionale externe Objekt-ID und PyQGIS-Import | Daten aus QGIS, PostGIS oder Access vorbereiten, offline erfassen, geprüft zurückführen. Interne Schacht-ID beibehalten. Koordinaten können im GIS bleiben. |

Für die GIS-Anbindung zuerst die Felder für Schachtart, Deckel, Material, Durchmesser, Ein- und Ausläufe, Zustand, Eigentümer, Schaden und Objekt-ID mit [TEKSI Wastewater](https://github.com/teksi/wastewater) abgleichen. Das Projekt dient als Referenz für PostGIS, QGIS, SIA 405 und VSA-DSS. [QField](https://github.com/opengisch/QField) dient als Vergleich für mobile Offline-Erfassung. Die Kompatibilität mit dem jeweiligen Zielmodell muss anhand eines Beispielprojekts geprüft werden.
