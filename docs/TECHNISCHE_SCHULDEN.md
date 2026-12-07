# Offene technische Prüfungen

Offene Risiken und praktische Abnahmen; erledigte Punkte entfernen oder aktualisieren.

- **Browserplattformen:** Chromium-/Playwright-Tests sind vorhanden; vollständige manuelle Abnahmen mit Safari/iOS, Android, Firefox und Screenreadern sind noch nicht nachgewiesen.
- **Hardware und Dauerbetrieb:** 3D/WebGL, Kamera/Scanner, Raspberry-Pi-Performance und längerfristiger Betrieb benötigen weiterhin echte Zielhardware und repräsentative Laufzeitdaten.
- **Schnellerfassung:** Automatisierte Kopplungs-, Cache-, Timeout- und Login-Verträge sind vorhanden; echte Mehrgeräte- und Langzeittests mit Kamera, inaktiven Tabs, Netzunterbrechungen und aufeinanderfolgenden Foto-Uploads stehen als praktische Abnahme noch aus.
- **Designsystem:** Fachlayouts dürfen eigene Geometrie haben; verbleibende fachliche CSS-Overrides und direkte Button-Templates sollten nur bei konkretem Änderungsbedarf reduziert werden. Keine pauschale weitere Abstraktion.
- **Datenfreigabe:** Der vorhandene Bestand ist Entwicklungs-/Testmaterial. Vor erstmaliger Nutzung mit erhaltenswerten Daten müssen Backup/Restore (einschließlich mehrgigabytegroßer ZIP64-Sicherungen mit Fotos), unterstützte Datenmigrationen und das Rollback-Verfahren gegen echte Datensätze getestet werden.
- **Aktuelle CI:** Ein grüner `npm test`-Lauf ist kein Beleg für erfolgreiche Browser-CI oder Hardware. Offene Läufe im [Teststatus](TESTSTATUS.md) benennen.

Historie: [Changelog](../CHANGELOG.md).
