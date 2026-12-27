# Fotos freistellen und bearbeiten

Originalfoto, transparente PNG-Freistellung und WebP-Korrektur getrennt; Sortierung/Variantenauswahl verändern das Original nicht. Vollbackup: Originale und Ableitungen unter `images/`; Listenexport ohne Bilder.

## Lokale KI-Freistellung

Das Modell U²-Netp und ONNX Runtime Web laufen **im Browser**; Bilddaten werden dafür nicht an einen externen Inferenzdienst übertragen. Die Modell-/Runtime-Dateien müssen beim Setup einmalig verfügbar sein:

```bash
npm run cutout:prepare
npm run cutout:verify
```

Für den erstmaligen Download kann Internet nötig sein; im laufenden Betrieb funktioniert die Funktion offline. Fehlen Modell-Dateien, bleibt die normale Fotoverwaltung verfügbar. Modell- und Runtime-Lizenzbedingungen sind für Weiterverteilung zu beachten; die Apache-2.0-Lizenz befindet sich unter [`public/ai/licenses/Apache-2.0.txt`](../public/ai/licenses/Apache-2.0.txt).

- Freistellung: transparentes PNG, Original unverändert; Auswahl `cutout.selected`.
- Automatische Rotation nur bei plausiblen Schräglagen bis 20°.
- Freistellung/Korrektur: längste Seite standardmäßig 1600 px, konfigurierbar 3–4096 px, kein Hochskalieren; je Bild max. 10 MB.
- Versicherungsreport: gespeichertes Original.

## Automatische Bearbeitung neuer Fotos

Unter **Einstellungen → Allgemein → Automatische Fotobearbeitung** lässt sich die Freistellung neuer selbst hochgeladener Flaschenfotos einschalten. Automatische Anpassungen lassen sich unabhängig davon aktivieren. Sind beide Optionen aktiv, erfolgt die Freistellung zuerst; bei einem Fehler der Freistellung werden die Anpassungen übersprungen. Ohne Freistellung werden die Anpassungen auf das Original angewendet. Beide Optionen sind standardmäßig deaktiviert.

**Original-Upload (eigene Flaschenfotos)**
- Optionale Pixelgrenze für längste Seite; leer = keine zusätzliche Grenze. Proportionale Verkleinerung vor Upload, Ergebnis als Original speichern; JPEG bleibt JPEG.
- Über Upload-Limit: stärker komprimieren, ggf. Auflösung weiter senken (auch ohne Pixelgrenze). Unter beiden Grenzen bytegleich. Animiertes GIF bei Verkleinerung als Einzelbild.
- Persistenter UI-Status: Vorbereitung, Upload, Freistellung, Anpassungen, Speicherung, Aktualisierung; auch Kamera/Formular-Uploads.

Die Einstellungen werden sammlungsweit gespeichert. Bereits vorhandene Fotos, externe Bildimporte und Lagerfotos bleiben unverändert. Das Original wird zuerst gespeichert; bei einem Bearbeitungsfehler bleibt es erhalten und die Anwendung zeigt einen Hinweis an. Freistellung und Korrektur laufen weiterhin lokal im Browser.

Auch die [Schnellerfassung](SCHNELLERFASSUNG.md) verwendet diese Einstellungen. Nach bestätigtem Upload der ausgewählten Originale kann die nächste Flasche erfasst werden, während die optionale Bildbearbeitung im geöffneten Smartphone-Browser weiterläuft. Der Fortschritt unterscheidet gespeicherte Originale, ausstehende und fehlgeschlagene Uploads sowie laufende und fehlgeschlagene Bildbearbeitungen.

## Bildeditor

Der Dialog öffnet mit dem Reiter **Freistellung**, gefolgt von **Anpassungen**. Die manuelle Bearbeitung beider Bildvarianten bleibt möglich.

