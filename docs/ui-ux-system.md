# UI/UX-System

## Zweck

Das UI/UX-System hält die Bedienung von Schachtprotokoll Next über alle Ansichten hinweg konsistent. Es gilt für die Projektübersicht, Schachtübersicht, Formulare, Tabellen, Medienansichten und Dialoge.

Die Oberfläche baut auf dem BKW-Designsystem **Fuse** auf (https://fuse.bkw.com, Brief in `docs/design/Design_System.md`). Fuse liefert Web Components (`bkw-*`), Tokens (`--bkw-*`) und die Schrift BKW XFavorit; der Build liegt lokal unter `public/vendor/fuse/` (aktualisieren mit `node scripts/fuse-holen.mjs`), damit die App offline läuft. Wo Fuse eine Komponente hat, wird sie verwendet; eigene Elemente folgen den Fuse-Mustern und -Tokens. Es gibt drei Darstellungen: Hell, Dunkel und Sonne.

Erscheinungsbild wie in Fuse: weisse Seite, Karten als graue Fläche ohne Rand mit 4-px-Balken oben (`bkw-card-action`), Titel schwarz in XFavorit Extended, Labels und Metadaten in Extended Medium, Fliesstext und Feldinhalte in XFavorit Book. Petrol `#155c6b` nur für Aktionen und Links, Orange `#ff4100` nur als Marker (Fortschritt, Overline, markierte Karte), weiche Fuse-Schatten nur für schwebende Flächen.

## Gestaltungsprinzipien

- Aufgaben und Primäraktionen sind pro Ansicht klar erkennbar.
- Sekundäre Aktionen bleiben verfügbar, konkurrieren aber nicht mit der Hauptaktion.
- Speichervorgang und Fehler werden immer sichtbar und verständlich kommuniziert. Einen Schachtstatus (Neu / In Bearbeitung / Exportiert) gibt es nicht.
- Jede Aktion gibt es pro Ansicht nur einmal; Dialoge haben entweder `Abbrechen` oder ein × (nur wo es keinen anderen Ausgang gibt), Zurück geht immer über `← …` oben links.
- Endgültige Löschungen verlangen eine explizite Bestätigung; alles, was in den Papierkorb geht oder im Schacht bleibt, lässt sich per `Rückgängig` zurückholen.
- Textbeschriftungen bleiben auch ohne Farbe oder Symbol verständlich.
- Bedienung mit Tastatur, Touch und reduzierter Bewegung wird unterstützt.

## Tokens

Die Tokens liegen in [theme.css](../src/styles/theme.css) unter `:root` und zeigen auf Fuse. Farben über die themenabhängigen `--_bkw-color-*` (nur sie wechseln mit `data-theme`), Grössen, Abstände, Radien und Gewichte über `--bkw-*`. Die App selbst spricht nur `--color-…`, `--text-…`, `--space-…`, `--radius-…` und `--weight-…` an. Eigen sind die Warnfarbe (Fuse kennt als «warning» nur Rot, das hier «danger» ist), der kräftigere Feldrand (3:1 für draussen) und die Darstellung Sonne.

| Bereich | Tokens |
| --- | --- |
| Farbrollen | `--color-bg`, `--color-surface`, `--color-text`, `--color-text-muted`, `--color-border`, `--color-brand`, `--color-accent`, `--color-success`, `--color-warning`, `--color-danger` |
| Bannerflächen | `--color-warning-surface`, `--color-on-warning-surface`, `--color-danger-surface`, `--color-on-danger-surface` |
| Typografie | `--font-body` (XFavorit), `--font-display` (XFavorit Extended), `--text-xs` bis `--text-xl` (Fuse-Skala 12–32 px), `--weight-book` (350), `--weight-medium` (500, nur Extended), `--weight-bold` (740) |
| Abstand | `--space-1` bis `--space-10` |
| Form | `--radius-sm` (2 px), `--radius-md`, `--radius-lg` (je 4 px), `--radius-full` (Pillen), `--border-width` (1.2 px), `--control-height` |
| Tiefe | `--shadow-sm`, `--shadow-md` (beide `none`), `--shadow-overlay` (`bkw-shadow-strong`) für Dialoge, Einstellungen und Toast |
| Layout | `--content-max` |

## Komponenten

### Buttons

Buttons sind `bkw-button`:

- `variant="primary"`: wichtigste Aktion der Ansicht
- `variant="secondary"`: sekundäre Aktion
- `variant="ghost"`: Navigation oder unaufdringliche Aktion
- `class="button--danger"` auf secondary oder ghost: Löschen; färbt über die Fuse-Button-Variablen rot, weil Fuse kein «danger» kennt
- Icon-Buttons: `icon="trash"` (Fuse-Icon) mit `hide-label` und der Beschriftung als Inhalt

Ohne `size` sind Fuse-Buttons 44 px hoch (bei Touch 48 px) mit 16 px Schrift. Eigene Buttons gibt es nur, wo Fuse keine passende Komponente hat: `.tool-button` (Skizzen-Werkzeuge, Pille wie Filter-Tags, aktiv `.is-active`), die Foto-Kacheln, der Kamera-Auslöser, der Button im Toast und der Fehlerbanner (`.button`, `.icon-button`), der bewusst ohne Fuse funktioniert, weil `boot.js` ihn auch zeigt, wenn die App samt Fuse nicht startet.

Fuse-Eigenheiten: `bkw-button` sendet Formulare ohne `submitter` ab (die Bestätigung läuft deshalb über `data-action`) und zählt nicht für das Absenden mit Enter (die Dialogformulare tun das selbst). ARIA-Zustände gehen über die Eigenschaft `aria`, nicht über Attribute am Host. Tastaturkürzel prüfen das Feld im Shadow DOM (`composedPath()[0]`). In Astro boolesche Attribute als `active={bedingung || undefined}` schreiben, sonst steht `active="false"` im HTML.

### Formulare

Formularfelder werden als `label` mit sichtbarer Beschriftung aufgebaut. Fuse hat keine Formularfelder; Eingaben, Auswahllisten und Segmente folgen dem Fuse-Suchfeld (4 px Ecken, 1.2 px Rand, Hover-Fläche), der Rand bleibt mit 3:1 Kontrast kräftiger. Labels stehen in XFavorit Extended Medium, die Feldinhalte ausdrücklich in Book.

Auswahlfelder mit bis zu vier kurzen Optionen sind Segment-Buttons: Die Komponente `SegmentedField.astro` rendert beim Build eine `.segmented-field` mit `.segmented`/`.segmented__option` und einem versteckten `select[data-segmented]`, das die Datenquelle bleibt; `syncSegmented()` überträgt dessen Wert in die Buttons. Lange Optionen erhalten einen Kurztext für den Button (z. B. `MW`) und einen Langtext (`MW – Mischwasser`), der im `select`, in der Kontrolle und nach dem Antippen unter den Buttons (`.segmented__hint`) steht. Segmente sind Pillen; das gewählte ist gefüllt wie ein Primary-Button (bewusst kräftiger als die grauen Fuse-Tabs, damit die Wahl draussen erkennbar bleibt). Ein Tap wählt, ein zweiter Tap auf dasselbe Segment hebt die Auswahl auf. Längere Listen bleiben `select`. Die Schadenstufe ist keine Segmentgruppe, sondern eine Zeile `.damage-level` im Stil der Zustandsliste; Stufe 4–5 sind rot beschriftet (`.damage-level__severe`).

Gemeinde und Strasse schlagen über `datalist` die im Projekt bereits erfassten Werte vor. Hinweise stehen in `.field-hint`. Fehlerfelder erhalten `aria-invalid="true"` und eine verständliche Fehlermeldung.

### Flächen und Daten

- `.toolbar`: Suche (`bkw-search-bar`) und Sortierung ohne eigenen Kasten; Gemeinde und Strasse in `#filter-panel` hinter dem Button `Filter`, der aktive Filter zählt. Ausnahme von der Regel sichtbarer Beschriftungen: Suche und Sortierung tragen ihre Beschriftung als Platzhalter bzw. gewählten Wert, das `label` ist `sr-only`
- `.selection-bar`: was es nur für eine Auswahl gibt (`Verschieben`, `Auswahl aufheben`); `Exportieren` oben nimmt die Auswahl mit. In der Zeile bleibt nur `Löschen`
- `.project-card`: Projekt als Listenzeile (öffnen, `Löschen`; bearbeitet wird in der Schachtübersicht) im Stil von `bkw-card-action`; markiert mit der orangen Verlaufslinie der hervorgehobenen Fuse-Karte
- `[data-open]`: Projektkarte, Schacht- und Leitungszeile. Mit der Maus markiert ein Klick (`.is-highlighted`) und ein Doppelklick öffnet; Touch, Stift und Tastatur öffnen direkt. Bedienelemente in der Zeile (Checkbox, Icons) behalten ihre eigene Aktion
- `.truncate`: einzeilige Kürzung mit Auslassungspunkten
- `.section-settings`: Zahnrad «Einstellungen» (`details`/`summary`) rechts im Kopf der Projektübersicht (Darstellung) und des Formulars (Darstellung und sichtbare Bereiche); das schwebende `.settings-panel` und schliesst bei `Esc` oder einem Tipp daneben
- `.table-card`: Tabelle im Stil von `bkw-table` (1 px Rahmen, Kopf leicht grau in Extended Medium, nur waagrechte Linien), mit horizontalem Überlauf auf kleinen Bildschirmen. Native Tabelle, weil Markieren, Doppelklick und Tastatur daran hängen
- Hinweis-Tags wie «Backup fällig»: `bkw-tag` (Gletscherblau) mit Fuse-Icon, erzeugt über `statusTag()`/`tagContent()` in `dom.js`
- `.empty-state` und `.inline-empty`: leerer Inhalt als graue Karte mit nächster sinnvoller Aktion; im leeren Projekt steht `Schacht erfassen` nur dort, nicht zusätzlich oben rechts
- `#records-no-results`: Suche oder Filter ohne Treffer, mit `Filter zurücksetzen`; getrennt vom Leerzustand eines Projekts ohne Schächte

### Dialoge und Rückmeldungen

- `.modal` und `.modal-card`: Formular- und Bestätigungsdialoge; über dem Titel `bkw-overline`
- `#confirm-dialog` bestätigt endgültiges Löschen im Papierkorb und das Verwerfen eines lokalen Entwurfs.
- `#record-compare` bleibt bei einer abgewiesenen Schachtänderung im Formular sichtbar. `#conflict-dialog` stellt die Eingaben beider Fassungen gegenüber. Das Schliessen des Dialogs lässt den Entwurf unverändert.
- `.toast--action`: Toast mit Aktion (7 Sekunden): `Rückgängig` statt Bestätigung beim Löschen von Schächten, Projekten, Fotos und Leitungen (Fotos und Leitungen nur im selben Schacht), `Weiteres Foto` nach der Kamera-App, `Öffnen` für ein geteiltes PDF
- `#export-dialog`: alle Exportformate; exportiert die Auswahl, ohne Auswahl das ganze Projekt
- `#storage-status`: Belegung des lokalen Speichers und ob er dauerhaft gesichert ist (`navigator.storage`), unten in der Mitte der Projektübersicht; ohne Schutz in Warnfarbe mit `Dauerhaft speichern`. Die Anfrage läuft nur nach einer Benutzeraktion (Button oder neues Projekt), weil Firefox dafür einen Dialog zeigt
- `#backup-hint` und «Backup fällig» erinnern nach sieben Tagen an Änderungen bei Projekt, Schächten und Papierkorb. Ein bereitgestellter Download gilt bis zur Prüfung als unbestätigt. «Jetzt sichern (ZIP)» sichert das ganze Projekt.
- `.system-banner`: Hinweise «Offline» und «Unsichere Verbindung» als `bkw-banner`; der Fehlerbanner bleibt ohne Fuse (siehe Buttons); die Fehlermeldung lässt sich über `.system-banner__close` schliessen und übersetzt bekannte Browserfehler (z. B. voller Speicher) in eine Handlungsanweisung
- `#toast.is-visible`: kurzlebige Erfolgsmeldung oben mittig, ohne Unterbrechung des Arbeitsablaufs und ohne Aktionen zu verdecken

### Formulardurchlauf

Der Formularkopf zeigt links `← <Projektname>` (zurück zur Schachtübersicht), daneben den Titel und darunter Gemeinde · Strasse, rechts das Zahnrad «Einstellungen».

`.step-shell` enthält die Schrittübersicht (Schritte als Pillen wie Fuse-Tabs, der aktive dunkler grau) und den aktuellen Formularschritt. Der Fortschritt wird über `#progress-bar` (`role="progressbar"`), `#step-counter` und den aktuellen Schritt im `#step-list` (`aria-current="step"`) sichtbar gemacht. Position und Gesamtzahl zählen nur die aktiven Bereiche. Jeder Schritt zeigt in `.step-status` seinen Ausfüllstand (z. B. `3/7`, Anzahl Leitungen oder Fotos); vollständige Schritte erhalten `.step-number.is-complete`. Bemerkungsfelder (`data-optional`) zählen nicht mit. Schrittliste und Schrittauswahl zeigen den kurzen Namen (`label` in `STEPS`: Allgemein, Deckel, Schacht …), die Überschrift im Schritt den langen (`title`). Ohne Schrittliste (Telefon) übernimmt `#step-picker` die direkte Schrittwahl, dort zeigen auch Punkte in der Navigation (`#step-position`) die Position. Die Leitungstabelle blendet Spalten ohne Wert aus.

Die Zustandsprüfung steht als Zeilenliste (`.condition-group`: Bezeichnung links, Optionen rechts). Die Skizze füllt den Schritt ohne Scrollen: `SketchPad.fitInto()` passt die Zeichenfläche (3:2) in `.sketch-stage` ein; im flachen Querformat stehen die Werkzeuge links. Der Radiergummi wirkt nur auf der Strich-Ebene, nicht auf dem Raster. Farben sind runde Farbmuster (`.sketch-swatch`). Fotokarten (`.photo-card`): Antippen öffnet das Vollbild (`#photo-viewer`, Wischen zum Blättern), Ziehen am Bild sortiert (Touch nach kurzem Halten, Tastatur mit Pfeiltasten), Löschen sitzt als Symbol oben rechts. `Kamera öffnen` nutzt auf Android und iOS die Kamera-App des Geräts, danach bietet der Toast `Weiteres Foto` an; auf anderen Geräten nimmt die eingebaute Kamera eine Serie auf (`.camera-shots`), die erst `n Fotos einfügen` übernimmt. Umschalten über `CAMERA_MODE` in `src/lib/config.js`.

Schritt 8 fasst pro aktivem Bereich die erfassten Werte zusammen (`.review-card` mit `Bearbeiten`, Werte aus Beschriftung und Optionstext des Formulars); Prüfhinweise sind `bkw-banner` (inline, Text in `headline`) ohne eigene Buttons; in den Schritt geht es über die Schrittliste oder `Bearbeiten` in der Karte. Gespeichert wird automatisch; unter der Zusammenfassung steht nur `PDF-Vorschau` (zurück zur Übersicht geht es oben über den Projektnamen), weitere PDF-Varianten liegen im Export. Als Hauptaktion steht `Nächster Schacht` (`#next-record`) im letzten Schritt an der Stelle von `Weiter`. Der neue Schacht übernimmt die Projektgemeinde und das letzte Visum. Strassenvorschläge stammen aus dem geöffneten Projekt. Schachtnummer und Parzelle bleiben leer. Auf kleinen Bildschirmen wird die Seitenleiste zu einer kompakten Fortschrittsanzeige.

## Navigation

Jede Ansicht hat eine Adresse (`#/`, `#/projekt/<id>`, `#/projekt/<id>/schacht/<id>`, `#/papierkorb`). Zurück-Geste und Browser-Zurück führen durch die Ansichten, ein Reload stellt die geöffnete Ansicht wieder her. `← <Projektname>` im Formular und `← Projekte` gehen per `history.back()` zurück, wenn sie die vorherige Ansicht ansteuern, damit kein doppelter Verlaufseintrag entsteht. Schrittwechsel und `Nächster Schacht` erzeugen keinen eigenen Eintrag.

## Zustände

- Hover: leichte Hervorhebung der Fläche oder Linie
- Fokus: sichtbarer Fokusrahmen mit ausreichendem Kontrast
- Aktiv: `.is-active`; aufgeklappte Einstellungen über `aria-expanded="true"` bzw. `details[open]`
- Deaktiviert: native `disabled`-Attribute; reduzierte Opazität und keine Interaktion
- Speichern: `#save-status.save-status--saving`
- Gespeichert: neutraler Status mit Erfolgston
- Fehler: `.system-banner--error`, `bkw-banner` (`.review-hint`) oder `.save-status--error`
- Destruktiv: `Rückgängig` im Toast; Bestätigungsdialog nur vor endgültigem Löschen

## Dichte

Ziel ist das iPad im Querformat (1024×768): Formularschritte ohne lange Listen passen ohne Scrollen, die Schachtübersicht zeigt mindestens 6 Zeilen. Platz entsteht durch knappe Abstände, nicht durch kleinere Touchflächen – Controls bleiben 44 px, bei Touch 48 px hoch. Schrittköpfe zeigen Titel und Untertitel in einer Zeile ohne Nummernkreis, die Nummer steht in der Schrittliste. Die Zeichenfläche richtet ihre Grösse nach der verfügbaren Höhe.

Zweites Ziel ist das Android-Tablet mit 1920×1200 im Querformat. Chrome meldet je nach Anzeigegrösse 1280×800 oder 960×600 CSS-Pixel (abzüglich Browserleiste); für flache Querformate (`max-height: 820px`) werden Kopf, Seitenleiste und Abstände knapper. Ab 1400 px Breite sind die Formularschritte dreispaltig.

## Responsive Verhalten

[global.css](../src/styles/global.css) lädt [responsive.css](../src/styles/responsive.css) zuletzt. Darin gilt die feste Reihenfolge für Touch (Grössen), Touch ab 1024 px, ab 1400 px, flaches Querformat, bis 1100 px, bis 760 px, Touch-Tablet hochkant, reduzierte Bewegung. Bei gleicher Spezifität gewinnt die spätere Regel; neue Regeln kommen in den passenden Block statt in einen neuen.

- Desktop: mehrspaltige Toolbars, Projektliste und Stepper-Seitenleiste
- Bis 1100 px: Stepper und Medienraster werden kompakter
- Bis 760 px: einspaltige Formulare, Kartenlisten und mobile Tabellen-Darstellung
- Touch-Flächen bleiben mindestens 44 px hoch
- Die App erzeugt kein horizontales Seiten-Scrolling; Tabellen dürfen innerhalb ihrer Karte horizontal scrollen
- Keine Schaltfläche ragt über den Rand: Button-Reihen brechen um (`flex-wrap`), Raster geben der Mitte `minmax(0, 1fr)`, Panels am Zahnrad nehmen am Telefon die ganze Kopfbreite. Geprüft von 360 bis 1280 px Breite

## Darstellung und Tastatur

Die Wahl steht in `data-darstellung` (`hell`, `dunkel`, `sonne`) am `<html>`; `data-theme` trägt nur `light` oder `dark` für Fuse (Sonne baut auf Hell auf). Hell und Dunkel kommen ganz aus Fuse (Dunkel: Fuse-Grautöne, Gletscherblau als Marke). `:root[data-darstellung="sonne"]` setzt Schwarz auf Weiss, schwarze Linien, 2 px Rahmen und fette Labels und überschreibt dafür auch die Fuse-Tokens (`--_bkw-color-*`), den aktiven Chip über `::part(filter-tag)`. Orange (`--color-accent`) erreicht auf Weiss nur 3.5:1 und dient nur als Marker, nie als Text; der Fokusring ist das Pink von Fuse. Die Umschaltung `ThemeSwitch.astro` (`bkw-filter-tags`, «Hell / Dunkel / Sonne») sitzt in Projektübersicht und Formular unter «Einstellungen»; die Wahl liegt pro Gerät in `localStorage` (`schachtprotokoll.darstellung`). Ohne eigene Wahl setzt das Inline-Skript im `<head>` vor dem ersten Zeichnen Hell oder Dunkel nach der Systemeinstellung; der frühere Kontrastschalter wird als Sonne übernommen. Tastaturkürzel (`#shortcuts-dialog`, Taste `?`) gelten ausserhalb von Eingabefeldern und Dialogen; `Strg`/`⌘`+`S` überall.

## Accessibility

- Dokumentensprache ist `de-CH`.
- Interaktive Elemente sind echte Buttons, Links, Formulare oder Dialoge.
- Icon-only-Buttons besitzen `aria-label`.
- Status- und Speichermeldungen verwenden `role="status"` oder `role="alert"`.
- Fokuszustände bleiben sichtbar.
- Animationen werden unter `prefers-reduced-motion: reduce` minimiert.
- Farbe ist nie das einzige Merkmal für Status oder Fehler.

## Verwendung

```html
<bkw-button variant="primary" data-action="new-record">Schacht erfassen</bkw-button>
<bkw-button variant="secondary" class="button--danger">Endgültig löschen</bkw-button>
<bkw-button variant="ghost" icon="trash" hide-label>Schacht löschen</bkw-button>
<bkw-tag class="status-tag"><bkw-icon-ui name="alert" size="sm" decorative></bkw-icon-ui>Backup fällig</bkw-tag>
```

Neue UI-Elemente verwenden zuerst eine Fuse-Komponente, sonst die Rollen und Muster oben. Das Aussehen einer Fuse-Komponente lässt sich direkt prüfen: `https://fuse.bkw.com/iframe.html?viewMode=story&id=<story-id>` (Liste in `https://fuse.bkw.com/index.json`). Einzelne Inline-Farben, eigene Button-Höhen und neue Schattenwerte werden nicht eingeführt.

## PDF

Das PDF folgt dem Beispiel `docs/design/Beispiel_Corporate_Design.pdf` (nur lokal, nicht im Repo): Logo BKW Engineering links und INFRAGON rechts auf jeder Seite, Titel in BKW Favorit Extended mit oranger Linie, Felder ohne Rahmen als graues Label in Versalien über dem Wert, Leitungen als Tabelle im Stil von `bkw-table`, Fotos und Skizze zweispaltig in 4:3, Fusszeile mit Firma und Seitenzahl. jsPDF braucht TTF; die Schriften liegen deshalb als `public/assets/fonts/BKWFavorit*.ttf` neben den WOFF2 von Fuse.
