# Abnahmecheckliste

## Automatisierte Tests zuerst

```sh
npm test   # Build, Modell- und Strukturprüfungen, Logik-, Datenbank- und Oberflächentests im headless Firefox
```

`tests/node-tests.mjs` prüft unter anderem, dass jede von `src/lib/app.js` und `src/lib/app/` angesprochene HTML-ID im gebauten `dist/index.html` existiert. `tests/db-tests.html` und `tests/ui-tests.html` lassen sich auch von Hand über einen lokalen Webserver öffnen; sie schreiben in die lokale Datenbank des Browserprofils und räumen ihre Daten selbst wieder ab.

Die folgende Checkliste deckt ab, was die automatisierten Tests nicht erreichen: Kamera, Skizze, Gesten, Geräte und den Offline-Betrieb.

Zielgerät ist Tablet/iPad, primär im Querformat. Hauptaktionen sind permanent sichtbare, beschriftete Buttons. Selten gebrauchte Einstellungen liegen hinter genau einem beschrifteten Button: Exportformate im Dialog «Exportieren», Gemeinde-/Strassen-/Statusfilter hinter «Filter», Darstellung und Bereichs-Umschalter hinter dem Zahnrad «Einstellungen». Es gibt keine globale Kopfzeile; das Logo sitzt nur auf der Projektübersicht oben links, rein informativ ohne eigene Funktion.

## Daten und Navigation

