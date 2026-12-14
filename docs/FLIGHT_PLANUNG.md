# Tasting-Flights planen und dokumentieren

- **Dokumentieren:** Bestehende/neue Verkostungen gruppieren.
- **Planen:** Zukünftige Folge aus vorhandenen Flaschen; keine Bestandsänderungen, neuen Verkostungen oder externen Dienste.

## Kandidaten und Vergleich

- Nicht leere eigene Flaschen (optional nur geöffnet, Samples oder aktuell gefilterter Bestand). Standardmäßig nur geöffnete Flaschen. Höchstens eine Flasche pro Abfüllung; die Wahl ist deterministisch. Bei konkreten Fass- oder Alterskriterien nennt die Vorschau die Trefferzahl, die Anzahl vorgeschlagener Treffer sowie passende Abfüllungen außerhalb der gewählten Verfügbarkeit oder Sammlungsfilter.
- Grundlage ist das neueste **vorhandene** Geschmacksprofil der Abfüllung. Ein fehlendes Achsen-/Fass-/Altersmerkmal bleibt unbekannt, nicht Null.
- Die zehn Radarachsen bilden Aromengruppen. `caskType` bleibt unveränderter Freitext. Die mit Sammlung und Analyse gemeinsame Klassifikation `cask-classification.js` erkennt Bourbon, Sherry, Portwein, Madeira, nicht fortifizierten Wein, sonstige fortifizierte Weine, Rum, sonstigen Whisky, Brandy, sonstige Spirituosen, Bier, Virgin Oak und explizit erkannte sonstige Belegungen. Nicht erkennbare Angaben sind unbekannt. Sherry, Port, Madeira und Wein haben Untertypen; Weinfarbe, Stil, Bezeichnung und Rebsorte werden getrennt erfasst. Rum besitzt keine Untertypen. Für den Flight-Vergleich gewichtet `flight-casks.js` explizit benannte Finishes mit 0,5, andere Fassangaben mit 1; ohne explizite Angabe bleibt die Reifungsphase unbekannt. Der Reifungsfilter berücksichtigt auch Fassbelegungen ohne Phasenangabe, jedoch keine expliziten Finishes. Der Finishfilter verlangt eine bekannte Nachreifung. Unbekannte Phasen sind kein Nachweis einer Vollreifung.
- Vergleichsdistanzen werden aus Radarprofil, gewichteten Fassgruppen und Alter gebildet. Bei Ähnlichkeit/Kontrast ist die Regelgewichtung **65 % Radar, 25 % Fass, 10 % Alter**; nur **vorhandene** Merkmale werden normalisiert. Nicht vergleichbare Profile erhalten eine dokumentierte Abwertung statt geschätzter Aromen.
- Alter: `min(|Alter_A − Alter_B| / 15, 1)` bei vorhandenen Altersangaben. Fassgruppen nutzen gewichteten Jaccard-Abstand. Vergleichbare bekannte Merkmalsdimensionen gemeinsamer Gruppen verfeinern den verbleibenden Abstand um maximal 25 %. Überlappende Merkmale (etwa Colheita/Tawny) werden nicht als unabhängige Gruppen gezählt. Automatische Fassabdeckung verteilt höchstens eine Einheit je Abfüllung auf ihre Gruppen und begrenzt jede Gruppe auf eine Einheit. Ausgewogen und Entdecken berücksichtigen zusätzlich einen auf einen Punkt begrenzten Untertypbeitrag aus Paarvergleichen bzw. der Historie.

Bei der Suche wird der Einzel-Score je Kandidat einmal berechnet. Ergänzungen und lokale Austausche bewerten jeden zulässigen Versuch einmal statt wiederholt im Sortiervergleich. Für weitere Vorschläge werden bereits angezeigte Mengen von Abfüllungs-IDs unabhängig von ihrer Reihenfolge ausgeschlossen. Neben der bisherigen Mehrstart-Suche werden alle zulässigen Einzelaustausche des zuletzt angezeigten Sets untersucht, auch außerhalb der Vorauswahl. Falls diese Suche kein neues Set findet, werden Kombinationen in deterministischer Rangfolge bis zum ersten noch nicht angezeigten Set oder bis zur Erschöpfung durchlaufen. Weitere Vorschläge sind daher weder zufällig noch garantiert die global nächstbeste Kombination. Die Zielfunktionen und die Reihenfolgeoptimierung bleiben unverändert.

Die konkrete aktuelle Vorschlags- und Tie-Breaking-Logik ist in `public/js/domain/flight-planner.js` und `flight-casks.js` implementiert; dies sind die maßgeblichen Stellen für neue Strategien.

## Planungsdialog

Planung: Strategie, Flaschenwahl, optionales Thema, **Fassart & Alter**.

