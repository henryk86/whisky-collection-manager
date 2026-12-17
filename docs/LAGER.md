# Lagerverwaltung

`warehouse.json` (Schema 1): Räume → Möbel → Fächer. Zuweisungen referenzieren physische Flaschen über stabile IDs, getrennt von `collection.json` (Schema 12). Nur vollständige ZIP-Backups enthalten Lager und Fotos.

## Räume und Raumplan

- Räume werden mit Breite und Tiefe verwaltet. Übersichtskarten zeigen bei verfügbarem WebGL eine statische 3D-Vorschau. Ohne WebGL bleibt die Navigation nutzbar.
- 3D ist die voreingestellte interaktive Raumansicht; der 2D-Plan ermöglicht Positionieren und Auswählen. Das Raster zeigt 10 cm mit Markierungen für 50 cm/1 m; Verschieben rastet nicht zwangsweise ein.
- 3D-Flaschenmaße: Cutout-Kontur und Nennfüllmenge, runder Querschnitt, 70 % Füllanteil am Außenvolumen; ohne geeigneten Cutout volumenabhängige Ersatzmaße.
- Flaschenanordnung: variable Reihen, 5 mm Padding je Seite (1 cm Abstand); bei Platzmangel nur proportionale Verkleinerung. Keine Änderung von Fachkapazität oder Lagerzuordnung; kein Maßnachweis.
- Konturanalyse: serverseitig aus Bild bis 256 px, begrenzter reproduzierbarer Cache je Dateiversion. Die Kontur- und Bildvarianten-Caches verwenden Gerät, Inode, Dateigröße und Änderungszeit der Bilddaten; Backup-Hardlinks ändern die Cache-Identität nicht. Medien werden von WCM atomar ersetzt, nicht direkt im bestehenden Inode überschrieben. Erstaufruf nach einer Bildänderung oder einer Umstellung der Cache-Schlüssel kann länger dauern. Texturgrenzen: **Einstellungen → Allgemein → 3D-Lagerdarstellung**.
- Möbel haben X/Y-Position, Breite, Tiefe, Drehung, Unterkante und Höhe. Kollisionen werden sowohl für gedrehte Grundflächen als auch für **überlappende Höhenintervalle** geprüft. Kantenkontakt ist zulässig, Überschreiten der Raumgrenzen nicht.
- Mehrfachauswahl und Ausblenden sind gesonderte Funktionen. Höhen-/Planebenen erleichtern die Auswahl übereinander platzierter Möbel.

## Möbelgruppen

Unter **Regale & Fächer → Möbel verwalten** lassen sich Möbelgruppen erstellen, umbenennen, zuweisen und löschen. Eine Gruppe gehört genau einem Raum; ein Möbel kann höchstens einer Gruppe angehören. Gruppen können leer sein. Die Mehrfachauswahl ermöglicht die Zuordnung zu einer vorhandenen oder neuen Gruppe beziehungsweise das Entfernen der Gruppenzuordnung. Bei einer Kopie im selben Raum bleibt die Gruppe erhalten, beim Kopieren in einen anderen Raum nicht.

