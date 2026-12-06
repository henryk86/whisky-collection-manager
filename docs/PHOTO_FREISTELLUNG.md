# Fotos freistellen und bearbeiten

Die Flaschengalerie hält Originalfotos, optionale transparente PNG-Freistellungen und nicht-destruktive WebP-Bildkorrekturen getrennt. Sortieren und Auswahl einer Variante verändern nicht das Original. Ein vollständiges Backup enthält Originale und Ableitungen unter `images/`; Listenexporte enthalten keine Bilddateien.

## Lokale KI-Freistellung

Das Modell U²-Netp und ONNX Runtime Web laufen **im Browser**; Bilddaten werden dafür nicht an einen externen Inferenzdienst übertragen. Die Modell-/Runtime-Dateien müssen beim Setup einmalig verfügbar sein:

```bash
npm run cutout:prepare
npm run cutout:verify
```

Für den erstmaligen Download kann Internet nötig sein; im laufenden Betrieb funktioniert die Funktion offline. Fehlen Modell-Dateien, bleibt die normale Fotoverwaltung verfügbar. Modell- und Runtime-Lizenzbedingungen sind für Weiterverteilung zu beachten; die Apache-2.0-Lizenz befindet sich unter [`public/ai/licenses/Apache-2.0.txt`](../public/ai/licenses/Apache-2.0.txt).

Die Freistellung erzeugt ein transparentes PNG und hält das Original unverändert. Die Auswahl der aktuellen Darstellung ist in den Fotometadaten gespeichert (`cutout.selected`). Rotation wird nur bei plausiblen Schräglagen bis 20° automatisch angewendet. Freistellungen und korrigierte Anzeigevarianten haben unabhängig von der Originalgröße eine konfigurierbare maximale Kantenlänge (Standard: 1600 px, 3 bis 4096 px); kleinere Bilder werden nicht hochskaliert. Die Dateigröße pro Bild bleibt auf 10 MB begrenzt. Der Versicherungsexport verwendet weiterhin das gespeicherte Original.

## Automatische Bearbeitung neuer Fotos

Unter **Einstellungen → Allgemein → Automatische Fotobearbeitung** lässt sich die Freistellung neuer selbst hochgeladener Flaschenfotos einschalten. Automatische Anpassungen lassen sich unabhängig davon aktivieren. Sind beide Optionen aktiv, erfolgt die Freistellung zuerst; bei einem Fehler der Freistellung werden die Anpassungen übersprungen. Ohne Freistellung werden die Anpassungen auf das Original angewendet. Beide Optionen sind standardmäßig deaktiviert.

Die optionale maximale Bildgröße begrenzt die längste Seite neuer selbst hochgeladener Flaschenfotos in Pixeln. Ein leeres Feld bedeutet keine zusätzliche Pixelbegrenzung; das bisherige Upload-Limit bleibt bestehen. Größere Fotos werden im Browser vor dem Upload proportional verkleinert und als neues Original gespeichert. JPEG-Kamerafotos bleiben JPEG. Überschreitet die kodierte Datei das Upload-Limit, wird zunächst stärker komprimiert und bei Bedarf die Auflösung weiter reduziert. Das gilt bei Flaschenfotos auch ohne zusätzliche Pixelbegrenzung; Fotos, die beide Grenzen einhalten, bleiben bytegleich. Beim Verkleinern animierter GIFs wird ein Einzelbild gespeichert. Eine dauerhafte Statusanzeige informiert über Vorbereitung, Upload, Freistellung, Anpassungen, Speicherung und Aktualisierung der Fotoansicht; sie gilt auch bei Kameraaufnahmen und Formular-Uploads.

Die Einstellungen werden sammlungsweit gespeichert. Bereits vorhandene Fotos, externe Bildimporte und Lagerfotos bleiben unverändert. Das Original wird zuerst gespeichert; bei einem Bearbeitungsfehler bleibt es erhalten und die Anwendung zeigt einen Hinweis an. Freistellung und Korrektur laufen weiterhin lokal im Browser.