- Gruppen und Merkmale derselben Dimension: ODER; verschiedene Dimensionen und Reifungsphase müssen dieselbe Fassbelegung erfüllen (UND). Ohne Untertyp auch unbekannte Untertypen, ohne Auswahl keine Fasseinschränkung. Sauternes = Weiß-/Süßwein, Colheita auch Tawny.
- Harte Filter schließen Nichttreffer aus; weiche Präferenzen bewerten Treffer (Bonus nur bei passender Phase). Mehrere Gruppen garantieren keine vollständige Abdeckung im Flight.
- Auswahl/Detailbereiche zeigen Merkmale und Zusammenfassung. Reset löscht Fassauswahl inkl. Phase, nicht andere Planungswerte. Vorschläge begründet und umsortierbar; verschachtelte Hilfe erhält ungespeicherte Eingaben.
- Während der Vorschlagssuche ist der Erstellen-Button gesperrt und zeigt den Ladezustand; der Planer berechnet in kurzen Abschnitten, damit die Oberfläche bedienbar bleibt. Auch das Speichern ist währenddessen gesperrt. **Neuen Vorschlag erstellen** schließt alle bereits angezeigten Abfüllungskombinationen für dieselben Kriterien aus. Die Strategie bewertet alternative Kandidaten unverändert; harte Filter bleiben verbindlich. Sind alle Kombinationen erschöpft, bleibt der letzte Vorschlag speicherbar. Änderungen an den Planungskriterien beginnen eine neue Suche. Die Historie gehört zum aktuellen Planungsentwurf; beim Schließen des Dialogs oder bei einem geänderten Sammlungsstand wird sie nicht fortgeführt. Die asynchrone Suche gibt zwischen Berechnungsschritten Gelegenheit zur Aktualisierung der Oberfläche; die einzelnen Schritte selbst werden weiterhin im Browser-Hauptthread ausgeführt.
- Geplante Flights ohne `tastingIds`; dokumentierte Flights mit konkreten Verkostungen und Reihenfolge.

## Tasting-Unterlagen drucken

In der Flight-Detailansicht öffnet **Tasting-Unterlage (PDF)** die Exportoptionen für Flights mit einer bis sechs verfügbaren Abfüllungen. Die Glasunterlage bleibt im A4-Querformat; optional folgen leere Verkostungsnotizseiten im A4-Hochformat. Die Belegungsdichte (1, 2, 3, 4 oder 6 Proben pro Blatt) bestimmt das feste Notizlayout aller Seiten; standardmäßig sind zwei ausgewählt. Die Seitenanzahl wird im Dialog direkt angezeigt. Auch bei einer nicht vollständig belegten letzten Seite bleiben Raster, Radargröße und Schreibfläche entsprechend der gewählten Belegungsdichte erhalten. Nicht belegte Felder bleiben frei.

Innerhalb jedes Glasrings steht der Abfüllungsname in größerer Serifenschrift, bei genau einer eindeutig zugeordneten Destillerie zusätzlich deren Name in goldenen Großbuchstaben darüber. Ein vorangestellter identischer Destilleriename wird nur für die Beschriftung im Kreis entfernt. Bei externen Verkostungen ohne strukturierte Zuordnung wird die Destillerie nur bei eindeutiger Übereinstimmung mit einem Katalogeintrag separat dargestellt. Fassangabe, Alter, Alkoholgehalt und vorhandene Jahresangaben folgen darunter. Die Abfüllungsliste unter den Glasringen behält die vollständigen Namen und Untertitel.

Die Notizfelder übernehmen die Reihenfolge und Abfüllungsbezeichnungen der Glasunterlage. Das leere Geschmacksradar entspricht den zehn WCM-Achsen und der Skala von 0 bis 10; Nase, Geschmack, Abgang und Bewertung können handschriftlich ausgefüllt werden. Vorhandene persönliche Notizen und Bewertungen werden nicht übernommen. Beschriftungen, Formatierungen und PDF-Dateiname folgen der aktiven Anwendungssprache; Abfüllungsnamen und originale Angaben bleiben unverändert. Der Export verändert keine Sammlungsdaten.

## Daten und API

Die Collection speichert `tastingFlights[]`; dokumentierte Flights verweisen auf IDs einzelner Verkostungen. Ein gelöschter Flight entfernt nicht die Verkostungen, eine gelöschte Verkostung wird aus ihrer Flight-Liste entfernt. Relevante Routen und Nutzlasten: [API](API.md#tasting-flights). Fachtests: `tests/unit/flight-planner-strategies.test.js` und `tests/browser/tastings.test.js` (soweit vorhanden); bei Modals zusätzlich die Browser-Regressionstests.

Ausführliche Herleitung der Zielfunktionen, Suchstrategie und Reihenfolgeoptimierung: [Technical Paper TP-002 – Tasting-Flight-Planung (PDF)](papers/WCM-TP-002-Tasting-Flight-Planung.pdf).
