# Weiterarbeiten an der Felderfassung

Stand 18. Dezember 2026, Arbeitsblock 4. Die [Übersicht](review-felderfassung.md#4-leistung-auf-dem-feldtablet) enthält Entscheidungen, Aufgaben und Messwerte.

## Gesichert

- Die ersten drei Arbeitsblöcke sind in `98a1bfa` enthalten.
- Der [Tablet-Ablauf](../tests/tablet-flow.mjs) prüft den ersten Tipp nach einer Eingabe, den Stift bei einer zweiten Berührung, den Kameraeingang, den App-Wechsel mit 40 Fotos sowie Offline-Neustart und Wiederherstellung. Die Eingabeverarbeitung und die Skizze wurden korrigiert.
- [45 Einzelmessungen](../tests/results/record-input.json) dokumentieren Desktop und Tablet-Simulation. Die letzte Prüfung vor der WLAN-Erweiterung umfasste 114 Browserprüfungen, 10 Node-Tests, den Tablet-Ablauf und drei Update-Szenarien.
- Die bereits fehlende Datei `public/assets/logo/BEN_Infragon_hrz.png` gehört nicht zu diesen Änderungen. Die Löschung beim Fortsetzen aus den Commits heraushalten.

## Wiedereinstieg ohne Chatverlauf

**Nächster Schritt** ist der Test auf echten Geräten. Beim ersten iPad-Versuch kam keine Anfrage am PC an. Ob die Windows-Firewall, Zscaler oder die Netztrennung dafür verantwortlich war, ist offen. Die Einstellungen blieben unverändert.

Für einen späteren Test auf privaten Geräten nur eine dafür freigegebene Projektkopie und synthetische Daten verwenden. Rechner und Tablet müssen sich gegenseitig im WLAN erreichen. Den Server auf dem teilnehmenden Rechner neu starten. Alternativ kann die IT das [statische Testpaket](../README.md#test-ohne-direkte-verbindung-zum-pc) intern bereitstellen. Eine Veröffentlichung ist nicht erfolgt.

1. Diese Datei und [Arbeitsblock 4](review-felderfassung.md#4-leistung-auf-dem-feldtablet) lesen. Im Projektordner `git status --short --branch` und `git log -4 --oneline` prüfen. In einer frischen Arbeitskopie mit Node.js 24 zuerst `npm ci` ausführen.
2. Auf dem PC `npm run test:wifi -- --port=8787 --minutes=120` starten. Die im Terminal angezeigte PC-Adresse öffnen. Jede Sitzung hat einen eigenen QR-Code. Bei Verbindungsproblemen zuerst die angezeigte Adresse mit `/ping` auf dem iPad öffnen und am PC die Eingangszeit prüfen. Die bestätigten JSON-Berichte bleiben im lokalen, von Git ausgeschlossenen Ordner `tests/results/devices/` erhalten.
3. Auf dem iPad den QR-Code in Safari öffnen. Modell und Browser eintragen und die Messung im Vordergrund durchführen. Bei verlorener Bestätigung die Seite offen lassen und den Versand wiederholen. Mit dem Android-Feldtablet wiederholen. [Schrittfolge](../README.md#ipad-und-android-über-wlan)
4. Die drei Mediane pro Gerät für die Schreibzeit und die gesamte Zeit bis zur Bestätigung mit 0, 5 und 40 Fotos vergleichen. Den Befund in [Arbeitsblock 4](review-felderfassung.md#4-leistung-auf-dem-feldtablet) festhalten. Erst anhand der realen Schreibzeiten über eine Auslagerung der Fotos entscheiden.
5. [Kamera, Stift, App-Wechsel, Offline-Neustart und Wiederherstellung](../tests/ABNAHME.md) separat mit der regulären App über HTTPS und getrennten Testdaten prüfen. Vor dem Einsatz mit echten Projekten ein vollständiges Backup ausserhalb des Browserprofils sichern und in einem zweiten Profil wiederherstellen.

## Stand der automatisierten Prüfungen

- `93f80f4` enthält die Tablet-Korrekturen. `dfcd2da` enthält den [WLAN-Start](../tests/wifi/start.mjs), [Messablauf](../tests/record-measure.js) und [PC-Vergleich](../tests/wifi/server.mjs).
- `npm test` mit Build, Typprüfung, Modell, Struktur, 14 Node-Tests und 114 Browserprüfungen bestanden. `npm run test:tablet` prüfte unter anderem den Offline-Neustart mit 40 Fotos und die Wiederherstellung im zweiten Profil.
- [Gerätetest](../tests/wifi/check.mjs) in Chrome und WebKit unter Windows mit je 15 Messungen bestanden. Der Test prüft die getrennte Datenbank, die Lesbarkeit der Fotomarkierungen, erneuten Versand nach verlorener Bestätigung und die Vergleichsseite. Die Messwerte sind synthetisch. Die Geräteabnahme auf einem echten iPad und Android-Tablet steht aus.
- Beim erneuten Speichern waren in WebKit unter Windows einzelne Bilder trotz gemeldeter Dateigrösse unlesbar. [recordGet](../src/lib/db/records.js) kopiert die Bilddaten auf dieser Plattform vor der Bearbeitung. Das erhöht dort beim Öffnen den Speicherbedarf. Der Speicherweg für iPad und Android bleibt unverändert. [Regressionstest](../tests/storage-tests.mjs)

### Testablauf lokal wiederholen

```powershell
npm test
npm run test:tablet
npm run test:wifi:check
node tests/run-browser-tests.mjs --record-benchmark=desktop --no-save
```

Für die zusätzliche WebKit-Prüfung in PowerShell den lokalen Browsercache setzen. Die Installation ist nur erforderlich, wenn der Testbrowser nach einer Neuinstallation fehlt.

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH = "$PWD\node_modules\.cache\wlan-browser"
node node_modules/playwright-core/cli.js install webkit
npm run test:wifi:check -- --webkit
```