Auch die [Schnellerfassung](SCHNELLERFASSUNG.md) verwendet diese Einstellungen. Nach bestätigtem Upload der ausgewählten Originale kann die nächste Flasche erfasst werden, während die optionale Bildbearbeitung im geöffneten Smartphone-Browser weiterläuft. Der Fortschritt unterscheidet gespeicherte Originale, ausstehende und fehlgeschlagene Uploads sowie laufende und fehlgeschlagene Bildbearbeitungen.

## Bildeditor

Der Dialog öffnet mit dem Reiter **Freistellung**, gefolgt von **Anpassungen**. Die manuelle Bearbeitung beider Bildvarianten bleibt möglich.

Neun nicht-destruktive Parameter: Belichtung, Kontrast, Lichter, Tiefen, Temperatur, Tönung, Sättigung, Klarheit und Schärfe. Auto-Korrektur, Zurücksetzen, Gruppen-Reset, Vorher-Ansicht und Weißabgleich-Auswahl sind verfügbar. Weißabgleich passt nur Temperatur und Tönung anhand einer geeigneten neutralen Bildfläche an.

Das Bild wird bei jedem Speichern aus der **unveränderten gewählten Quelle** neu berechnet; Korrekturen werden nicht wiederholt auf zuvor korrigierte Pixel angewendet. Original und Freistellung besitzen je eigene Korrekturparameter und Ableitungen (`photo.adjustment`, `photo.cutout.adjustment`). Vorschau-Zoom, Bildverschiebung und Maskenpinsel sind nicht-destruktiv. Abbrechen speichert nichts.

## Datenformat und Sicherheit

Alle optionalen Fotofelder gehören zum aktuellen **Collection-Schema 10**. Bild-Dateipfade und IDs werden serverseitig geprüft; schreibende Operationen unterliegen den geltenden CSRF-/Host-Regeln. Die lokalen Modelle benötigen die freigegebene WebAssembly-CSP-Einstellung; Kameraaufnahme benötigt HTTPS.

Die API für Fotokorrektur und Dateien ist unter [API](API.md#bildkorrekturen) aufgeführt. Bei Problemen mit `.mjs`-Modulen muss der Server `text/javascript` ausliefern; Modelldateien separat mit `npm run cutout:verify` prüfen. Funktionstests ohne heruntergeladene Modellbytes beweisen keine reale ONNX-Inferenzqualität.


### Anzeigevarianten

Die normale Fotoanzeige fordert serverseitige WebP-Derivate der jeweils ausgewählten Original-, Freistellungs- oder Bearbeitungsdatei an. Das konfigurierte Anzeigelimit (Standard 1600 px) gilt weiterhin; kleine Vorschaubilder verwenden maximal 480 px. Originaldateien und Versicherungs-Exporte bleiben unverändert. Die npm-Abhängigkeit Sharp liefert die Bildverarbeitung unter Windows, Linux und macOS ohne separate Systeminstallation. Der begrenzte Node-Kindprozess decodiert JPEG, PNG und WebP; GIF und nicht konvertierbare Dateien werden unverändert privat ausgeliefert. Anzeigevarianten werden zusätzlich in einem privaten, persistenten Cache (512 MiB, 8192 Dateien) abgelegt. Er wird bei Bedarf und durch eine begrenzte, vorschaubildorientierte Hintergrundverarbeitung befüllt, die bei 80 % der Kapazität stoppt und keine Vordergrund-Derivate verdrängt. Der reproduzierbare Cache muss nicht gesichert werden; seine Dateien werden anhand von Quellinhalt, Anzeigegröße und Konvertierungsrezept einschließlich Sharp-Version identifiziert. Ein persistenter Index der Quelldateiversion erlaubt Neustart-Treffer ohne Lesen der Originaldatei. Vorschaubilder haben reservierte Konvertierungsslots; bei Überlast kann ein vorhandenes kleineres Derivat temporär ausgeliefert werden (nicht langfristig cachen). Ohne passendes Derivat signalisiert der Server nach begrenztem Warten HTTP 503 und `Retry-After: 2`, damit hohe Last keine zusätzliche Übertragung großer Originale auslöst.