Neun nicht-destruktive Parameter: Belichtung, Kontrast, Lichter, Tiefen, Temperatur, Tönung, Sättigung, Klarheit und Schärfe. Auto-Korrektur, Zurücksetzen, Gruppen-Reset, Vorher-Ansicht und Weißabgleich-Auswahl sind verfügbar. Weißabgleich passt nur Temperatur und Tönung anhand einer geeigneten neutralen Bildfläche an.

Das Bild wird bei jedem Speichern aus der **unveränderten gewählten Quelle** neu berechnet; Korrekturen werden nicht wiederholt auf zuvor korrigierte Pixel angewendet. Original und Freistellung besitzen je eigene Korrekturparameter und Ableitungen (`photo.adjustment`, `photo.cutout.adjustment`). Vorschau-Zoom, Bildverschiebung und Maskenpinsel sind nicht-destruktiv. Abbrechen speichert nichts.

## Datenformat und Sicherheit

Alle optionalen Fotofelder gehören zum aktuellen **Collection-Schema 14**. Bild-Dateipfade und IDs werden serverseitig geprüft; schreibende Operationen unterliegen den geltenden CSRF-/Host-Regeln. Die lokalen Modelle benötigen die freigegebene WebAssembly-CSP-Einstellung; Kameraaufnahme benötigt HTTPS.

