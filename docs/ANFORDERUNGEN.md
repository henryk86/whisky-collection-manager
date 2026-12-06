# Funktionsumfang und Anforderungen

WhiskyCollectionManager ist eine lokale, responsive Whisky-Sammlungsverwaltung mit Deutsch/Englisch, Hell-/Dunkelmodus und optionaler Anmeldung. Der aktuelle technische Vertrag steht in [Architektur](ARCHITEKTUR.md); die folgenden Punkte beschreiben **implementierte** Funktionen, keine Planung.

| Bereich | Aktuelles Verhalten |
|---|---|
| Sammlung | Abfüllungen mit Destillerien, einzelne Standard-/Sample-Flaschen, Inventarnummer, Filter, Foto, Kauf-/Lagerdaten, Nachweise, Scanner |
| Schnellerfassung | Gekoppelte Laptop-/Smartphone-Sitzung, automatische Übergabe neuer physischer Flaschen, Inventarnummern- und Lagerfachvorschlag, Fotoerfassung ohne Etikettenscan, fortsetzbare Warteschlange und globaler Gerätestatus; [Bedienung](SCHNELLERFASSUNG.md) |
| Verkostung | 0–n Verkostungen je Abfüllung; zusätzlich einzelne Verkostungen externer Whiskys; Datum, 10 Profilachsen, Farbe, Notizen, Bewertung 0–100 |
| Tasting-Flights | Dokumentation einer geordneten Verkostungsgruppe und deterministische Planung auf Basis vorhandener Flaschen; keine externe KI |
| Lager | Räume, Möbel, Fächer, Kapazitäten, Zuweisungen/Umlagerung, 2D-/3D-Raumplan, Möbel-/Fachfotos, Suche |
| Analysen | Sieben Themenbereiche mit Kennzahlen und Diagrammen; Versicherungsdokumentation mit Nachweisprüfung, Kaufnachweis-Kennzeichnung und PDF-/ZIP-Export; unbekannte Werte und Währungen bleiben getrennt |
| Karte | OpenStreetMap mit Destilleriestandorten, Bestandsbezug und Detailnavigation |
| Fotos | Reihenfolge, Original und optionale Freistellung, nicht-destruktiver Bildeditor; Dokumente pro physischer Flasche |
| Daten | Sammlungslisten als CSV und XLSX, Versicherungsreport (PDF/ZIP), vollständiges verschlüsseltes ZIP, Backup-Zeitpläne und Restore; kein allgemeiner JSON-Sammlungstransfer |
| Anmeldung | Optionales Login; Administrator verwaltet Nutzer, normale Nutzer bearbeiten die gemeinsame Sammlung (keine getrennten Mandanten) |

## Grundregeln

- Eine **Abfüllung** ist kein physischer Lagergegenstand; ein Lagerplatz referenziert eine konkrete Flasche.
- `collection.json` nutzt **Schema 10**, `warehouse.json` **Schema 1**. Eigene Verkostungen liegen in `bottlings[].tastings[]`; externe Verkostungen, Flights, Einstellungen und Destillerien werden in `externalTastings.json`, `tastingFlights.json`, `settings.json` und `distilleries.json` (externe Verkostungen Schema 2, übrige Dateien Schema 1) gespeichert. Die optionale Zusatzbezeichnung (`subtitle`, maximal 180 Zeichen) gehört zur Abfüllung oder zum eingebetteten Whisky einer externen Verkostung, nicht zur physischen Flasche.
- Bei Single Malt und Single Grain mit genau einer ausgewählten Destillerie schlägt das Abfüllungsformular eine vollständig bekannte Zusammensetzung vor. Entfallen die Voraussetzungen, wird nur ein zuvor automatisch gesetzter Wert zurückgenommen. Eine ausdrückliche manuelle Auswahl bleibt bis zum Schließen des Formulars erhalten; der gespeicherte Status wird beim Öffnen nicht automatisch verändert. Beim Import ist eine eindeutige Zuordnung der Quelldestillerie Voraussetzung für eine neue automatische Einstellung.
- Die Suche in der Sammlungsübersicht und bei der Auswahl einer vorhandenen Abfüllung berücksichtigt Name, Zusatzbezeichnung und den vollständigen angezeigten Namen (`fullName`).
- Die Abfüllungsbewertung stammt ausschließlich aus der Verkostung mit dem neuesten Datum. Fehlt deren Bewertung, wird keine ältere als Ersatz verwendet.
- Fehlende Profilachsen und unbekannte Analyse-/Preiswerte werden nicht stillschweigend als 0 interpretiert.
- Formulare validieren Eingaben; schreibende Operationen validieren zusätzlich serverseitig. Bestätigungen erfolgen als Anwendungsmodals, nicht in nativen Browserdialogen.
- UI-Texte sind übersetzbar, Benutzerinhalte bleiben unverändert; Abfüllungsnamen bekommen **keine automatisch angehängte Interpunktion**.
- Bei späterer Nutzung mit erhaltenswerten Daten Restore, Schema-Migration und Hardware vor einem Produktionswechsel gesondert abnehmen.

Details: [Lager](LAGER.md), [Geschmacksprofil](GESCHMACKSPROFIL.md), [Flight-Planung](FLIGHT_PLANUNG.md), [Analysen](ANALYSE.md), [Karte](KARTE.md), [API](API.md).

Abfüllungen unterstützen vier unabhängige optionale Eigenschaften: Farbstoff, Kühlfiltrierung, Fassstärke und Einzelfassabfüllung. Die generische Importvorschau und die Sammlungsfilter unterstützen alle vier. Im JSON-Schema 10 stehen `coloured`, `chillFiltered`, `caskStrength` und `singleCask` jeweils für `true` (zutreffend), `false` (nicht zutreffend) oder `null` bzw. fehlend (unbekannt). Fehlende Importwerte überschreiben keine bekannten Angaben. CSV exportiert diese Eigenschaften als `true`, `false` oder leere Zelle; XLSX verwendet boolesche Werte oder leere Zellen. Die interne JSON-Speicherung und ZIP-Sicherungen erhalten sie ohne Schemawechsel.
