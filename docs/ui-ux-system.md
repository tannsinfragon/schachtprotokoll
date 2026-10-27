# UI/UX-System

## Zweck

Das UI/UX-System hält die Bedienung von Schachtprotokoll Next über alle Ansichten hinweg konsistent. Es gilt für die Projektübersicht, Schachtübersicht, Formulare, Tabellen, Medienansichten und Dialoge.

Die Oberfläche bleibt hell, touch-tauglich, offlinefähig und ohne zusätzliche Laufzeitabhängigkeiten.

## Gestaltungsprinzipien

- Aufgaben und Primäraktionen sind pro Ansicht klar erkennbar.
- Sekundäre Aktionen bleiben verfügbar, konkurrieren aber nicht mit der Hauptaktion.
- Status, Speichervorgang und Fehler werden immer sichtbar und verständlich kommuniziert.
- Destruktive Aktionen verlangen eine explizite Bestätigung.
- Textbeschriftungen bleiben auch ohne Farbe oder Symbol verständlich.
- Bedienung mit Tastatur, Touch und reduzierter Bewegung wird unterstützt.

## Tokens

Die Tokens liegen in `styles.css` unter `:root`.

| Bereich | Tokens |
| --- | --- |
| Farbrollen | `--color-bg`, `--color-surface`, `--color-text`, `--color-text-muted`, `--color-border`, `--color-brand`, `--color-accent`, `--color-success`, `--color-warning`, `--color-danger` |
| Typografie | `--font-body`, `--font-display`, `--text-xs` bis `--text-xl` |
| Abstand | `--space-1` bis `--space-10` |
| Form | `--radius-sm`, `--radius-md`, `--radius-lg`, `--radius-pill`, `--control-height` |
| Tiefe | `--shadow-sm`, `--shadow-md`, `--shadow-overlay` |
| Layout | `--header-height`, `--content-max` |

Bestehende Aliase wie `--brand`, `--surface` und `--danger` bleiben für die vorhandenen Komponenten kompatibel.

## Komponenten

### Buttons

- `.button.button--primary`: wichtigste Aktion der Ansicht
- `.button.button--secondary`: alternative hervorgehobene Aktion
- `.button.button--quiet`: sekundäre Aktion mit ruhiger Fläche
- `.button.button--ghost`: Navigation oder unaufdringliche Aktion
- `.button.button--danger`: Löschen oder endgültige Entfernung
- `.icon-button`: kompakte Aktion mit verpflichtendem `aria-label`
- `.tool-button`: Werkzeug in einer Toolbar; aktive Werkzeuge erhalten `.is-active`

Jeder Button hat mindestens 44 px Höhe. Der sichtbare Text beschreibt die Aktion direkt.

### Formulare

Formularfelder werden als `label` mit sichtbarer Beschriftung aufgebaut. Hinweise stehen in `.field-hint`. Fehlerfelder erhalten `aria-invalid="true"` und eine verständliche Fehlermeldung.

### Flächen und Daten

- `.toolbar`: Suche und Sortierung; weitere Filter in `#filter-panel` hinter dem Button `Filter`, der aktive Filter zählt
- `.selection-bar`: Aktionen für eine aktuelle Auswahl
- `.project-card`: Projekt als Listenzeile
- `.truncate`: einzeilige Kürzung mit Auslassungspunkten
- `.section-settings`: aufklappbare Einstellungen (`details`/`summary`) für selten gebrauchte Optionen
- `.table-card`: Tabellen mit horizontalem Überlauf auf kleinen Bildschirmen
- `.status-badge`: Statusdarstellung mit Text und zusätzlichem Farbindikator
- `.empty-state` und `.inline-empty`: leerer Inhalt mit nächster sinnvoller Aktion

### Dialoge und Rückmeldungen

- `.modal` und `.modal-card`: Formular- und Bestätigungsdialoge
- `#confirm-dialog`: einheitliche Bestätigung für destruktive Aktionen
- `#export-dialog`: alle Exportformate; exportiert die Auswahl, ohne Auswahl das ganze Projekt
- `.system-banner`: globale Offline- oder Fehlermeldung
- `#toast.is-visible`: kurzlebige Erfolgsmeldung ohne Unterbrechung des Arbeitsablaufs

### Formulardurchlauf

`.step-shell` enthält die Schrittübersicht und den aktuellen Formularschritt. Der Fortschritt wird über `#progress-bar`, `#step-counter` und den aktuellen Schritt im `#step-list` sichtbar gemacht. Auf kleinen Bildschirmen wird die Seitenleiste zu einer kompakten Fortschrittsanzeige.

## Zustände

- Hover: leichte Hervorhebung der Fläche oder Linie
- Fokus: sichtbarer Fokusrahmen mit ausreichendem Kontrast
- Aktiv: `.is-active`; aufgeklappte Einstellungen über `aria-expanded="true"` bzw. `details[open]`
- Deaktiviert: native `disabled`-Attribute; reduzierte Opazität und keine Interaktion
- Speichern: `#save-status.save-status--saving`
- Gespeichert: neutraler Status mit Erfolgston
- Fehler: `.system-banner--error`, `.review-hint` oder `.save-status--error`
- Destruktiv: Bestätigungsdialog vor der Ausführung

## Responsive Verhalten

- Desktop: mehrspaltige Toolbars, Projektliste und Stepper-Seitenleiste
- Bis 1100 px: Stepper und Medienraster werden kompakter
- Bis 760 px: einspaltige Formulare, Kartenlisten und mobile Tabellen-Darstellung
- Touch-Flächen bleiben mindestens 44 px hoch
- Die App erzeugt kein horizontales Seiten-Scrolling; Tabellen dürfen innerhalb ihrer Karte horizontal scrollen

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
<button type="button" class="button button--primary">Schacht erfassen</button>
<button type="button" class="button button--danger">Löschen</button>
<span class="status-badge status-badge--in_bearbeitung">In Bearbeitung</span>
```

Neue UI-Elemente verwenden zuerst diese Rollen und Komponenten. Einzelne Inline-Farben, eigene Button-Höhen und neue Schattenwerte werden nicht eingeführt.