- [ ] Erster Start zeigt eine leere Projektübersicht mit `Projekt erstellen` als nächstem Schritt.
- [ ] Projekt kann mit Standarddaten erstellt und bearbeitet werden.
- [ ] Projektname ist erforderlich; doppelte Projektnummer und Enddatum vor Startdatum werden blockiert.
- [ ] Ein Projekt zeigt die Anzahl seiner Schächte und wie viele davon in Bearbeitung sind.
- [ ] Datenbankupgrade ordnet bestehende aktive und gelöschte Schächte dem Projekt «Bestehende Schächte» zu.
- [ ] Neuer Schacht startet mit leerer Schacht-Nummer, aktuellem Datum und allen Bereichen.
- [ ] Die Schacht-Nummer nimmt Buchstaben an (z. B. «K12a»); am Tablet erscheint die Buchstaben-Tastatur.
- [ ] Die Dublettenprüfung berücksichtigt nur das geöffnete Projekt.
- [ ] Projektgemeinde wird bei neuen Schächten vorbelegt und bleibt bearbeitbar.
- [ ] Projektübersicht zeigt die Projekte als Liste, ohne Ansichtsumschalter.
- [ ] Mit der Maus markiert ein Klick ein Projekt bzw. einen Schacht, ein Doppelklick öffnet es; am Tablet öffnet ein Tippen direkt; Enter öffnet per Tastatur.
- [ ] Schachtzeilen zeigen `Verschieben` und `Löschen` als Icon-Buttons; Checkbox und Icons öffnen den Schacht nicht.
- [ ] Mindestens 7 Projekte mit Auftraggeber und Gemeinde sind ohne Scrollen der Seite sichtbar (iPad-Querformat, ca. 1024×768); darüber hinaus wird normal gescrollt.
- [ ] Im iPad-Querformat zeigt die Schachtübersicht mindestens 6 Schächte ohne Scrollen; die Formularschritte 1–4 und 6–8 passen ohne Scrollen (leere Leitungs- und Fotolisten).
- [ ] Jede Listenzeile zeigt `Bearbeiten` und `Löschen` als direkt sichtbare Icon-Buttons, ohne Menü.
- [ ] `Projekt erstellen`, `Importieren` und `Papierkorb` sind auf der Projektübersicht direkt als Buttons sichtbar; einen weiteren Import-Button gibt es nicht.
- [ ] Es gibt keine globale Kopfzeile mehr; `Papierkorb` ist ausschliesslich über die Projektübersicht erreichbar, dort aber immer direkt sichtbar.
- [ ] Das Logo ist nur auf der Projektübersicht oben links sichtbar, als Teil der Seite statt einer eigenen Kopfzeile.
- [ ] Projektübersicht und Formular zeigen keinen Button `Neuer Schacht`; einzige Ausnahme ist `Nächster Schacht`, das im letzten Schritt an der Stelle von `Weiter` steht.
- [ ] `Nächster Schacht` öffnet einen neuen Schacht ohne Nummer (Fokus im Nummernfeld) und übernimmt Gemeinde, Strasse und Visum.
- [ ] Auswahlfelder mit wenigen Optionen (z. B. Form, Durchmesser, Medium, Leitungsrichtung) sind Segment-Buttons: ein Tap wählt, ein zweiter Tap hebt die Auswahl auf.
- [ ] Die Schadenstufe steht als eigene Zeile unter der Zustandsliste (keine, 1–5 als Auswahlpunkte wie bei den Zuständen) mit dem Hinweis «Wird durch GeP Ing. ausgefüllt»; Stufe 4 und 5 sind rot beschriftet.
- [ ] Die Zustandsprüfung zeigt eine Zeile pro Art (Bezeichnung links, Optionen rechts).
- [ ] Leitungen erhalten je Richtung eigene Nummern (E1, E2 … / A1 … / Ü1 …); ein Richtungswechsel nummeriert neu, auch in PDF und XLSX.
- [ ] Gespeicherte Leitungen lassen sich am Tablet über die Zeile oder das Stift-Icon wieder öffnen und ändern.
- [ ] `Kontrolle` zeigt pro aktivem Bereich die erfassten Werte (Optionen mit ihrem Text, Leitungen, Mängel, Skizze und Fotos als Vorschau) oder «Nichts erfasst»; `Bearbeiten` und die Prüfhinweise springen direkt in den Schritt.
- [ ] Die Schrittliste zeigt pro Schritt den Ausfüllstand; vollständige Schritte sind grün markiert. Bemerkungsfelder zählen nicht mit.
- [ ] Am Telefon wechselt die Schrittauswahl über dem Fortschrittsbalken direkt in jeden aktiven Schritt.
- [ ] Gemeinde und Strasse schlagen die im Projekt bereits erfassten Werte vor.
- [ ] Toast-Meldungen erscheinen oben mittig und verdecken weder `Weiter` noch andere Aktionen.
- [ ] Die geöffnete Schachtübersicht zeigt genau einen Button `Schacht erfassen`: im leeren Projekt gross in der Mitte, sonst oben rechts.
- [ ] Das Zahnrad «Einstellungen» im Formular klappt die Darstellung und die sechs Bereichs-Umschalter (Deckel, Schacht, Leitungen, Zustand, Skizze, Fotos) auf; ein Tipp daneben schliesst es.
- [ ] Der Formularkopf zeigt `← <Projektname>`, den Titel mit Status-Badge und darunter nur Gemeinde · Strasse; der Status lässt sich nur in Schritt 8 ändern.
- [ ] Die Schrittliste zeigt kurze Namen (Allgemein, Deckel, Schacht …) ohne Umbruch; Medium und Gesamtzustand stehen in einer Zeile, der Langtext erscheint nach dem Antippen darunter.
- [ ] Schrittzähler und Fortschrittsbalken zählen nur aktive Bereiche (z. B. «Schritt 2 von 7» ohne Deckel).
- [ ] Feldänderung setzt `In Bearbeitung` und zeigt danach `Gespeichert`.
- [ ] Eine Eingabe unmittelbar vor `← <Projektname>`, `Projekte` oder dem Öffnen eines anderen Schachts wird noch gespeichert.
- [ ] Eine Änderung während eines laufenden Speichervorgangs geht nicht verloren.
- [ ] Reload und erneutes Öffnen führen zum zuletzt bearbeiteten Schritt.
- [ ] Keine leere oder auffällige Eingabe blockiert Schrittwechsel oder Speicherung.
- [ ] Nur doppelte Schacht-Nummern erzeugen einen Hinweis; leere oder nichtnumerische nicht.
- [ ] `Kontrolle` meldet «Keine Fotos eingefügt» und Arten der Zustandsprüfung ohne Kreuz – nur für aktive Bereiche.

