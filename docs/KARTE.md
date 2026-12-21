# Destilleriekarte

OpenStreetMap mit Destilleriestandorten, Bestandsfiltern und Navigation aus Abfüllungsdetails. Katalogstandorte und vorhandene Flaschen bleiben unterscheidbar; fehlende Koordinaten werden nicht ersetzt.

- Kartenmarker können abhängig von Zoom und Anzahl zu Clustern zusammengefasst werden. Die Legende und Seitenleiste erläutern die angezeigten Filter und Bestandsinformationen.
- Änderungen an Destilleriekoordinaten wirken auf Marker und Kartenposition. Beim Öffnen aus den Abfüllungsdetails wird der Zielstandort fokussiert, sofern Koordinaten vorhanden sind.
- Die Karte besitzt denselben Vollbildmodus wie die 3D-Regalansicht: ein Button öffnet die Kartenfläche bildschirmfüllend (native Fullscreen API mit CSS-Fallback); Escape oder erneuter Klick schließen sie. Zoom, Verschieben und die aktuelle Kartenposition bleiben beim Umschalten erhalten. Die Bedienfelder bleiben sichtbar, die Anwendung dahinter ist währenddessen nicht bedienbar.
- Die interaktive Karte lädt Kacheln externer OpenStreetMap-Dienste; diese erhalten technisch notwendige Anfragen des Browsers. Der übrige Sammlungsdatenbestand wird dadurch nicht übertragen.
- Der lokale Server liefert die eigenen Kartenmodule mit seinen Sicherheits-/CSP-Headern aus. Für Offline-Nutzung sind öffentliche OSM-Kacheln nicht automatisch lokal vorhanden.

**Vollbildansicht (Testaufnahme):** Die neutralen Kacheln in der Aufnahme sind die reproduzierbaren Karten-Testdaten, nicht der reguläre OpenStreetMap-Stil.

![Interaktive Destilleriekarte im Vollbild mit Zoom und Schließen-Schaltfläche](images/map-fullscreen.png)

Code: `public/js/views/map.js`, `public/styles/map.css` und die zugehörigen Kartenmodule. Tests in `tests/browser/map-analytics.test.js` und fachlichen Unit-Tests. Die Sondergeometrie der Karte gehört **nicht** zu den allgemeinen Designsystem-Panels.