Die API für Fotokorrektur und Dateien ist unter [API](API.md#bildkorrekturen) aufgeführt. Bei Problemen mit `.mjs`-Modulen muss der Server `text/javascript` ausliefern; Modelldateien separat mit `npm run cutout:verify` prüfen. Funktionstests ohne heruntergeladene Modellbytes beweisen keine reale ONNX-Inferenzqualität.


### Anzeigevarianten

`?variant=display` bzw. `?variant=thumb`: serverseitige WebP-Derivate der gewählten Original-/Freistellungs-/Korrekturdatei. Anzeige max. konfigurierte Kantenlänge (Standard 1600 px), Vorschau max. 480 px. Original, Export und Editor unverändert.

| Ressource | Grenze / Verhalten |
|---|---|
| Sharp | Plattformpakete über npm; begrenzter kurzlebiger Node-Kindprozess; JPEG, PNG, WebP; WebP-Funktion in Docker-Build und Windows-CI geprüft |
| Konvertierung | Max. 2 parallel, 24 Slots, davon 4 für priorisierte Vorschauen reserviert |
| Arbeitsspeichercache | 64 MiB |
| `.wcm-photo-cache` | Privater persistenter LRU, 512 MiB / 8192 Dateien |
| Quellindex | Max. 8192 Referenzen; atomare Zuordnung Dateisystemrevision → Inhalts-Hash; Treffer nach Neustart ohne Original-I/O |
| Cache-Schlüssel | Quellinhalt, Größe, Konvertierungsrezept inkl. installierter Sharp-Version |
| Hintergrundlauf | Niedrige Priorität, sequenziell, zuerst Vorschauen; stoppt bei 80 % Datei-/Bytebudget, verdrängt keine Vordergrund-Einträge |

Hintergrundlauf nach Start, Import/Restore und Größenänderung; bei Foto-/Korrekturdateien nur betroffener Besitzer. Nur aktuell angezeigte Referenzen aus Sammlung/Lager, kein Scan unreferenzierter Dateien. Cache reproduzierbar, löschbar, nicht im Backup.

**Fehlerfälle:**
- Warteschlange voll: exaktes oder kleineres vorhandenes Derivat (kleineres nicht langfristig cachen), sonst begrenzt warten; bei Überlast HTTP 503 mit `Retry-After: 2`, kein großes Original.
- Sichtbare fehlgeschlagene Varianten: maximal zwei Wiederholungen nach 2 und 4 s; danach statische Flaschensilhouette. Nativer Bildfehler verrät keinen HTTP-Status, daher auch bei anderen Bildfehlern.
- Fehlender Konverter, GIF, nicht unterstützte Quelle, Installations-/Konvertierungsfehler: private Originalauslieferung.

## Vorhandene Fotos nachbearbeiten

Unter **Einstellungen → Wartung → Bildbearbeitung prüfen** öffnet **Fotos prüfen** eine Liste eigener Aufnahmen. Als extern oder Whiskybase gekennzeichnete Referenzbilder bleiben ausgeschlossen. Die Vorschau verwendet wie die Flaschendetails die aktive Bildvariante. **Bearbeiten** öffnet den Editor für genau diese Aufnahme. Bei beschädigten Varianten zeigt die Liste das Original.

Die Filter prüfen gespeicherte Bildvarianten. Eine Aufnahme kann in mehreren Filtern erscheinen, auch wenn die Automatik für neue Fotos ausgeschaltet ist.

- **Keine separate WCM-Freistellung** erfasst eigene Fotos ohne gespeicherte Freistellungsvariante. Ein bereits vor dem Hochladen freigestelltes Original kann dazugehören. Eine vorhandene, aber abgewählte Freistellung zählt weiterhin als vorhanden.
- **Ohne Bildkorrektur** prüft die aktive Bildquelle. Ist die Freistellung ausgewählt, erscheint sie in der Vorschau, auch wenn nur das Original farblich korrigiert wurde. Eine für diese Quelle als neutral erkannte automatische Korrektur nimmt das Foto für das aktuelle Konto in diesem Browser aus dem Filter.
- **Bearbeitung fehlgeschlagen** zeigt noch offene Fehler aus Schnellerfassung, Detail-Upload oder Nachbearbeitung. Die Fehlermarkierungen gelten wie **Als OK markiert** für das jeweilige Konto in diesem Browser. Die gespeicherten Varianten selbst stehen auf allen Geräten mit Zugriff auf die Sammlung zur Verfügung.

Für defekte Varianten zuerst die Bestandsprüfung im selben Einstellungsbereich ausführen, anschließend beim betroffenen Bild **Beschädigte Ableitung** wählen oder **Fotos prüfen** öffnen. Der direkte Sprung fokussiert das Foto ohne die Verarbeitung zu starten. Eine bereits geöffnete Fotoliste berücksichtigt einen neuen Prüfbericht. Bei einem fehlenden eigenen Original öffnet die Aktion zum Hinzufügen den Fotoabschnitt der betroffenen Flasche. Ein zusätzlicher Upload ersetzt keinen defekten Dateiverweis. Die Liste berücksichtigt defekte Freistellungen und aktive Korrekturen aus diesem Bericht. Bei defektem Original ist zunächst die Quelldatei wiederherzustellen. Die Auswahl gilt für den aktiven Filter über mehrere Seiten. Ein Filterwechsel verwirft die Auswahl.

Markiere einzelne Fotos mit den Kontrollkästchen oder nutze **Alle auf dieser Seite**. **Auswahl bearbeiten** umfasst alle markierten Fotos des Filters, auch auf anderen Seiten. **Als OK markieren** nimmt eine Aufnahme aus den offenen Listen, ohne die Bilddateien zu verändern. Im Filter **Als OK markiert** kannst du das rückgängig machen.

Erst die Bestätigung startet die serielle Verarbeitung. Freistellungen werden aus dem Original erzeugt und bei aktivierter automatischer Korrektur zusätzlich angepasst. Korrekturen verwenden die aktive Bildquelle. Die Automatik kann neutrale Werte ermitteln und dann auf eine neue Datei verzichten. Vorhandene manuelle Bearbeitungen defekter Varianten können beim Ersetzen verloren gehen. Bereits gespeicherte Ergebnisse bleiben bei Abbruch bestehen. Nach einem Konflikt die Liste erneut prüfen.

Beim Zurückkehren aus einer Detailansicht im selben Tab bleiben Fotoliste, Filter, Seite und Auswahl erhalten. Nach erkannten Änderungen wird der Fotokatalog aktualisiert. Nur noch passende Fotos bleiben ausgewählt. Eine erneute Bestandsprüfung startet ausschließlich auf Anforderung. Neuladen oder ein Sitzungswechsel beendet die temporäre Arbeitsansicht.