## Übersicht und Papierkorb

- [ ] Beim Öffnen eines Projekts sind alle Filter zurückgesetzt.
- [ ] Ein leeres Projekt zeigt `Schacht erfassen` in der Mitte; Suche oder Filter ohne Treffer zeigen «Keine Treffer» mit `Filter zurücksetzen`.
- [ ] Das Aufnahmedatum erscheint in der Liste als TT.MM.JJJJ.
- [ ] Suche, Gemeinde- und Strassenfilter und Status-Chips funktionieren kombiniert; der Button `Filter` zeigt die Zahl aktiver Gemeinde-/Strassenfilter auch im zugeklappten Zustand.
- [ ] Sortierung bleibt nach Reload erhalten.
- [ ] `Exportieren` exportiert die Auswahl, ohne Auswahl das ganze Projekt; der Dialog nennt den Umfang.
- [ ] Einzelne und mehrere Schächte können in ein anderes Projekt verschoben werden.
- [ ] Nummernkollision im Zielprojekt bricht die gesamte Verschiebung ab.
- [ ] Schächte, Projekte, Fotos und Leitungen werden ohne Rückfrage entfernt; `Rückgängig` im Toast (ca. 7 Sekunden) stellt sie wieder her. Schächte und Projekte bleiben danach 30 Tage im Papierkorb.
- [ ] Endgültiges Löschen im Papierkorb verlangt eine Bestätigung; Abbrechen und ESC lassen die Daten unverändert.
- [ ] Die Status-Chips (Alle · Neu · In Bearbeitung · Exportiert) filtern mit einem Tap und zeigen die Anzahl je Status; `Filter zurücksetzen` setzt sie auf «Alle».
- [ ] Löschen verschiebt in den Papierkorb.
- [ ] Projekte mit aktiven oder gelöschten Schächten können jederzeit gelöscht werden.
- [ ] Projekt und zugehörige Schächte werden gemeinsam 30 Tage aufbewahrt.
- [ ] Der gelöschte Projekteintrag nennt die Anzahl seiner Schächte; diese erscheinen nicht zusätzlich einzeln in der Schachtliste.
- [ ] Wiederherstellung aktiviert zuvor aktive Schächte und lässt zuvor gelöschte Schächte im Papierkorb.
- [ ] Ein zuvor einzeln gelöschter Schacht bleibt auch nach mehrfachem Löschen und Wiederherstellen des Projekts gelöscht.
- [ ] Endgültiges Löschen eines Projekts entfernt Projekt und zugehörige Schächte.
- [ ] Wiederherstellen, endgültiges Löschen und 30-Tage-Bereinigung funktionieren.

## Medien

- [ ] Android und iOS/iPadOS: `Kamera öffnen` startet die Kamera-App des Geräts; nach jedem Foto bietet der Toast `Weiteres Foto` an, das die Kamera-App direkt wieder öffnet.
- [ ] Desktop: `Kamera öffnen` zeigt die eingebaute Kamera im Vollbild (ohne HTTPS: Dateiauswahl mit Hinweis).
- [ ] Eingebaute Kamera (Desktop oder `CAMERA_MODE = 'builtin'` in `src/lib/config.js`): Jede Aufnahme erscheint in der Leiste, Antippen verwirft sie, `n Fotos einfügen` übernimmt alle; `Abbrechen` mit Aufnahmen fragt nach; volle Auflösung (nicht 640×480).
- [ ] Schliessen der Kamera über den Button **und** über ESC schaltet die Kameraanzeige des Geräts wieder aus.
- [ ] Galerie akzeptiert mehrere Originaldateien.
- [ ] Foto antippen öffnet das Vollbild; Wischen und die Pfeile blättern.
- [ ] Sortieren: mit der Maus am Bild ziehen, am Tablet kurz gedrückt halten und ziehen; Wischen über die Fotos scrollt weiterhin.
- [ ] Löschen sitzt als Symbol oben rechts im Foto.
- [ ] Reihenfolge und Löschen bleiben nach Reload erhalten.
- [ ] Skizze unterstützt Farben, Raster, Radiergummi, Rückgängig, Wiederherstellen und Neustart.
- [ ] Der Radiergummi entfernt Striche, das Raster bleibt stehen.
- [ ] Farben sind runde Farbmuster.
- [ ] Die Zeichenfläche ist am Tablet im Querformat ohne Scrollen vollständig sichtbar; die Werkzeuge stehen bei flachem Querformat links.

