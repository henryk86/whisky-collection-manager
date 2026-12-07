# Verkostungen, Geschmacksprofil und Bewertung

## Zuordnung und Navigation

- Zuordnung: 0–n datierte Verkostungen je Abfüllung (`bottlings[].tastings[]`), nicht je Flasche. Externe Verkostungen sind unabhängige Einträge ohne verwaltete Abfüllung.
- Direktlinks und Browser-History für Liste/Detail; bestehende Einträge öffnen lesend.
- Entwurf: Datum, Titel, Farbe, Profil, Notizen, Bewertung und Bewertungskommentar gemeinsam mit ursprünglicher Datensatzrevision speichern. Fehler erhalten den Entwurf; Abbrechen/Navigation mit Änderungen öffnet den Bearbeitungsschutz.
- Abfüllungsdaten externer Verkostungen werden separat bearbeitet und gespeichert.

Letzte Bewertung: jüngstes Verkostungsdatum, dann Erstellungszeit, dann ID. Unbewertete letzte Verkostung bleibt unbewertet; keine Mehrfachzählung je Abfüllung.

## Eingaben

| Feld | Vertrag |
|---|---|
| Datum `tastedOn` | `YYYY-MM-DD`, Pflicht |
| Titel | optional, maximal 120 Zeichen |
| Nase/Geschmack/Abgang | `tastingNotes.nose/palate/finish`, frei |
| Gesamtkommentar | `ratingComment`, optional bis 10.000 Zeichen |
| Bewertung | `null` oder 0–100; UI zeigt anteilig gefüllte Glencairn-Gläser |
| Farbe | zwölf feste Whiskyfarben oder geprüfter `custom:#rrggbb`-Farbwert; kein Grün/Blau |
| Profil | zehn 0–10-Achsen oder `null`; fehlende Achsen bleiben unbekannt (`null`), nicht Nullbewertung |

Die zehn Profilachsen: `woody`, `smoky`, `cereal`, `peaty`, `fruity`, `floral`, `medicinal`, `winey`, `feinty`, `sulphury`. Radarprofil und Regler sind vom eigenen Farbblock getrennt. Farbwähler und Glencairn zeigen die ausgewählte Whiskyfarbe; unbekannte Werte werden im Radar nicht erfunden. Rückgängig/Wiederholen gilt innerhalb der aktuellen Bearbeitung und umfasst auch Datum und Titel. Es verändert nur den lokalen Entwurf; nach Speichern oder Verwerfen endet die Historie.

## Flights

Eine Verkostung kann höchstens einem Flight angehören. Flights enthalten eine explizit sortierte Liste von IDs; das Löschen eines Flights löscht die individuellen Verkostungen nicht. Die Reihenfolge ist per Drag und Tastaturaktionen veränderbar. Es gibt dokumentierte und geplante Flights. [Planungslogik](FLIGHT_PLANUNG.md).

## Code und Tests

- Fachregeln: `shared/tasting-records.js`, `server/services/tastings.js`, `server/domain/validation.js`.
- UI: `public/js/views/tastings.js`, `public/js/ui/flavor-profile.js`, `whisky-color-selector.js`, `glencairn-rating.js`.
- Regression: `tests/unit/tasting-records.test.js`, `tests/integration/tastings.test.js`, `tests/browser/tastings.test.js`.

Datenformat und Migration: [Architektur](ARCHITEKTUR.md#persistenz).
