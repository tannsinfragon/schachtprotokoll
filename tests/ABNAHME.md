# Abnahmecheckliste

## Automatisierte Tests zuerst

```sh
npm test              # Build, Typprüfung, Modell, Schema, Datenbank, Backups und Browser
npm run test:tablet    # Simulierter Feldablauf mit zwei getrennten Browserkontexten
npm run test:wifi:check # Lokal mit Chrome einschliesslich erneutem Versand
npm run test:update   # Zwei Tabs, Update und Offline-Neustart mit PDF und Excel
```

`tests/node-tests.mjs` prüft unter anderem, dass jede von `src/lib/app.js` und `src/lib/app/` angesprochene HTML-ID im gebauten `dist/index.html` existiert. Schreibende Browser-Testseiten über den [lokalen Browser-Runner](run-browser-tests.mjs) starten. Er verwendet für Chromium einen leeren Kontext je Suite und für die Grössentests separate temporäre Profile. Der Runner sperrt erkannte Arbeitsbestände vor dem ersten Schreibzugriff. Der Datenbanktest für blockierte Verbindungen löscht ausschliesslich `schachtprotokollNextDatabaseTest`.

Die automatisierten Tests prüfen Modell, Datenbank, Oberfläche sowie Import, Export und Backups. Die Checkliste ergänzt diese Prüfungen um die manuelle Bedienung auf Zielgeräten, insbesondere Kamera, Stift- und Touchbedienung, Bildschirmtastatur und Offline-Betrieb.

Zielgerät ist Tablet/iPad, primär im Querformat. Hauptaktionen sind permanent sichtbare, beschriftete Buttons. Die Dialoge «Exportieren», «Filter» und «Einstellungen» öffnen die Exportformate, Gemeinde- und Strassenfilter sowie Darstellung und Bereichsschalter. Das Logo sitzt oben links in der Projektübersicht.

Die fachliche Abnahme prüft Regeln, Datenintegrität und Abläufe. Die UI/UX-Abnahme prüft Bedienung, Darstellung, Rückmeldungen und Verhalten auf den Zielgeräten.

## Leistung auf dem realen Tablet

