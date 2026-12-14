# Offene technische Prüfungen

Offene Risiken und praktische Abnahmen für den laufenden Produktivbetrieb; erledigte Punkte entfernen oder aktualisieren. Automatisierte Tests, berichtete Praxisergebnisse und noch offene Nachweise getrennt betrachten.

## Nachgewiesener Produktivbetrieb

WCM wird bereits zur Verwaltung eines realen, erhaltenswerten Sammlungsbestands eingesetzt. Nach Betreiberangaben vom 13. Dezember 2026 waren auf einem Raspberry Pi 280 physische Flaschen erfasst. Ein verschlüsseltes Backup von rund 3,84 GB wurde erfolgreich erstellt und geprüft; die Anwendung blieb auch während der Sicherung ruckelfrei bedienbar. Die Wiederherstellung auf einem separaten Entwicklungs-Laptop war erfolgreich.

Dies ist ein praktischer Nachweis für diesen Bestand und diese Übertragungsstrecke, kein standardisierter Performance-Benchmark oder Nachweis aller Fehlerfälle. CI-Ergebnisse und Release-Prüfungen werden getrennt im [Teststatus](TESTSTATUS.md) und im [Changelog](../CHANGELOG.md) dokumentiert.

## Verbleibende Prüfungen

- **Datensicherung und Wiederherstellung:** Reale verschlüsselte Sicherungen oberhalb von 4 GiB einschließlich Fotos/Nachweisen, Konsistenz bei gleichzeitigen Schreibzugriffen, Abbruch, Speicherplatzmangel und Wiederanlauf auf der Zielhardware gesondert prüfen. Der erfolgreiche Restore des bisherigen Bestands ersetzt diese Grenzfallprüfungen nicht. Migrationen und Rollback mit Kopien erhaltenswerter Bestände vor betroffenen Upgrades abnehmen; Originaldaten nicht für destruktive Tests verwenden.
- **Browserplattformen:** Automatisierte Browserprüfungen für Chromium, Firefox und WebKit sind vorhanden; vollständige manuelle Abnahmen mit Safari/iOS, Android, Firefox und Screenreadern sind noch nicht nachgewiesen.
- **Hardware und Dauerbetrieb:** Die grundlegende Raspberry-Pi-Tauglichkeit ist praktisch bestätigt. Repräsentative Langzeitmessungen, wiederholte Sicherungen, 3D/WebGL und Kamera/Scanner auf den jeweiligen Zielgeräten bleiben gesonderte Prüfaufgaben.
- **Schnellerfassung:** Automatisierte Kopplungs-, Cache-, Timeout- und Login-Verträge sind vorhanden; echte Mehrgeräte- und Langzeittests mit Kamera, inaktiven Tabs, Netzunterbrechungen und aufeinanderfolgenden Foto-Uploads stehen als praktische Abnahme noch aus.
- **Designsystem und Konsolidierung:** Gemeinsame Fachdefinitionen, Renderer, Bildbearbeitung und Dialoge wiederverwenden. Weitere Vereinheitlichungen nur bei konkret nachweisbarem Nutzen; fachlich getrennte Verantwortlichkeiten und notwendige CSS-Overrides erhalten.
- **CI und Release:** Ein grüner Unit-/Integrations- oder Browserlauf ist kein Hardware- oder Langzeitnachweis. Ausstehende Prüfungen des jeweiligen Quellstands kenntlich machen; historische Release-Ergebnisse nicht rückwirkend umdeuten.

Prüfverfahren: [Teststrategie](TESTSTRATEGIE.md). Historie: [Changelog](../CHANGELOG.md).
