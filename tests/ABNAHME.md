# Abnahmecheckliste

## Automatisierte Tests zuerst

```sh
node tests/node-tests.mjs         # Modell- und Strukturprüfungen
node tests/run-browser-tests.mjs  # Datenbank- und Oberflächentests im headless Browser
```

`tests/node-tests.mjs` prüft unter anderem, dass jede von `js/app.js` angesprochene HTML-ID in `index.html` existiert. `tests/db-tests.html` und `tests/ui-tests.html` lassen sich auch von Hand über einen lokalen Webserver öffnen; sie schreiben in die lokale Datenbank des Browserprofils und räumen ihre Daten selbst wieder ab.

Die folgende Checkliste deckt ab, was die automatisierten Tests nicht erreichen: Kamera, Skizze, Gesten, Geräte und den Offline-Betrieb.

## Daten und Navigation

- [ ] Erster Start zeigt eine leere Projektübersicht mit `Projekt erstellen` als nächstem Schritt.
- [ ] Projekt kann mit Standarddaten erstellt und bearbeitet werden.
- [ ] Projektname ist erforderlich; doppelte Projektnummer und Enddatum vor Startdatum werden blockiert.
- [ ] Ein Projekt zeigt Anzahl und Statusverteilung seiner Schächte.
- [ ] Datenbankupgrade ordnet bestehende aktive und gelöschte Schächte dem Projekt «Bestehende Schächte» zu.
- [ ] Neuer Schacht erhält Nummernvorschlag, aktuelles Datum und alle Bereiche.
- [ ] Nummernvorschlag und Dublettenprüfung berücksichtigen nur das geöffnete Projekt.
- [ ] Projektgemeinde wird bei neuen Schächten vorbelegt und bleibt bearbeitbar.
- [ ] Projektübersicht zeigt standardmässig Kacheln und kann auf eine Listenansicht umgeschaltet werden.
- [ ] Der Umschalter verwendet zugängliche Kachel- und Listen-Symbole mit `aria-pressed`.
- [ ] Kachel und Listenzeile öffnen per Klick oder Tastatur die Schachtübersicht des Projekts.
- [ ] Projekt bearbeiten und löschen sind nur über das Drei-Punkte-Menü der Kachel oder Listenzeile erreichbar.
- [ ] Projekt erstellen, Projekt-Backup importieren und Papierkorb sind über «Weitere Aktionen» erreichbar.
- [ ] Auf schmalen Bildschirmen bleibt der Papierkorb über «Weitere Aktionen» erreichbar, obwohl die Kopfzeile ihn ausblendet.
- [ ] Projektübersicht und Formular zeigen keinen Button `Neuer Schacht`.
- [ ] Die geöffnete Schachtübersicht zeigt genau einen Button `Schacht erfassen`.
- [ ] Feldänderung setzt `In Bearbeitung` und zeigt danach `Gespeichert`.
- [ ] Eine Eingabe unmittelbar vor `Übersicht`, `Projekte` oder dem Öffnen eines anderen Schachts wird noch gespeichert.
- [ ] Eine Änderung während eines laufenden Speichervorgangs geht nicht verloren.
- [ ] Reload und erneutes Öffnen führen zum zuletzt bearbeiteten Schritt.
- [ ] Keine leere oder auffällige Eingabe blockiert Schrittwechsel oder Speicherung.
- [ ] Doppelte und nichtnumerische Nummern erzeugen Hinweise.

## Übersicht und Papierkorb

- [ ] Suche, Gemeinde-, Strassen- und Statusfilter funktionieren kombiniert.
- [ ] Sortierung bleibt nach Reload erhalten.
- [ ] Mehrfachauswahl steuert alle Übersichtsexporte.
- [ ] Einzelne und mehrere Schächte können in ein anderes Projekt verschoben werden.
- [ ] Nummernkollision im Zielprojekt bricht die gesamte Verschiebung ab.
- [ ] Jede Löschaktion verlangt eine Bestätigung; Abbrechen und ESC lassen die Daten unverändert.
- [ ] Löschen verschiebt in den Papierkorb.
- [ ] Projekte mit aktiven oder gelöschten Schächten können jederzeit gelöscht werden.
- [ ] Projekt und zugehörige Schächte werden gemeinsam 30 Tage aufbewahrt.
- [ ] Der gelöschte Projekteintrag nennt die Anzahl seiner Schächte; diese erscheinen nicht zusätzlich einzeln in der Schachtliste.
- [ ] Wiederherstellung aktiviert zuvor aktive Schächte und lässt zuvor gelöschte Schächte im Papierkorb.
- [ ] Ein zuvor einzeln gelöschter Schacht bleibt auch nach mehrfachem Löschen und Wiederherstellen des Projekts gelöscht.
- [ ] Endgültiges Löschen eines Projekts entfernt Projekt und zugehörige Schächte.
- [ ] Wiederherstellen, endgültiges Löschen und 30-Tage-Bereinigung funktionieren.

## Medien

- [ ] Kamera öffnet im Vollbild oder verwendet den nativen Fallback.
- [ ] Schliessen der Kamera über den Button **und** über ESC schaltet die Kameraanzeige des Geräts wieder aus.
- [ ] Galerie akzeptiert mehrere Originaldateien.
- [ ] Reihenfolge und Löschen bleiben nach Reload erhalten.
- [ ] Skizze unterstützt Farben, Raster, Radiergummi, Rückgängig, Wiederherstellen und Neustart.

## Import und Export

- [ ] Backup der bisherigen App bis Schema-Version 3 wird importiert.
- [ ] Ältere Backups werden dem geöffneten Projekt zugewiesen und ohne geöffnetes Projekt abgewiesen.
- [ ] Projektfähiges Backup stellt Projekt und Schächte anhand ihrer IDs ohne Löschung weiterer Daten wieder her.
- [ ] Importkonflikt bricht ohne Teildaten ab.
- [ ] Frühere Lagewerte erscheinen weder im neuen Datensatz noch in Exportdateien.
- [ ] PDF-Vorschau und heruntergeladene PDFs enthalten Logo und aktive Bereiche.
- [ ] XLSX enthält genau eine Zeile pro Schacht.
- [ ] PDF, XLSX, JSON, ZIP und Dateinamen enthalten Projektname und Projektnummer.
- [ ] Komplett-ZIP enthält JSON, Originalfotos, Skizze, PDF, XLSX und Manifest.
- [ ] Erfolgreicher Export setzt `Exportiert`; spätere Änderung setzt `In Bearbeitung`.

## Geräte und Offline-Betrieb

- [ ] Querformat auf Tablet und iPad ist ohne horizontales Seiten-Scrolling bedienbar.
- [ ] Wischgeste wechselt Schritte, aber nicht beim Zeichnen oder in Eingabefeldern.
- [ ] App startet nach erstem vollständigem Laden ohne Netzwerk.
- [ ] Ohne Netzwerk bleiben Schriftbild und Logo unverändert.
- [ ] Ein PDF-Export gelingt auch offline.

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
