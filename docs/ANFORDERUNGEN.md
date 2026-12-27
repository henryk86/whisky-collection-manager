# Funktionsumfang und Anforderungen

Implementierter Funktionsumfang; technische Verträge: [Architektur](ARCHITEKTUR.md) und [API](API.md).

| Bereich | Aktuelles Verhalten |
|---|---|
| Sammlung | Abfüllungen mit Destillerien, einzelne Standard-/Sample-Flaschen, Inventarnummer, Filter, Foto, Kauf-/Lagerdaten, Nachweise, Scanner |
| Schnellerfassung | Gekoppelte Laptop-/Smartphone-Sitzung, automatische Übergabe neuer physischer Flaschen, Inventarnummern- und Lagerfachvorschlag, Fotoerfassung ohne Etikettenscan, Bearbeiten und Löschen gespeicherter Fotos, fortsetzbare Warteschlange und globaler Gerätestatus; [Bedienung](SCHNELLERFASSUNG.md) |
| Verkostung | 0–n Verkostungen je Abfüllung; zusätzlich einzelne Verkostungen externer Whiskys; Datum, 10 Profilachsen, Farbe, Notizen, Bewertung 0–100 |
| Tasting-Flights | Dokumentation einer geordneten Verkostungsgruppe und deterministische Planung auf Basis vorhandener Flaschen; keine externe KI |
| Lager | Räume, Möbel, Fächer, Kapazitäten, Zuweisungen/Umlagerung, 2D-/3D-Raumplan, Möbelfotos, Suche |
| Fassanteile | Beteiligungen, einzelne Fasspositionen und Flaschenansprüche oder ganze Fässer; Dokumente, Liefertermine und Übernahme von Teillieferungen als physische Flaschen |
| Analysen | Sieben Themenbereiche mit Kennzahlen und Diagrammen; gemeinsame Fassklassifikation mit Sammlungsfiltern und Flights, Reifung/Finish und Untertypen; Versicherungsdokumentation mit Nachweisprüfung, Kaufnachweis-Kennzeichnung und PDF-/ZIP-Export; unbekannte Werte und Währungen bleiben getrennt |
| [Datenqualität](ANALYSE.md#arbeitslisten-für-datenqualität) | Fehlende Angaben je Feld auflisten und direkt bearbeiten. Ausnahmen gelten je Konto und Browser. Die Statistik zählt weiterhin alle fehlenden Angaben. |
| [Wartung](DOCKER_BACKUP.md#laufenden-bestand-prüfen) | Medienverweise, Dateiintegrität und Speicherbelegung prüfen, Prüfbericht speichern, unzugeordnete Bilder sichten und nach Bestätigung löschen, [eigene Fotos nachbearbeiten](PHOTO_FREISTELLUNG.md) |
| Karte | OpenStreetMap mit Destilleriestandorten, Bestandsbezug, Detailnavigation und Vollbildmodus analog zur 3D-Raumansicht |
| Fotos | Reihenfolge, Original und optionale Freistellung, nicht-destruktiver Bildeditor; Dokumente pro physischer Flasche |
| Daten | Lokalisierte Sammlungslisten als CSV und XLSX, Versicherungsreport (PDF/ZIP), Tasting-Unterlagen (PDF), vollständiges verschlüsseltes ZIP, Backup-Zeitpläne, vor dem Commit abbrechbarer Restore mit Abschlussbestätigung sowie gezielte Verwaltung automatischer Sicherheitskopien; kein allgemeiner JSON-Sammlungstransfer |
| Kategorien und Destillerien | Eigene Kategorien verwalten, Standardkategorien lesen; Destillerien suchen und bearbeiten, Whiskyregion frei eingeben oder aus vorhandenen Regionen wählen; Listen mit gemeinsamer Paginierung (24 Einträge je Seite) |
| Hilfe | Themenauswahl für Desktop und Smartphone mit Anleitungen zu Sammlung und Filtern, Schnellerfassung, Fassanteilen, Datenqualität, Wartung und Sicherung. Die Texte werden erst beim Öffnen in der gewählten Sprache geladen. |
| Anmeldung | Optionales Login; Administrator verwaltet Nutzer, normale Nutzer bearbeiten die gemeinsame Sammlung (keine getrennten Mandanten) |

## Grundregeln

- Eine **Abfüllung** ist kein physischer Lagergegenstand; ein Lagerplatz referenziert eine konkrete Flasche.
- Datenformate und Schemaversionen: [Persistenz](ARCHITEKTUR.md#persistenz). `subtitle` (optional, max. 180 Zeichen) gehört zur Abfüllung oder zum eingebetteten Whisky einer externen Verkostung, nicht zur physischen Flasche.
- Bei Single Malt und Single Grain mit genau einer ausgewählten Destillerie schlägt das Abfüllungsformular eine vollständig bekannte Zusammensetzung vor. Entfallen die Voraussetzungen, wird nur ein zuvor automatisch gesetzter Wert zurückgenommen. Eine ausdrückliche manuelle Auswahl bleibt bis zum Schließen des Formulars erhalten; der gespeicherte Status wird beim Öffnen nicht automatisch verändert. Beim Import ist eine eindeutige Zuordnung der Quelldestillerie Voraussetzung für eine neue automatische Einstellung.
- Die Suche in der Sammlungsübersicht und bei der Auswahl einer vorhandenen Abfüllung berücksichtigt Name, Zusatzbezeichnung und den vollständigen angezeigten Namen (`fullName`).
- Die Abfüllungsbewertung stammt ausschließlich aus der Verkostung mit dem neuesten Datum. Fehlt deren Bewertung, wird keine ältere als Ersatz verwendet.
- Fehlende Profilachsen und unbekannte Analyse-/Preiswerte werden nicht stillschweigend als 0 interpretiert.
- Formulare validieren Eingaben; schreibende Operationen validieren zusätzlich serverseitig. Bestätigungen erfolgen als Anwendungsmodals, nicht in nativen Browserdialogen.
- UI und benutzerlesbare Exporte folgen der gewählten Sprache; fachliche IDs, gespeicherte Werte, Benutzerinhalte und Backup-/Importverträge bleiben sprachunabhängig bzw. unverändert. Abfüllungsnamen bekommen **keine automatisch angehängte Interpunktion**.
- Die Anwendung wird produktiv eingesetzt. Betroffene Migrationen, Restore-Grenzfälle und Hardware-/Langzeitprüfungen bleiben eigenständige Abnahmen mit gesicherten Kopien und isolierten Testdaten; siehe [Technische Prüfungen](TECHNISCHE_SCHULDEN.md).

Details: [Lager](LAGER.md), [Geschmacksprofil](GESCHMACKSPROFIL.md), [Flight-Planung](FLIGHT_PLANUNG.md), [Analysen](ANALYSE.md), [Karte](KARTE.md), [API](API.md).

**Kategorienverwaltung:** Die fest im Quellcode definierten Whisky-Kategorien sind nicht bearbeitbar. Eigene Kategorien werden in den Sammlungseinstellungen gespeichert (`settings.customCategories`, Collection-Schema 14), mit stabilen IDs an Abfüllungen referenziert und über vorhandene WCM-Dialoge angelegt, umbenannt oder gelöscht. Die Einstellungen bieten Suche sowie getrennte Listen und Paginierung für Standard- und eigene Kategorien (standardmäßig 24 Einträge je Seite). Destillerien werden ebenfalls mit 24 Einträgen je Seite angezeigt.

**Abfüllungsmerkmale:** `coloured`, `chillFiltered`, `caskStrength`, `singleCask`, `coreRange` (Farbstoff, Kühlfiltrierung, Fassstärke, Einzelfass, Standardsortiment). Unabhängige optionale Werte: `true`, `false`, `null`/fehlend (unbekannt). Import und Filter unterstützen alle fünf; fehlende Importwerte überschreiben keine bekannten. CSV: lokalisierte Ja-/Nein-Werte oder leer; XLSX: Boolean oder leer. JSON/ZIP erhalten die Werte im aktuellen Collection-Schema 14.

**Ergänzende Stammdaten:** Label, Abgefüllt für und Zielmarkt sind optionale Freitexte an der Abfüllung. Die Abfüllungsserie bleibt die Zusatzbezeichnung. Die individuelle Flaschennummer ist ein optionaler Text an der physischen Flasche, kein Ersatz für die Inventarnummer und nicht Teil des externen Imports.

**Destillationsangaben:** Abfüllungen unterstützen mehrere bekannte Destillationsjahre und exakte ISO-Kalenderdaten; ein unbekannter Tag wird niemals ergänzt. Der Editor bietet wiederholbare native Datums- und Jahreseingaben mit Hinzufügen- und Entfernen-Aktionen; zusätzliche Daten werden im gleichen lokalisierten Kalenderfeld erfasst. Jahresfilter treffen auf mindestens ein bekanntes Jahr zu; die Statistik zählt Jahrgangskombinationen einmal. Aktuell Collection-Schema 14.
