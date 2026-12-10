# WCM Technical Papers

Diese Reihe dokumentiert die mathematischen und algorithmischen Grundlagen ausgewählter Funktionen des Whisky Collection Managers. Die technischen Forschungsberichte ergänzen die aktuelle Fach- und Entwicklungsdokumentation; sie sind keine extern begutachteten wissenschaftlichen Veröffentlichungen. Modellannahmen, Grenzen und Quellcodebezug werden ausdrücklich ausgewiesen.

## Inhaltsverzeichnis

| ID | Thema | PDF | Bearbeitbare Quelle |
| --- | --- | --- | --- |
| TP-001 | Schätzung von Flaschenmaßen aus Bildsilhouetten | [PDF](WCM-TP-001-Flaschenmasse.pdf) | [HTML](source/WCM-TP-001-Flaschenmasse.html) |
| TP-002 | Algorithmische Tasting-Flight-Planung | [PDF](WCM-TP-002-Tasting-Flight-Planung.pdf) | [HTML](source/WCM-TP-002-Tasting-Flight-Planung.html) |

## Pflege und Reproduktion

- Neue Papers erhalten eine fortlaufende ID `TP-NNN`. PDF und bearbeitbare HTML-Quelle tragen dieselbe ID und denselben Dateinamensstamm.
- Jedes Paper nennt den geprüften Quellstand und folgt einer wissenschaftlichen Gliederung: Zusammenfassung und Schlüsselwörter, Einleitung, Material und Methoden, Ergebnisse, Diskussion, Schlussfolgerung, Daten- und Codeverfügbarkeit sowie ein abschließendes Quellen- und Literaturverzeichnis. Formeln, Tabellen und Abbildungen werden fortlaufend nummeriert; Quellenbelege stehen an den betreffenden Aussagen im Text. Projektinterne Softwarequellen, reproduzierbare Rechenbeispiele, empirische Messungen und externe Fachliteratur sind klar voneinander abzugrenzen. Nicht validierte Modellparameter werden ausdrücklich als solche gekennzeichnet.
- Das gemeinsame [Druckstylesheet](source/paper.css) orientiert sich an der hellen Druckgestaltung des [Versicherungs-PDF-Exports](../../public/js/features/insurance/export.js) sowie den [WCM-Design-Tokens](../../public/styles/tokens.css). PDFs haben weiße Seiten, das vorhandene [Logo](../../public/assets/logo.svg), feine Goldlinien, helle Tabellenköpfe und durchsuchbaren Text im A4-Format.
- Bei einer fachlichen Algorithmusänderung prüfen, ob das betroffene Paper angepasst und neu gerendert werden muss. Die verbindliche aktuelle Funktionsbeschreibung bleibt in den Fachdokumenten; eine Release-Historie wird hier nicht geführt.

Die PDFs werden mit [WeasyPrint](https://weasyprint.org/) außerhalb des Anwendungsbuilds erzeugt. Die vorliegenden Dokumente wurden mit WeasyPrint 68.0 erstellt. Installierte Systemschriften können das Layout beeinflussen; die Quellen verwenden die Schriftrollen des WCM mit Serif-/Sans-Fallbacks. Das Logo wird direkt aus dem Repository eingebunden. Für TP-001 enthält [source/images/](source/images/) die drei unveränderten Original-Freisteller und die [Kontur- und Maßdaten](source/images/tp001-measurements.json), aus denen die Beispielwerte abgeleitet werden. Die Konturdaten wurden mit Sharp 0.34.1 / libvips 8.16.1 erzeugt; andere Decoder-Versionen können geringfügig abweichen. Die Bilder illustrieren die berechneten Maße. Die nachträglich mitgeteilten physischen Referenzmaße einschließlich Verschluss sind separat in [tp001-reference-dimensions.json](source/images/tp001-reference-dimensions.json) dokumentiert und werden in Abschnitt 3.3 mit den unveränderten Schätzwerten verglichen. Abschnitt 4.2 erläutert den Einfluss von Kamerawinkel, Aufnahmedistanz und optischer Verzerrung auf den Vergleich; Abschnitt 4.3 betrachtet den massiven, verbreiterten Glasboden des Kilchoman anhand des tatsächlichen Zeilenprofils. Für die Anwendung entstehen keine zusätzlichen Laufzeitabhängigkeiten.

Aus dem Repository-Stammverzeichnis:

```sh
weasyprint docs/papers/source/WCM-TP-001-Flaschenmasse.html docs/papers/WCM-TP-001-Flaschenmasse.pdf
weasyprint docs/papers/source/WCM-TP-002-Tasting-Flight-Planung.html docs/papers/WCM-TP-002-Tasting-Flight-Planung.pdf
```

Die Konturdaten eines Beispielfotos lassen sich mit der vorhandenen WCM-Bildpipeline reproduzieren (installiertes Sharp vorausgesetzt):

```sh
node server/http/photo-converter.js png 256 --contour < docs/papers/source/images/tp001-kilchoman.png
```

Die Längen in `tp001-measurements.json` sind in Metern, `scale` in Metern pro Pixel und `volume` der Kontur in Kubikpixeln angegeben. `analysis` enthält zusätzlich die Rastermaße, beide Alpha-Zähler (einschließlich ihrer Schnittmenge), die Quadratsumme und die vollständigen 256 Zeilen je Foto mit den äußersten sichtbaren x-Indizes und der inklusiven Hüllbreite. Diese 768 Zeilen erlauben die unabhängige Nachrechnung des Volumenintegrals.

Für TP-002 enthält [tp002-flight-example.json](source/data/tp002-flight-example.json) die neun synthetischen Kandidaten einschließlich ihrer vollständigen Profile, aller verwendeten Optionen (mit fester Referenzzeit) und erwarteter Ausgaben für alle vier Strategien. Die dokumentierten ersten Flight-Reihenfolgen und jeweils zwei Alternativen pro Strategie lassen sich aus dem Repository-Stammverzeichnis direkt reproduzieren:

```sh
node --input-type=module -e 'import {readFileSync} from "node:fs"; import {deepStrictEqual} from "node:assert/strict"; import {suggestFlight, suggestFlightAsync} from "./public/js/domain/flight-planner.js"; const {collection, options, expected, expectedAlternatives} = JSON.parse(readFileSync("docs/papers/source/data/tp002-flight-example.json", "utf8")); for (const [style, result] of Object.entries(expected)) { const previousProposals = []; for (const ids of [result.map(x => x.bottlingId), ...expectedAlternatives[style]]) { const request = {...options, style, previousProposals}; const actual = suggestFlight(collection, request); if (!previousProposals.length) deepStrictEqual(actual, result); deepStrictEqual(await suggestFlightAsync(collection, request, () => false), actual); deepStrictEqual(actual.map(x => x.bottlingId), ids); previousProposals.push(ids); console.log(style, ids.join(" -> ")); } }'
```

Nach Änderungen alle betroffenen PDF-Seiten rendern und auf Layout, Formeln, vollständige Texte, Abbildungslegenden und aufgelöste Quellenverweise prüfen. Das Quellenverzeichnis gehört hinter sämtliche fachlichen Abschnitte und die Schlussfolgerung. HTML-Quelle und PDF gemeinsam versionieren.

Weitere fachliche Dokumentation: [Lagerverwaltung](../LAGER.md), [Tasting-Flights](../FLIGHT_PLANUNG.md), [Geschmacksprofil](../GESCHMACKSPROFIL.md), [Entwicklung](../ENTWICKLUNG.md).