- [ ] Auf dem PC `npm run test:wifi` starten und der [WLAN-Anleitung](../README.md#ipad-und-android-über-wlan) folgen. Nur die synthetischen Testdaten verwenden.
- [ ] Auf dem iPad in Safari und auf dem Android-Feldtablet in Chrome jeweils Modell und Browser eintragen. Bei jedem Gerät die Bestätigung für 15 Messungen abwarten.
- [ ] Am PC die drei Zeilen pro Lauf vergleichen. Insbesondere den Anstieg der Schreibzeit von 0 auf 40 Fotos und die Zeit bis zur Bestätigung dokumentieren. Die Dateien unter `tests/results/devices/` separat sichern.
- [ ] Das Terminal mit `Strg+C` beenden. Die folgenden Prüfungen mit der regulären App über HTTPS und einem separaten Testbestand durchführen. Der WLAN-Leistungstest prüft keine Offline-Installation.

## Fachliche Abnahme

### Daten, Regeln und Speichern

- [ ] In zwei Fenstern denselben Schacht bearbeiten. Ein Fenster speichert ein Foto. Im zweiten Fenster ein abweichendes Feld eingeben, beide Stände vergleichen und das Verwerfen abbrechen. Der Entwurf bleibt sichtbar. Danach den gespeicherten Stand laden und erneut bearbeiten.
- [ ] Bei gelöschtem Quellprojekt den Entwurf als Kopie speichern. Zielprojekt, neue Schacht-ID, Schachtnummer, Originalfotos, Skizze und Zusatzfelder prüfen. Das Original bleibt im Papierkorb.
- [ ] Auf dem Tablet direkt nach einer Eingabe zur Kamera wechseln und zurückkehren. Speichermeldung und Daten nach erneutem Öffnen kontrollieren.
- [ ] Schachtnummer ändern und direkt auf «Skizze» tippen. Ein Tipp muss genügen, auch bei offener Bildschirmtastatur.
- [ ] Mit dem Stift einen durchgehenden Strich zeichnen. Währenddessen die Zeichenfläche mit einer zweiten Hand berühren und die Hand wieder abheben. Der Strich folgt bis zum Absetzen des Stifts nur der Stiftspitze.
- [ ] Bei einem Schacht mit 40 Fotos eine Notiz ändern, die Speicherbestätigung abwarten und das Feld verlassen. Die Anzeige bleibt auf «Gespeichert». Danach eine weitere Eingabe sofort durch einen App-Wechsel unterbrechen und nach dem Neustart kontrollieren.
- [ ] Bei einem alten wiederhergestellten Papierkorbeintrag das angezeigte Datum mit der neuen Aufbewahrungsfrist vergleichen.

- [ ] Projekt kann mit Standarddaten erstellt und bearbeitet werden.
- [ ] Projektname ist erforderlich; doppelte Projektnummer und Enddatum vor Startdatum werden blockiert.
- [ ] Datenbankupgrade ordnet bestehende aktive und gelöschte Schächte dem Projekt «Bestehende Schächte» zu.
- [ ] Neuer Schacht startet mit leerer Schacht-Nummer, aktuellem Datum und allen Bereichen.
- [ ] Die Dublettenprüfung berücksichtigt nur das geöffnete Projekt.
- [ ] Projektgemeinde wird bei neuen Schächten vorbelegt und bleibt bearbeitbar.
- [ ] Leitungen erhalten je Richtung eigene Nummern (E1, E2 … / A1 … / Ü1 …); ein Richtungswechsel nummeriert neu, auch in PDF und XLSX.
- [ ] Gemeinde und Strasse schlagen die im Projekt bereits erfassten Werte vor.
- [ ] Eine Eingabe unmittelbar vor `← <Projektname>`, `Projekte` oder dem Öffnen eines anderen Schachts wird noch gespeichert.
- [ ] Zwei Tabs öffnen denselben Schacht. Eine Änderung in Tab A und danach eine Änderung in Tab B überschreiben einander nicht; bei veraltetem Stand bleibt der Entwurf erhalten und ein sichtbarer Konflikt erscheint.
- [ ] Dasselbe Verhalten gilt, wenn der Schacht im anderen Tab verschoben, gelöscht oder wiederhergestellt wurde.
- [ ] Reiner Schrittwechsel speichert den zuletzt geöffneten Schritt. Reload und erneutes Öffnen stellen diesen Schritt wieder her, ohne fachlichen Änderungszeitpunkt, Sortierung oder Backup-Fälligkeit zu ändern.
- [ ] Keine leere oder auffällige Eingabe blockiert Schrittwechsel oder Speicherung.
- [ ] Nur doppelte Schacht-Nummern erzeugen einen Hinweis; leere oder nichtnumerische nicht.
- [ ] `Nächster Schacht` übernimmt Projektgemeinde und Visum, bietet Strassenvorschläge aus dem geöffneten Projekt und lässt die Parzelle leer.

### Übersicht, Verschieben und Papierkorb

- [ ] Beim Öffnen eines Projekts sind alle Filter zurückgesetzt.
- [ ] Suche, Gemeinde- und Strassenfilter funktionieren kombiniert.
- [ ] Sortierung bleibt nach Reload erhalten.
- [ ] `Exportieren` exportiert bei vorhandener Auswahl diese Schächte, sonst das ganze Projekt.
- [ ] Einzelne und mehrere Schächte können in ein anderes Projekt verschoben werden.
- [ ] Nummernkollision im Zielprojekt bricht die gesamte Verschiebung ab.
- [ ] Schächte, Projekte, Fotos und Leitungen werden ohne Rückfrage entfernt; `Rückgängig` im Toast (ca. 7 Sekunden) stellt sie wieder her. Schächte und Projekte bleiben danach 30 Tage im Papierkorb.
- [ ] Endgültiges Löschen im Papierkorb verlangt eine Bestätigung; Abbrechen und ESC lassen die Daten unverändert.
- [ ] Löschen verschiebt in den Papierkorb.
- [ ] Projekte mit aktiven oder gelöschten Schächten können jederzeit gelöscht werden.
- [ ] Projekt und zugehörige Schächte werden gemeinsam 30 Tage aufbewahrt.
- [ ] Der gelöschte Projekteintrag nennt die Anzahl seiner Schächte; diese erscheinen nicht zusätzlich einzeln in der Schachtliste.
- [ ] Wiederherstellung aktiviert zuvor aktive Schächte und lässt zuvor gelöschte Schächte im Papierkorb.
- [ ] Ein zuvor einzeln gelöschter Schacht bleibt auch nach mehrfachem Löschen und Wiederherstellen des Projekts gelöscht.
- [ ] Endgültiges Löschen eines Projekts entfernt Projekt und zugehörige Schächte.
- [ ] Wiederherstellen, endgültiges Löschen und 30-Tage-Bereinigung funktionieren.

### Medien, Import und Export

- [ ] Reihenfolge und Löschen bleiben nach Reload erhalten.
- [ ] Backup der bisherigen App bis Schema-Version 3 wird in ein neues Projekt mit dem Dateinamen importiert.
- [ ] Eine JSON-Datei, die kein Schachtprotokoll-Backup ist (z. B. `manifest.json`), wird abgewiesen und legt kein Projekt an.
- [ ] Projektfähiges Backup stellt Projekt und Schächte anhand ihrer IDs ohne Löschung weiterer Daten wieder her.
- [ ] Abbruch der Vorschau lässt aktive Daten, Papierkorb und Medien unverändert. Bestätigung übernimmt die angezeigten Änderungen; reine Backup-Prüfung stellt keine Daten wieder her.
- [ ] Importkonflikt bricht ohne Teildaten ab.
- [ ] Zwei Schächte mit derselben Nummer, aber unterschiedlichen IDs und Fotos lassen sich sichern, prüfen und in einem leeren Profil vollständig wiederherstellen. Die Nummern bleiben als fachlicher Hinweis sichtbar; die Datensätze werden nicht zusammengeführt.
- [ ] Frühere Lagewerte erscheinen weder im neuen Datensatz noch in Exportdateien.
- [ ] PDF-Vorschau und heruntergeladene PDFs enthalten Logo und aktive Bereiche.
- [ ] XLSX enthält im Blatt «Schächte» eine Zeile pro Schacht sowie Blätter für Leitungen, Zustand und Fotos. Eindeutig numerische Tiefen und Nennweiten sind Zahlen; Projektnummern, Schachtnummern und Kennungen mit führenden Nullen wie `0007` sind Text.
- [ ] PDF, XLSX, JSON, ZIP und Dateinamen enthalten Projektname und Projektnummer.
- [ ] Komplett-ZIP enthält Manifest und XLSX sowie pro Schacht PDF, JSON mit relativen Medienpfaden und den Unterordner `Bilder_Skizze`. Jedes Originalfoto und die Skizze liegen im ZIP nur einmal als Mediendatei. «Einzelschacht (ZIP)» enthält Manifest, JSON und Medien für genau einen Schacht. Beide ZIPs lassen sich importieren; frühere Archive bleiben importierbar.
- [ ] `Vollständiges Backup` sichert alle Projekte und Papierkorbeinträge. Ein Projekt-Backup sichert nur das geöffnete Projekt.
- [ ] `Backup prüfen` untersucht eine ausgewählte Sicherung ohne sie wiederherzustellen. Nur wenn der geprüfte Inhalt dem aktuellen lokalen Projektstand entspricht, wird der Sicherungsnachweis aktualisiert; bei Abweichungen bleibt die Erinnerung fällig.
- [ ] Die Wiederherstellung zeigt vor dem Schreiben die betroffenen Projekte und Schächte. Ein Konflikt oder Abbruch hinterlässt den bisherigen Datenbestand unverändert.

### Offline-Betrieb und Updates

- [ ] App startet nach erstem vollständigem Laden ohne Netzwerk.
- [ ] Nach der Meldung «Offline-Kopie ist bereit» die App schliessen und das Netzwerk ausschalten. App erneut starten. Ohne vorherigen Online-Export PDF und Excel erzeugen, öffnen und Schachtnummern sowie Tabellen prüfen.
- [ ] Einen neuen Build bereitstellen. Die Schaltfläche «Update installieren» erscheint. Die neue Version startet nach Bestätigung und erfolgreichem Speichern. Ein offener Dialog oder ein Schreibfehler verhindert den Neustart. Nach dem Update bleibt der bearbeitete Schacht mit der letzten Eingabe geöffnet.

### Datensicherung

- [ ] Sieben Tage nach der ersten Erfassung oder seit dem letzten Sicherungsnachweis wird bei Änderungen an Projektangaben, Schächten, Medien oder Papierkorb `Backup fällig` angezeigt. Das gilt auch nach dem Löschen des letzten Schachts.
- [ ] Ein gespeichertes Projekt-Backup oder eine vollständig übereinstimmende Prüfung einer aktuellen Sicherung setzt den Nachweis zurück. Ein Export ohne Sicherungsnachweis oder eine abweichende Sicherung setzt ihn nicht zurück.

### Mehrere Tabs und Datenbank

Zwei offene Tabs sind zwei Datenbankverbindungen. Gefährlich ist dabei nicht die
zweite Verbindung selbst, sondern eine **blockierte Warteschlange**: Wartet ein
Upgrade oder ein `deleteDatabase` auf eine Verbindung, die sich nicht schliesst,
dann erhält jede weitere `open()`-Anfrage auf dieselbe Datenbank **kein einziges
Ereignis** — weder `onsuccess` noch `onerror` noch `onblocked`. Sie bleibt für
immer offen. Genau daran blieb die App früher stumm stehen.

[Die Datenbankverbindung](../src/lib/db/connection.js) schliesst sich bei `versionchange` und begrenzt jeden
Öffnungsversuch mit `DB_OPEN_TIMEOUT_MS` (8 s). `tests/db-tests.html` stellt den
Fall nach; die Punkte hier prüfen ihn am Gerät.

- [ ] Zwei Tabs derselben Version lassen sich parallel bedienen; Änderungen im einen Tab erscheinen im anderen nach `Übersicht` oder Reload.
- [ ] Alter Tab offen lassen, neuen Tab mit erhöhter `DB_VERSION` laden: Der neue Tab öffnet die Datenbank, der alte meldet beim nächsten Klick einen sichtbaren Fehler statt stillzustehen.
- [ ] Nach dem Schliessen des alten Tabs arbeitet der neue Tab weiter; ein Reload des alten Tabs genügt, um ihn wieder nutzbar zu machen.
- [ ] Wird ein Tab während eines Speichervorgangs geschlossen, bleibt der andere bedienbar.
- [ ] Ein Datenbank-Upgrade, das länger als 8 Sekunden dauert (grosser Altbestand), läuft ohne Fehlermeldung durch.

### Weitere Datenintegrität

- [ ] Bestände mit doppelten Projektnummern oder Schachtnummern und jeweils verschiedenen IDs lassen sich verlustfrei sichern und wiederherstellen. Die Nummernkollision wird beim Zusammenführen zur Entscheidung angezeigt.
- [ ] Importierte Zusatzfelder an Projekt und Leitung bleiben nach Bearbeitung einzelner Dialogfelder und erneutem Export erhalten.
- [ ] Deaktivierte Bereiche erzeugen keine Prüfhinweise für Baujahr, Leitungsrichtung, Leitungstiefe, Zustand oder Fotos. Ihre vorhandenen Werte bleiben gespeichert und erscheinen nach dem Wiedereinschalten wieder.
- [ ] Neue Schächte erhalten die Gemeinde des Projekts und das lokale Aufnahmedatum. Strassenvorschläge stammen nur aus dem geöffneten Projekt; die Parzelle bleibt leer, bis sie eingegeben wird.

## UI/UX-Abnahme

### Projektübersicht und Schachtliste

- [ ] Erster Start zeigt eine leere Projektübersicht mit `Projekt erstellen` als nächstem Schritt.
- [ ] Ein Projekt zeigt die Anzahl seiner Schächte.
- [ ] Die Schacht-Nummer nimmt Buchstaben an (z. B. «K12a»); am Tablet erscheint die Buchstaben-Tastatur.
- [ ] Projektübersicht zeigt die Projekte als Liste, ohne Ansichtsumschalter.
- [ ] Mit der Maus markiert ein Klick ein Projekt bzw. einen Schacht, ein Doppelklick öffnet es; am Tablet öffnet ein Tippen direkt; Enter öffnet per Tastatur.
- [ ] Schachtzeilen zeigen `Verschieben` und `Löschen` als Icon-Buttons; Checkbox und Icons öffnen den Schacht nicht.
- [ ] Mindestens 7 Projekte mit Auftraggeber und Gemeinde sind ohne Scrollen der Seite sichtbar (iPad-Querformat, ca. 1024×768); darüber hinaus wird normal gescrollt.
- [ ] Im iPad-Querformat zeigt die Schachtübersicht mindestens 6 Schächte ohne Scrollen; die Formularschritte 1–4 und 6–8 passen ohne Scrollen (leere Leitungs- und Fotolisten).
- [ ] Jede Listenzeile zeigt `Bearbeiten` und `Löschen` als direkt sichtbare Icon-Buttons, ohne Menü.
- [ ] `Projekt erstellen`, `Importieren`, `Papierkorb`, `Vollständiges Backup` und `Backup prüfen` sind auf der Projektübersicht direkt als Buttons sichtbar. `Importieren` und `Backup prüfen` öffnen denselben Dateiauswahldialog, führen aber unterschiedliche Aktionen aus.
- [ ] Projekte mit fälliger Sicherung sind in der Projektübersicht mit `Backup fällig` markiert.
- [ ] Es gibt keine globale Kopfzeile mehr; `Papierkorb` ist ausschliesslich über die Projektübersicht erreichbar, dort aber immer direkt sichtbar.
- [ ] Das Logo ist nur auf der Projektübersicht oben links sichtbar, als Teil der Seite statt einer eigenen Kopfzeile.
- [ ] Projektübersicht und Formular zeigen keinen Button `Neuer Schacht`; einzige Ausnahme ist `Nächster Schacht`, das im letzten Schritt an der Stelle von `Weiter` steht.
- [ ] `Nächster Schacht` steht im letzten Schritt anstelle von `Weiter` und fokussiert das leere Nummernfeld.

### Formular und Bedienung

- [ ] Auswahlfelder mit wenigen Optionen (z. B. Form, Durchmesser, Medium, Leitungsrichtung) sind Segment-Buttons: ein Tap wählt, ein zweiter Tap hebt die Auswahl auf.
- [ ] Die Schadenstufe steht als eigene Zeile unter der Zustandsliste (keine, 1–5 als Auswahlpunkte wie bei den Zuständen) mit dem Hinweis «Wird durch GeP Ing. ausgefüllt»; Stufe 4 und 5 sind rot beschriftet.
- [ ] Die Zustandsprüfung zeigt eine Zeile pro Art (Bezeichnung links, Optionen rechts).
- [ ] Gespeicherte Leitungen lassen sich am Tablet über die Zeile oder das Stift-Icon wieder öffnen und ändern.
- [ ] `Kontrolle` zeigt pro aktivem Bereich die erfassten Werte oder «Nichts erfasst». `Bearbeiten` öffnet den betreffenden Schritt.
- [ ] Die Schrittliste zeigt pro Schritt den Ausfüllstand; vollständige Schritte sind grün markiert. Bemerkungsfelder zählen nicht mit.
- [ ] Am Telefon wechselt die Schrittauswahl über dem Fortschrittsbalken direkt in jeden aktiven Schritt.
- [ ] Toast-Meldungen erscheinen oben mittig und verdecken weder `Weiter` noch andere Aktionen.
- [ ] Die geöffnete Schachtübersicht zeigt genau einen Button `Schacht erfassen`: im leeren Projekt gross in der Mitte, sonst oben rechts.
- [ ] Das Zahnrad «Einstellungen» im Formular klappt die Darstellung und die sechs Bereichs-Umschalter (Deckel, Schacht, Leitungen, Zustand, Skizze, Fotos) auf; ein Tipp daneben schliesst es.
- [ ] Der Formularkopf zeigt `← <Projektname>`, den Titel und Gemeinde · Strasse.
- [ ] Die Schrittliste zeigt kurze Namen (Allgemein, Deckel, Schacht …) ohne Umbruch; Medium und Gesamtzustand stehen in einer Zeile, der Langtext erscheint nach dem Antippen darunter.
- [ ] Schrittzähler und Fortschrittsbalken zählen nur aktive Bereiche (z. B. «Schritt 2 von 7» ohne Deckel).
- [ ] Nach einer Feldänderung zeigt die Speicheranzeige `Speichert …` und anschliessend `Gespeichert`.
- [ ] `Kontrolle` meldet «Keine Fotos eingefügt» und Arten der Zustandsprüfung ohne Kreuz – nur für aktive Bereiche.

### Filter und Exportbedienung

- [ ] Ein leeres Projekt zeigt `Schacht erfassen` in der Mitte; Suche oder Filter ohne Treffer zeigen «Keine Treffer» mit `Filter zurücksetzen`.
- [ ] Das Aufnahmedatum erscheint in der Liste als TT.MM.JJJJ.
- [ ] `Filter` zeigt die Anzahl aktiver Gemeinde- und Strassenfilter im zugeklappten Zustand.
- [ ] Der Exportdialog nennt den Umfang der Auswahl oder des ganzen Projekts und unterscheidet Projekt-Backup, Übergabe-ZIP, JSON, PDF und Excel.
- [ ] Bei fälliger Sicherung zeigt die Schachtübersicht das Alter und den Änderungsumfang mit `Jetzt sichern (ZIP)`.

### Importvorschau

- [ ] Die Vorschau nennt neue, geänderte und lokal neuere Schächte mit Projektbezug; gleiche oder fehlende Nummern zeigen zusätzlich die ID. Änderungen an Projektangaben und Papierkorbzuständen sind ebenfalls sichtbar.

### Medienbedienung

- [ ] Android und iOS/iPadOS: `Kamera öffnen` startet die Kamera-App des Geräts; nach jedem Foto bietet der Toast `Weiteres Foto` an, das die Kamera-App direkt wieder öffnet.
- [ ] Desktop: `Kamera öffnen` zeigt die eingebaute Kamera im Vollbild (ohne HTTPS: Dateiauswahl mit Hinweis).
- [ ] Eingebaute Kamera (Desktop oder `CAMERA_MODE = 'builtin'` in `src/lib/config.js`): Jede Aufnahme erscheint in der Leiste, Antippen verwirft sie, `n Fotos einfügen` übernimmt alle; `Abbrechen` mit Aufnahmen fragt nach; volle Auflösung (nicht 640×480).
- [ ] Schliessen der Kamera über den Button **und** über ESC schaltet die Kameraanzeige des Geräts wieder aus.
- [ ] Galerie akzeptiert mehrere Originaldateien.
- [ ] Foto antippen öffnet das Vollbild; Wischen und die Pfeile blättern.
- [ ] Sortieren: mit der Maus am Bild ziehen, am Tablet kurz gedrückt halten und ziehen; Wischen über die Fotos scrollt weiterhin.
- [ ] Löschen sitzt als Symbol oben rechts im Foto.
- [ ] Skizze unterstützt Farben, Raster, Radiergummi, Rückgängig, Wiederherstellen und Neustart.
- [ ] Der Radiergummi entfernt Striche, das Raster bleibt stehen.
- [ ] Farben sind runde Farbmuster.
- [ ] Die Zeichenfläche ist am Tablet im Querformat ohne Scrollen vollständig sichtbar; die Werkzeuge stehen bei flachem Querformat links.

### Geräte, Darstellung und Tastatur

- [ ] Querformat auf Tablet und iPad ist ohne horizontales Seiten-Scrolling bedienbar.
- [ ] Android-Tablet 1920×1200 (Chrome, Querformat), mit Anzeigegrösse Standard und gross: Schritte 1–4 und 6 ohne Scrollen, Navigation immer sichtbar.
- [ ] Android: Die Bildschirmtastatur verdeckt das fokussierte Feld nicht (z. B. «Bemerkungen», «Skizzenbeschreibung», Leitungsdialog).
- [ ] Android: `PDF-Vorschau` öffnet das Teilen-Menü bzw. den PDF-Betrachter des Geräts; dauert das Erzeugen lange, erscheint «PDF ist bereit» mit `Öffnen`. `PDF herunterladen` speichert die Datei.
- [ ] iPad-Querformat, Bildschirmtastatur: Ein Feld am unteren Rand eines Schritts (z. B. «Bemerkungen») antippen, tippen, Tastatur schliessen – die Seite steht danach wieder bündig, Fusszeile mit `Zurück`/`Weiter` und Seitenleiste sind vollständig sichtbar, kein leerer Streifen unten.
- [ ] Wischgeste wechselt Schritte, aber nicht beim Zeichnen oder in Eingabefeldern.
- [ ] Ohne Netzwerk bleiben Schriftbild und Logo unverändert.
- [ ] `Hell / Dunkel / Sonne` (Projektübersicht und Formular) schaltet die Darstellung um; die Wahl bleibt auf dem Gerät nach dem Neuladen erhalten, ohne kurz eine andere Darstellung zu zeigen. Ohne eigene Wahl folgt sie der Systemeinstellung Hell/Dunkel.
- [ ] In Dunkel sind Texte, Speichermeldungen, Prüfhinweise, Banner und Dialoge gut lesbar. Die Skizze bleibt weiss.
- [ ] In «Sonne» sind Texte, Segment-Buttons, Speichermeldungen und Prüfhinweise in direkter Sonne lesbar.
- [ ] Desktop: `Strg`/`⌘`+`S` speichert ohne Browserdialog; `Bild ↓`/`Bild ↑` und ausserhalb von Feldern `→`/`←` wechseln Schritte; `Esc` geht zur Übersicht; `N` erfasst einen Schacht bzw. ein Projekt; `/` springt in die Suche; `?` zeigt die Übersicht der Kürzel.
- [ ] In Eingabefeldern und Segment-Buttons behalten Pfeiltasten ihre normale Funktion.
- [ ] Die Projektübersicht zeigt belegten Speicher und den Status des dauerhaften Speichers. `Dauerhaft speichern` fragt den Browser an und meldet das Ergebnis.
- [ ] Über eine LAN-Adresse (http://192.168.… ) lassen sich Projekte und Schächte erfassen; ein Hinweis nennt die fehlenden Funktionen (Offline, Kamera, dauerhafter Speicher).
- [ ] Das rote Fehlerband lässt sich mit × schliessen; ein voller Gerätespeicher wird als verständliche Meldung mit Handlungsanweisung angezeigt.
- [ ] Ein Datenbankfehler erscheint immer im roten Fehlerband; keine Aktion bleibt ohne sichtbare Reaktion — spätestens nach 8 Sekunden.
- [ ] Die Zurück-Geste (iPad, Android) führt vom Schacht zur Übersicht und zur Projektübersicht, ohne die App zu verlassen; ein Reload öffnet dieselbe Ansicht wieder.
