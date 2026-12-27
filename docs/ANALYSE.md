# Analysen und Statistiken

Route: `/?view=analysis`; Überblick und sieben Themenbereiche. Mobil: Abschnittsauswahl statt Seitennavigation. Datenbasis: Collection (Schema 14), für Datenqualität und Versicherungsdokumentation zusätzlich die Lagerdaten zur Prüfung der Flaschenzuordnung.

| Abschnitt (`section`) | Inhalt |
|---|---|
| `overview` | Kennzahlen, Status, Ranglisten und Themenkarten |
| `inventory` | Bestand, Flaschenstatus, Samples, Destillerien, Nennfüllmengen (1–6) |
| `origins` | Destillerien, Länder, Regionen, Whiskytypen, Abfüllertypen (7–12) |
| `profile` | Alter/NAS, Alkoholgehalt, Jahrgänge, Fassart, Auflage (13–20) |
| `finance` | Kaufpreise, Händler, Literpreis, monatliche/jährliche Ausgaben (21–27) |
| `timeline` | Erwerb, Erfassung, Öffnen, Leeren, Verbrauchsdauer, Verkostungsbewertung (28–34) |
| `quality` | Vollständigkeit, fehlende Angaben, WB-Verknüpfungen (35–38) |
| `insurance` | Bestand, Nachweisvollständigkeit, Kaufpreise und PDF-/ZIP-Export |

## Filter und Berechnung

Filter: Destillerie, Land, Flaschentyp und Status müssen auf dieselbe physische Flasche zutreffen; URL-Parameter erhalten die Auswahl. `Von`/`Bis` wirken vor Monats-/Jahresaggregation, nicht auf Gesamtsummen. Diagramme und Ranglisten verlinken auf die passenden Ansichten.

- Feste Auswertungskategorien verwenden sprachunabhängige englische IDs (`unknown`, `standard`, `sample`, `closed` usw.). Die Darstellung löst zugehörige Übersetzungsschlüssel auf; Freitexte und Eigennamen werden nicht übersetzt. Länderfilter akzeptieren weiterhin ältere deutsche Werte in URLs und gespeicherten Ansichten. Die gespeicherten Sammlungsdaten bleiben unverändert.
- Bestand unterscheidet physische Flaschen und eindeutige Abfüllungen; eine leere Flasche zählt weiter zur inventarisierten **Nennmenge**. Fehlende ml-Angaben werden nicht addiert.
- Länder und Regionen stammen aus den beteiligten Destillerien. Bei Blends kann eine Abfüllung in mehreren Herkunftsgruppen erscheinen; Summen müssen deshalb nicht der Zahl unterschiedlicher Flaschen entsprechen.
- Originalabfüllungen werden anhand der Abfüllerbezeichnung bzw. der zugeordneten Destillerie bestimmt; uneindeutige Angaben werden nicht als unabhängige Abfüllung geraten.
- Finanzen zeigen dokumentierte **Anschaffungspreise**, keine Marktwerte. Unbekannte Beträge sind nicht null; unterschiedliche Währungen werden nie ohne Kurs konvertiert oder summiert. Literpreis nur bei bekanntem Preis **und** Volumen.
- Fassarten werden wie die Tasting Flights und Sammlungsfilter aus dem unveränderten Freitext über `domain/cask-classification.js` klassifiziert. Je gefilterter Abfüllung zählt jede erkannte Fassgruppe und jeder Untertyp einmal, unabhängig von der Anzahl physischer Flaschen und ohne Flight-Gewichtung. Mehrfachzuordnungen sind möglich; Weinfarbe, Stil, Bezeichnung und Rebsorte sind getrennte Dimensionen. Ohne erkanntes Merkmal einer Dimension wird die Abfüllung dort als „Nicht näher bestimmt“ gezählt. „Alle“ enthält auch nicht klassifizierbare Angaben (Unbekannt); „Reifung“ umfasst die unbestimmte Phase wie bei Flights; „Finish“ nur ausdrücklich erkannte Nachreifungen. Unbekannte Gruppen sind nur unter „Alle“ enthalten. Untertypen lassen sich pro Gruppe aufklappen. Die Phasenauswahl gilt nur für die Fassauswertung.
- Mehrere Destillationsjahre werden als eine gemeinsame Jahrgangskombination ausgewertet, damit jede Abfüllung in diesem Diagramm nur einmal zählt.
- Zeitreihen verwenden gültige Datumsfelder. Bewertungsstatistiken nutzen die **letzte datierte Verkostung je Abfüllung**; ist diese unbewertet, wird keine ältere Bewertung übernommen.
- Leere/fehlende Angaben erscheinen als Unbekannt/Empty State, nicht als `NaN` oder erfundener Durchschnitt. Qualitätskategorien können sich überlappen.

## Versicherungsdokumentation

Bestand: unabhängig von Analysefiltern, ohne leere Flaschen, Samples optional; geöffnet/geschlossen getrennt. Anschaffungskosten nur bei bekanntem Preis und Währung, je Währung summiert (keine Markt-/Wiederbeschaffungswerte).

