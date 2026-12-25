# PDF annotieren

Web-App, um PDFs auf dem Tablet zu annotieren: mit dem Stift schreiben und markieren, Textfelder und Notizen tippen, alles als PDF exportieren. Im Export ist alles fest eingezeichnet, der Text der Notizen steht nummeriert am Ende. Sie lässt sich installieren und läuft danach offline.

PDFs und Anmerkungen bleiben im Browser des Geräts (IndexedDB). Es wird nichts hochgeladen.

## Installieren

- **iPad:** Seite in Safari öffnen, „Teilen“, „Zum Home-Bildschirm“.
- **Android:** Seite in Chrome öffnen, Menü, „App installieren“.

## Entwickeln

Es gibt keinen Build-Schritt. `python3 -m http.server` im Ordner starten und `http://localhost:8000` öffnen.

Nach jeder Änderung `VERSION` in `sw.js` erhöhen. Erst dann bietet die installierte App das Update an.

`lib/` enthält [pdf.js](https://github.com/mozilla/pdf.js) 3.11 (Apache 2.0) und [pdf-lib](https://github.com/Hopding/pdf-lib) (MIT).