In der 3D-Möbelliste sind Gruppen aufklappbar. Das Augensymbol blendet alle Mitglieder samt Flaschen gemeinsam ein oder aus; bei gemischter Sichtbarkeit werden alle ausgeblendet. Der Gruppenfokus isoliert die Mitglieder und rahmt ihre tatsächlichen 3D-Außenmaße ein. Die Kamera blickt auf Höhe der Gruppenmitte möglichst frontal auf die Möbel: gleiche Ausrichtungen exakt frontal, rechtwinklige Ausrichtungen aus einer gemeinsamen Schrägrichtung und entgegengesetzte Ausrichtungen bevorzugt von der Seite mit mehr gleich ausgerichteten Möbeln (bei Gleichstand entsprechend der gewählten Raumecke). Die Frontausrichtung erfolgt beim Aktivieren des Gruppenfokus. Eine anschließende Auswahl einer Himmelsrichtung (Schaltflächen oder mobile Auswahlliste) hat Vorrang, ohne die Gruppe zu verlassen; die Kamera bleibt auf die Gruppenmaße gerichtet. Bei einem neuen Gruppenfokus wird wieder automatisch frontal ausgerichtet. Orbit-/Freikamera und Zoom bleiben nutzbar. Beim Beenden des Fokus werden die vorherige Sichtbarkeit und Kameraposition wiederhergestellt. Das Anzeigen eines anderen Möbels, „Alle einblenden“, ein Raum-/Ansichtswechsel oder eine Änderung der aktiven Gruppenmitgliedschaft beendet den Fokus. Die 2D-Planung und die Lagerzuordnungen bleiben unverändert.

Die optionalen Felder `rooms[].groups` (`id`, `name`) und `furniture[].groupId` erweitern Schema 1 additiv. Alte Lagerdateien ohne diese Felder sind weiterhin gültig. Gruppen und Mitgliedschaften sind Bestandteil vollständiger Backups und des Raumtransfers; beim Import werden Gruppen- und Möbel-IDs unabhängig neu vergeben. Sichtbarkeit und Fokus sind ausschließlich temporärer UI-Zustand.

## Möbel, Fächer und Flaschen

- Regale, Hängeregale, Vitrinen, Schränke, Kommoden/Schubladen, Kisten und sonstige Möbel werden unterstützt; ihre Fächer können Front-/Tür-/Schubladenvarianten erhalten.
- Eine Fachkapazität von `null` bedeutet unbegrenzt, `0` verbietet Belegung, positive Ganzzahlen geben die Obergrenze an. Belegte Lagerorte können nicht unbemerkt gelöscht werden.
- Fächer zeigen zugewiesene Flaschen und ermöglichen Vorschau, Umlagerung und Mehrfachbearbeitung. Nach Kapazitätsänderungen aktualisiert sich die bereits offene Fach-/Möbelansicht.
- Beim Umlagern zeigt der aktuelle Lagerort die tatsächliche Fachbelegung. Die Fachauswahl zeigt die Belegung möglicher Ziele; zusätzliche Hinweise erscheinen nur bei Kapazitätsüberschreitung.
- Fachbearbeitung schützt ungespeicherte Eingaben bei Navigation und verschachtelten Rückfragen. Bestätigungen bleiben Anwendungsmodals.
- Möbel können eigene Fotos besitzen (bis zu 24); die Fotos sind Teil des vollständigen Backups. Möbelkopien übernehmen keine Fotos.
- Die Flaschensuche verbindet Inventarnummern und Lagerorte, ohne die physische Lagerzuordnung in die Abfüllungsdaten zu kopieren.

## Verantwortung und Tests

- Fachvalidierung: `server/domain/warehouse-fields.js`, `server/services/warehouse.js`, `server/storage/warehouse-store.js`.
- Gemeinsame Geometrie: `shared/warehouse-placement.js`, `shared/warehouse-compartments.js`.
- Oberfläche: `public/js/views/warehouse.js`, `warehouse-presentation.js`, Spezialstyles `public/styles/warehouse.css`; 3D-Renderer in `public/js/ui/warehouse-three-scene.js`.
- Tests: `tests/integration/warehouse.test.js`, `tests/browser/warehouse.test.js` und zugehörige Unit-Tests. Reale WebGL- und Mobilgeräte bleiben als eigene Hardwareprüfung notwendig.

Weitere Schnittstellen: [API](API.md#lager-api), [Datensicherung](DOCKER_BACKUP.md).

Mathematische Herleitung, Modellannahmen und Rechenbeispiel: [Technical Paper TP-001 – Flaschenmaßschätzung (PDF)](papers/WCM-TP-001-Flaschenmasse.pdf).