**Pflichtnachweise pro physischer Flasche:** Inventarnummer, Kaufpreis mit Währung, Kaufdatum, eigenes Originalfoto, ausdrücklich markierter Kaufnachweis, Lagerzuordnung. Kennzahlen filtern die Fehlstellenliste; die Liste zeigt standardmäßig 24 Flaschen pro Seite mit der gemeinsamen Sammlungs-Paginierung (Gesamtzahlen bleiben davon unabhängig). Flaschenlinks öffnen die Details. Kaufnachweise dort markieren/entmarkieren (bestehende Anhänge zunächst unklassifiziert). Keine Prüfung auf Echtheit oder rechtliche Anerkennung.

| Export | Inhalt und Technik |
|---|---|
| PDF-Kurzübersicht | Stichtag, Bestand, Anschaffungskosten, Nachweisquoten, Lagerräume |
| PDF-Detailreport | Zusätzlich einzelne Flaschen, Kaufdaten, Lagerort, ein eigenes Originalfoto und Anhängenamen |
| ZIP64 | PDF, alle eigenen Originalfotos/Anhänge, `manifest.json` mit Zuordnung, Originaldateinamen und Prüfsummen; keine Benutzerkonfiguration, Verkostungen oder Referenzbilder |

- PDF: lokal im Browser, Text auswählbar/durchsuchbar, Fotos als Bildobjekte, Unicode-Glyphen außerhalb der Standard-PDF-Schriften eingebettet. Berichtsinhalte, Zahlen-/Datumsdarstellungen und Exportdateinamen folgen der aktiven Anwendungssprache; ZIP-Verzeichnisbezeichnungen sind ebenfalls lokalisiert. Manifeststruktur, Originaldateien und Benutzereingaben bleiben unverändert.
- ZIP: unverschlüsselt, direkt gestreamt; nur PDF (max. 128 MiB) temporär serverseitig gespeichert. Originale unverändert.
- Revisionsprüfung für Sammlung/Lager bei Vorbereitung und Übertragung; fehlende oder nicht abrufbare Dateien brechen den Export ab. Kein Ersatz für ein verschlüsseltes Backup.

## Umsetzung und Abnahme

`public/js/domain/analytics.js` berechnet, `public/js/views/analytics.js` rendert, `public/styles/analytics.css` gestaltet. Gemeinsame Panels und der Seitenrahmen kommen aus dem Designsystem. Tests: `tests/unit/analytics.test.js`, `tests/unit/analytics-origin.test.js`, `tests/unit/analytics-period.test.js` und `tests/browser/map-analytics.test.js`. Versicherungslogik: `public/js/domain/insurance.js`, Ansicht: `public/js/views/insurance.js`, Export: `public/js/features/insurance/`, ZIP-Streaming: `server/services/insurance-export.js` und `server/exports/insurance-zip.js`. iOS-spezifische native Datumsfelder brauchen reale Geräteprüfung.

## Arbeitslisten für Datenqualität

„Alle anzeigen“ öffnet die Treffer zum jeweiligen Feld im aktuellen Analysefilter. Die Liste zeigt wie die Destillerienverwaltung 24 Einträge pro Seite. Der Name steht links und die Aktionen stehen rechts. Auf kleinen Bildschirmen erscheinen die Zeilenaktionen als Symbole. Abfüllungs- und Kaufdaten lassen sich direkt bearbeiten. Nach dem Speichern rücken offene Treffer nach. Der Name führt zur Detailansicht, bei physischen Flaschen mit der zugehörigen Inventarnummer. „Bearbeiten“ öffnet für Bewertungen die jüngste Verkostung oder die Erfassung der ersten Verkostung. Bei einem fehlenden Foto springt der Flascheneditor zur Fotoauswahl. Ein fehlender Lagerplatz öffnet die Umlagerung. Leere Flaschen benötigen keinen Lagerplatz. Ein Whiskybase-Referenzbild zählt nicht als eigenes Foto.

Bei fehlender Herkunft oder Whiskyregion öffnet „Bearbeiten“ die Stammdaten der betroffenen Destillerie. Sind mehrere betroffen, erscheint eine Auswahlliste. Die Prüfung kontrolliert das Land je beteiligter Destillerie und die Whiskyregion je schottischer Destillerie. Eine Abfüllung zählt pro Feld einmal. Das Feld „Whiskyregion“ bietet bereits verwendete Regionen an und erlaubt freie Eingaben. Die Änderung gilt für alle verknüpften Abfüllungen. Dieselbe Eingabe steht beim Anlegen und Bearbeiten von Destillerien zur Verfügung. Fehlt die Zuordnung zur Destillerie, bearbeite zuerst die Abfüllung.

Die Vollständigkeitsprüfung akzeptiert die im Editor zulässigen Kalenderjahre von 1 bis 9999 und vollständige Datumsangaben. Die Zeitdiagramme verwenden weiterhin den Auswertungsbereich 1600 bis 2300.

„Bewusst unbekannt“ nimmt einen Treffer für dieses Feld aus der Arbeitsliste, etwa das Alter einer NAS-Abfüllung. Unter „Ausnahmen“ lässt sich das rückgängig machen. Die Zuordnung gilt je Konto im lokalen Browserspeicher. Beim Löschen der Websitedaten geht sie verloren. Sammlungsdaten und statistische Fehlmengen bleiben unverändert.
