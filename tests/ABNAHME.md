# Abnahmecheckliste

## Daten und Navigation

- [ ] Erster Start zeigt eine leere Projektübersicht.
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
- [ ] Projekt erstellen und Projekt-Backup importieren sind über «Weitere Aktionen» erreichbar.
- [ ] Projektübersicht und Formular zeigen keinen Button `Neuer Schacht`.
- [ ] Die geöffnete Schachtübersicht zeigt genau einen Button `Schacht erfassen`.
- [ ] Feldänderung setzt `In Bearbeitung` und zeigt danach `Gespeichert`.
- [ ] Reload und erneutes Öffnen führen zum zuletzt bearbeiteten Schritt.
- [ ] Keine leere oder auffällige Eingabe blockiert Schrittwechsel oder Speicherung.
- [ ] Doppelte und nichtnumerische Nummern erzeugen Hinweise.

## Übersicht und Papierkorb

- [ ] Suche, Gemeinde-, Strassen- und Statusfilter funktionieren kombiniert.
- [ ] Sortierung bleibt nach Reload erhalten.
- [ ] Mehrfachauswahl steuert alle Übersichtsexporte.
- [ ] Einzelne und mehrere Schächte können in ein anderes Projekt verschoben werden.
- [ ] Nummernkollision im Zielprojekt bricht die gesamte Verschiebung ab.
- [ ] Löschen verschiebt in den Papierkorb.
- [ ] Projekte mit aktiven oder gelöschten Schächten können jederzeit gelöscht werden.
- [ ] Projekt und zugehörige Schächte werden gemeinsam 30 Tage aufbewahrt.
- [ ] Wiederherstellung aktiviert zuvor aktive Schächte und lässt zuvor gelöschte Schächte im Papierkorb.
- [ ] Endgültiges Löschen eines Projekts entfernt Projekt und zugehörige Schächte.
- [ ] Wiederherstellen, endgültiges Löschen und 30-Tage-Bereinigung funktionieren.

## Medien

- [ ] Kamera öffnet im Vollbild oder verwendet den nativen Fallback.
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