## Import und Export

- [ ] Backup der bisherigen App bis Schema-Version 3 wird in ein neues Projekt mit dem Dateinamen importiert.
- [ ] Eine JSON-Datei, die kein Schachtprotokoll-Backup ist (z. B. `manifest.json`), wird abgewiesen und legt kein Projekt an.
- [ ] Projektfähiges Backup stellt Projekt und Schächte anhand ihrer IDs ohne Löschung weiterer Daten wieder her.
- [ ] Importkonflikt bricht ohne Teildaten ab.
- [ ] Frühere Lagewerte erscheinen weder im neuen Datensatz noch in Exportdateien.
- [ ] PDF-Vorschau und heruntergeladene PDFs enthalten Logo und aktive Bereiche.
- [ ] XLSX enthält im Blatt «Schächte» eine Zeile pro Schacht und zusätzliche Blätter für Leitungen, Zustand, Fotos, Skizzenpunkte, Projekt und Rohdaten.
- [ ] PDF, XLSX, JSON, ZIP und Dateinamen enthalten Projektname und Projektnummer.
- [ ] Komplett-ZIP enthält im Projektordner Manifest und XLSX sowie pro Schacht einen eindeutigen Ordner mit PDF, einzeln importierbarer JSON-Datei und dem Unterordner `Bilder_Skizze`.
- [ ] Erfolgreicher Export setzt `Exportiert`; spätere Änderung setzt `In Bearbeitung`.

## Geräte und Offline-Betrieb

- [ ] Querformat auf Tablet und iPad ist ohne horizontales Seiten-Scrolling bedienbar.
- [ ] Android-Tablet 1920×1200 (Chrome, Querformat), mit Anzeigegrösse Standard und gross: Schritte 1–4 und 6 ohne Scrollen, Navigation immer sichtbar.
- [ ] Android: Die Bildschirmtastatur verdeckt das fokussierte Feld nicht (z. B. «Bemerkungen», «Skizzenbeschreibung», Leitungsdialog).
- [ ] Android: `PDF-Vorschau` öffnet das Teilen-Menü bzw. den PDF-Betrachter des Geräts; dauert das Erzeugen lange, erscheint «PDF ist bereit» mit `Öffnen`. `PDF herunterladen` speichert die Datei.
- [ ] iPad-Querformat, Bildschirmtastatur: Ein Feld am unteren Rand eines Schritts (z. B. «Bemerkungen») antippen, tippen, Tastatur schliessen – die Seite steht danach wieder bündig, Fusszeile mit `Zurück`/`Weiter` und Seitenleiste sind vollständig sichtbar, kein leerer Streifen unten.
- [ ] Wischgeste wechselt Schritte, aber nicht beim Zeichnen oder in Eingabefeldern.
- [ ] App startet nach erstem vollständigem Laden ohne Netzwerk.
- [ ] Ohne Netzwerk bleiben Schriftbild und Logo unverändert.
- [ ] Ein PDF-Export gelingt auch offline.
- [ ] Nach einem Update (neuer Build, `VERSION` in `dist/service-worker.js` ändert sich): Ein Reload lädt die App, danach lädt sie sich einmal selbst neu und zeigt den neuen Stand; während einer Schacht-Bearbeitung oder mit ungespeicherten Eingaben bleibt das automatische Neuladen aus.

## Darstellung und Tastatur

- [ ] `Hell / Dunkel / Sonne` (Projektübersicht und Formular) schaltet die Darstellung um; die Wahl bleibt auf dem Gerät nach dem Neuladen erhalten, ohne kurz eine andere Darstellung zu zeigen. Ohne eigene Wahl folgt sie der Systemeinstellung Hell/Dunkel.
- [ ] In Dunkel sind Texte, Status, Prüfhinweise, Banner und Dialoge gut lesbar; die Skizze bleibt weiss.
- [ ] In «Sonne» sind alle Texte, Segment-Buttons, Status und Prüfhinweise in direkter Sonne lesbar.
- [ ] Desktop: `Strg`/`⌘`+`S` speichert ohne Browserdialog; `Bild ↓`/`Bild ↑` und ausserhalb von Feldern `→`/`←` wechseln Schritte; `Esc` geht zur Übersicht; `N` erfasst einen Schacht bzw. ein Projekt; `/` springt in die Suche; `?` zeigt die Übersicht der Kürzel.
- [ ] In Eingabefeldern und Segment-Buttons behalten Pfeiltasten ihre normale Funktion.

## Mehrere Tabs

Zwei offene Tabs sind zwei Datenbankverbindungen. Gefährlich ist dabei nicht die
zweite Verbindung selbst, sondern eine **blockierte Warteschlange**: Wartet ein
Upgrade oder ein `deleteDatabase` auf eine Verbindung, die sich nicht schliesst,
dann erhält jede weitere `open()`-Anfrage auf dieselbe Datenbank **kein einziges
Ereignis** — weder `onsuccess` noch `onerror` noch `onblocked`. Sie bleibt für
immer offen. Genau daran blieb die App früher stumm stehen.

`js/db.js` schliesst seine Verbindung bei `versionchange` und begrenzt jeden
Öffnungsversuch mit `DB_OPEN_TIMEOUT_MS` (8 s). `tests/db-tests.html` stellt den
Fall nach; die Punkte hier prüfen ihn am Gerät.

- [ ] Zwei Tabs derselben Version lassen sich parallel bedienen; Änderungen im einen Tab erscheinen im anderen nach `Übersicht` oder Reload.
- [ ] Alter Tab offen lassen, neuen Tab mit erhöhter `DB_VERSION` laden: Der neue Tab öffnet die Datenbank, der alte meldet beim nächsten Klick einen sichtbaren Fehler statt stillzustehen.
- [ ] Nach dem Schliessen des alten Tabs arbeitet der neue Tab weiter; ein Reload des alten Tabs genügt, um ihn wieder nutzbar zu machen.
- [ ] Wird ein Tab während eines Speichervorgangs geschlossen, bleibt der andere bedienbar.
- [ ] Ein Datenbankfehler erscheint immer im roten Fehlerband; keine Aktion bleibt ohne sichtbare Reaktion — spätestens nach 8 Sekunden.
- [ ] Nach 7 Tagen ohne vollständiges Backup und mit geänderten Schächten zeigt die Projektzeile «Backup fällig» und die Schachtübersicht einen Hinweis mit `Jetzt sichern (ZIP)`; ein ZIP- oder JSON-Export des ganzen Projekts setzt die Erinnerung zurück, ein Export einer Auswahl nicht.
- [ ] Die Zurück-Geste (iPad, Android) führt vom Schacht zur Übersicht und zur Projektübersicht, ohne die App zu verlassen; ein Reload öffnet dieselbe Ansicht wieder.
- [ ] Über eine LAN-Adresse (http://192.168.…) lassen sich Projekte und Schächte erfassen; ein Hinweis nennt die fehlenden Funktionen (Offline, Kamera, dauerhafter Speicher).
- [ ] Die Projektübersicht zeigt den belegten Speicher und ob er dauerhaft gesichert ist; `Dauerhaft speichern` fragt den Browser an (Firefox: Dialog, installierte App in Chrome/Safari: ohne Dialog) und meldet das Ergebnis.
- [ ] Das rote Fehlerband lässt sich mit × schliessen; ein voller Gerätespeicher wird als verständliche Meldung mit Handlungsanweisung angezeigt.
- [ ] Ein Datenbank-Upgrade, das länger als 8 Sekunden dauert (grosser Altbestand), läuft ohne Fehlermeldung durch.
