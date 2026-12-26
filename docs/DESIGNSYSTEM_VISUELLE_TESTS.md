# Visuelle Tests und Freigabe

## Prüfungen

```bash
npm run test:browser        # Playwright: Navigation, Fokus, Bedienung, Scroll
npm run test:visual         # frische Aufnahmen, Überlauf, Modalinteraktion
npm run test:visual:strict  # optionaler Vergleich mit historischen Baselines
npm run visual:update       # nur lokal, für den optionalen historischen Vergleich
```

`scripts/visual-scenarios.js`: 185 UI-Zustände, 514 Aufnahmen je Vergleichsseite.

| Matrix | Zustände | Aufnahmen pro Zustand |
| --- | ---: | ---: |
| Primär: 390 und 1440 px, beide Themes | 56 | 4 |
| Sekundär: 390 px dunkel, 1440 px hell | 121 | 2 |
| Responsive Filter und Kopplungsheader: 320/390/768/1024/1440 px, beide Themes | 4 | 10 |

Der Katalog trennt funktional unterschiedliche Zustände von bloßen Varianten
von Datenwerten. Er umfasst folgende Gruppen:

| Gruppe | Abdeckung |
| --- | --- |
| Sammlung | Leerzustand, leeres Filterergebnis, zweite Ergebnisseite, Abfüllung mit mehreren Flaschen und Fotos, Karten und Tabelle für Abfüllungen und Flaschen, Filterzustände, Abfüllungsdetails einschließlich langer Namen, Fotos, Inventarnummern, Tags und Whiskybase-Link |
| Navigation und Menüs | Navigationsdrawer ohne Anmeldung, als Administrator und als Nutzer; gespeicherte Ansichten, Spaltenauswahl, Abfüllungs-/Flaschenaktionen, Verkostungswahl, Flight-Auswahl und unzugeordnete Flaschen |
| Analyse | Übersicht sowie Inventar, Herkunft, Profil, Finanzen, Zeitverlauf, Qualität und Versicherung |
| Einstellungen | Allgemein, Destillerien (mit Suchfilter), Kategorien (Leerzustand, eigene Einträge und Anlegen-/Bearbeiten-Dialog), Tags, Datentransfer, Backups gesperrt/entsperrt, Archivliste und Jobverlauf einschließlich Fehler/Worker offline, Passwortwechsel, Nutzerverwaltung |
| Lager und Landkarte | Raumübersicht mit 3D-Vorschauen, Raumplan 2D/3D und Vollbild, gemischte Schrankfronten/Schubladen, Regale, leeres Lager, Flaschensuche, Kartenausschnitte und Abfüllungsvorschau |
| Verkostung | Gesamt- und Abfüllungsliste, Anzeige und Bearbeitung interner/externer Verkostungen, Flight geplant/in Durchführung/abgeschlossen/nicht verfügbare Flasche, Vorschlag/keine Kandidaten/gefilterter Bestand/Ähnlichkeitsfokus sowie Metadatenbearbeitung |
| Schnellerfassung | Laptop- und Smartphone-Einrichtung, QR und manueller Code, gekoppelt/unerreichbar/wartend, offene und abgeschlossene Warteschlangen mit identischer Listenzeile und Detailaktion, einschließlich aufgeklappter Abschlussliste, aktive Fotoerfassung und Geräteoptionen, Uploadfehler, Bestätigungen, Scanner; globaler Header in allen drei Zuständen, lange Gerätenamen, Gegenstelle Laptop |
| Gemeinsame Zustände | Fotoeditor mit Freistellung und Maske, Mehrbild-Lightbox mit Zoom und Verschiebung, Modaler Foto-Upload, minimierbarer Backup-Fortschrittsdialog und gruppierter Aufgaben-Toast, modaler Restore-Fortschritt, bestätigungspflichtiger Restore-Abschluss, Sicherheitskopienliste und Löschbestätigung, Toasts, ungespeicherte Eingaben, Feldkonflikt, Import bei geöffnetem Editor |
| Lokale Debug Toolbar | Kompakte Leiste, alle fünf Detailpanels, minimierter Zustand; separater lokaler Opt-in-Server und feste synthetische Messwerte |
| Authentifizierung und Hilfe | Login, erzwungener und freiwilliger Passwortwechsel, Verbindungsfehler, Hilfe; zusätzliche englische Stichproben |
| Dialoge | Abfüllung/Flasche anlegen und bearbeiten, Bestätigung, Tag-Verwaltung, Ansichten speichern/umbenennen, Scanner ohne und mit aktivem Kamerastream, Foto-/Dokumentvorschau, Fotoeditor, Destillerie, Flight-Planer inklusive erweiterten Optionen und verschachtelter Hilfe, Flight anlegen, Raum/Möbel/Fächer, Lagerzuordnung/-transfer/-vorschau und Möbelfoto, externe Verkostung zuordnen, externer Import einschließlich Vorschau und Duplikatdialog, Backup-Profil inklusive Cloud-Feldern, verschlüsselte Archivfreigabe, Wiederherstellungsauswahl, Vorschau und Bereinigungshinweis, Türbereiche und Löschbestätigungen für belegte Räume/mehrere Möbel, Passwort-Reset, Rollenwechsel und Benutzerlöschung/Anmeldepflicht |

Native Dateiauswahl-, Kamera- und Betriebssystemdialoge, der native PDF-Viewer,
physische Kamerasensoren, externe Speicherdienste und beliebige Kombinationen
von Datenwerten bleiben bewusst außerhalb der Screenshot-Matrix. Die Scanner-
Ansicht selbst wird auch mit einem deterministischen, echten MediaStream aus
Canvas-Frames durch den produktiven Scanner gerendert. Die physischen Geräte,
Decoder- und Backup-Funktionalität werden dadurch nicht ersetzt.
Die Kartenkacheln werden im Aufnahmerunner durch ein festes Testmuster ersetzt;
Kartenmarker und Bedienoberfläche stammen aus der Anwendung. Für die tatsächlichen
3D-Aufnahmen ist Three.js mit WebGL erforderlich; ein fehlendes Rendering ist ein
Aufnahmefehler, kein akzeptierter Ersatz-Screenshot.

Die Suite verwendet feste Testdaten, Browserzeit, Locale, Fonts und deaktivierte
Animationen. Das gewünschte Theme wird über die emulierte Systempräferenz
(`prefers-color-scheme`) gesetzt, sodass der reguläre Theme-Controller den
Zustand und den Umschalt-Button aktualisiert. Unmittelbar vor und nach jeder
Aufnahme werden Theme, CSS-Farbschema und (falls vorhanden) der Zustand des
Theme-Buttons geprüft. Im Auto-Modus muss das Systemsymbol angezeigt werden; der Vergleich mit älteren Basisständen unterstützt weiterhin den bisherigen binären Umschalter. Abweichungen sind Aufnahmefehler. Eine direkte
Überschreibung der Theme-Attribute für Screenshots findet nicht statt.
Mehrstufige Aktionen können mit `waitFor` auf eine tatsächlich sichtbare
Zwischenansicht warten. Beim Wechsel zum 2D-Raumplan wird der gerenderte
SVG-Plan abgewartet, bevor weitere Möbel- oder Raumaktionen ausgeführt werden.
Feature-spezifische Testdaten werden über `fixtureFeatures` im jeweiligen
Szenario deklariert und durch `seedDeclaredVisualFixtures()` erst unmittelbar vor dem betreffenden
Szenario im tatsächlich erfassten Checkout einmal pro Testserver angelegt. Jeder
Fixture-Provider ist eindeutig registriert; fehlende Provider oder fehlerhafte
API-Antworten sind blockierende Fehler. Dadurch fragt ein älterer BASE-Stand
keine erst später eingeführten Endpunkte ab, während HEAD sämtliche aktuellen
Fixtures zwingend bereitstellen muss. Die Fixture-Erzeugung selbst hat keine
API-spezifischen BASE-Ausnahmen. Allein der unten dokumentierte, eindeutig
identifizierte 404 für die spätere Kategorien-API ist beim dynamischen
Szenarienvergleich eines älteren BASE-Standes erlaubt. Neue Funktionen erhalten
einen eigenen Provider und verweisen im Katalog darauf, statt die globale
Fixture-Erzeugung zu erweitern.

`collection-samples` und `collection-samples-bottles` (6 Aufnahmen) zeigen die
Sammlung mit geschlossenen und offenen Samples: Aufteilung in den Kacheln und
Sample-Kennzeichnungen. Der Provider `collection-samples` legt die Daten erst nach
allen übrigen Sammlungsszenarien an, damit deren Aufnahmen vergleichbar bleiben.
Neue Szenarien mit dieser Sammlung gehören deshalb davor.

Der neue Block mit 60 Szenarien und 174 Aufnahmen wird in einem eigenen isolierten
Server und Datenverzeichnis nach den bisherigen anonymen und authentifizierten
Szenarien erfasst. Er enthält mehrere reale Flaschen-/Foto-Datensätze, drei
Flight-Phasen, einen Schrank mit gemischten Fächern und eine Kommode. Reale
API-Schreibvorgänge erzeugen die fachlichen Testdaten; die Renderer bleiben
unverändert. Zustandsabhängige HTTP-Antworten sind nur auf dem jeweils zugehörigen
Aufnahmetab kontrolliert (Pairing mit festem Test-Origin und Code, ausstehende
Uploads, Worker-/Archiv-/Restore-Zustände, Fehler). Unerwartete API-Aufrufe werden
weiterhin an den isolierten Testserver weitergegeben. Der QR-Code wird von der
produktiven QR-Funktion gerendert, nicht maskiert oder als Bild vorgegeben.
Der Abdeckungsvertrag in `tests/unit/visual-scenarios.test.js` vergleicht den
Katalog mit der tatsächlichen Hauptnavigation und dem Router, verlangt eine
Full-Page-Aufnahme pro Hauptseite und führt fachlich verschiedene Sonderzustände
explizit auf. Neue Hauptseiten müssen eine Aufnahme erhalten; neue relevante
Dialoge/Zustände müssen mit Test oder begründetem Ausschluss dokumentiert werden.
Die separate Fotofixture `tests/fixtures/visual-photo-reference.png`
verwendet einen einfarbigen Braunton, dessen Pixel bei der WebP-Konvertierung
mit der produktiven Qualität 82 unverändert bleiben. Ein Integrationstest prüft
beide Varianten (480 und 1600 px). Dadurch erzeugt die synthetische Farbfläche
keine lokalen Kompressionsartefakte wie die allgemeine Importfixture. Der reale
Upload-, Varianten- und Ladepfad bleibt Bestandteil der Aufnahmen. Beide Seiten
des dynamischen PR-Vergleichs verwenden dieselbe Fotofixture; historische lokale
Referenzbilder können wegen des geringfügig geänderten Farbtons abweichen.
Für die lokale Debug Toolbar werden zusätzlich Zeit-, Fehler- und
Speichermesswerte durch einen deterministischen Snapshot ersetzt, der ausschließlich
im Testharness existiert. Die echte Toolbar und ihre Panelrenderer bleiben dabei
unverändert. Erst ein nachweislich fehlendes Debug-Modul zusammen mit HTTP 404
beim lokalen Debug-Endpunkt erlaubt das Auslassen der 18 neuen Basisaufnahmen;
der Kandidat muss alle liefern. `npm run test:visual -- --debug-toolbar-only`
ist eine separate, ausschließlich lokale Aufnahmematrix. Die Filter-Szenarien prüfen zusätzlich horizontalen Überlauf und die
vertikale Anordnung der Geschmacksachsen. Nach dem Öffnen des Geschmacksfilters
wartet der Capture-Harness auf die lazy geladenen Bedienelemente und nach jeder
Achsenwahl auf die neu gerenderten Eingaben. Ein sichtbares Filterpanel allein
beweist nicht, dass die zugehörigen Controls bereits vorhanden sind. Diese
Bereitschaftsprüfung gilt in BASE und HEAD gleichermaßen. `modal-flight-expanded` öffnet sämtliche
Fassgruppen und Untertypen über die echten Bedienelemente, aktiviert Altersspanne
und harte Filter. Normale Seiten werden über ihre gesamte Dokumenthöhe aufgenommen,
bei unveränderter Layout-Viewport-Höhe von 1100 px. Lazy-Loading-Bilder werden
vor der Aufnahme testseitig auf eager gesetzt und dekodiert. Die Aufnahme wartet
zusätzlich auf das Ende des Lade-/Retry-Zustands der gemeinsamen Fotokomponente;
noch aktive Ladezustände sind Aufnahmefehler. Für die Tabelle werden die bestehenden
Szenarien für Abfüllungen, Flaschen und Spaltenmenü genutzt: 10 Aufnahmen ohne
zusätzliche Matrix. Sie prüfen echte Thumbnails, fehlende Fotos, feste 48 × 60 px
Bildflächen einschließlich 4 px Innenabstand (40 × 52 px für das Bild) und
zentrierte, nicht sortierbare Fotospalten. Der fokussierte Lauf
`npm run test:visual -- --collection-table-only` ist ausschließlich lokal zulässig;
er schreibt in ein separates Artefaktverzeichnis. Die Dokumenthöhe wird vor und nach der Aufnahme geprüft;
mehr als 20000 px gelten als expliziter Aufnahmefehler. Geöffnete Menüs, globale Kopplungsheader, Toasts, native Fortschrittsdialoge
und die 3D-Vollbildansicht werden als Viewport-Aufnahmen erfasst. Die explizite
Katalogeigenschaft `overlay` wird auch vom Comparator geprüft; normale Seiten
bleiben Full-Page-Pflichtaufnahmen. Dialoge erhalten bei Bedarf einen höheren Viewport,
damit ihre Inhalte nicht am unteren Rand abgeschnitten werden. Der Katalog und der
Aufnahmebericht definieren alle erwarteten Screenshot-IDs; fehlende Aufnahmen
sind Fehler. Historische lokale Referenzen werden nicht automatisch überschrieben.
`npm run test:visual -- --extended-only` oder `npm run test:visual -- --scenario=NAME`
startet lokal die neue Gruppe bzw. einen gezielten Zustand (mehrfach möglich);
diese Läufe schreiben separate Artefakte und sind in CI gesperrt.

Der externe Duplikat-Import wird auf einer bereits geladenen Abfüllungsdetailseite
aufgenommen. Der zusätzliche Wechsel von der Sammlung zu dieser Detailseite ist
kein zweiter visueller Zustand. Der asynchrone Navigationspfad ist durch
`tests/browser/external-import-navigation.test.js` funktional abgesichert:
Navigation und Dialog geben ihre Interaktionssperren unabhängig voneinander frei,
sowohl bei zuerst abgeschlossener Navigation als auch bei zuerst geschlossenem Dialog.
Nach Änderungen der Viewport-Größe und des Themes wartet die Aufnahme auf
zwei Browser-Frames. Beim erweiterten Dialog werden zusätzlich die Pixel
außerhalb des Dialograhmens gegen die maximal mögliche Helligkeit des
Modal-Hintergrunds geprüft. Abgeschnittene Inhalte, horizontaler Dialogüberlauf
und nicht vollständig abgedunkelte Hintergründe sind Aufnahmefehler.
Jedes Aufnahmeszenario verwendet einen eigenen Browser-Tab mit eigener
CDP-Verbindung. Nach einem Fehler wird der betroffene Test-Tab entsorgt; eine
native Warnung vor ungespeicherten Änderungen darf nicht die folgenden
Szenarien blockieren. Unerwartete native Dialoge während einer Interaktion
bleiben blockierende Fehler. Der Bearbeitungsschutz wird nicht deaktiviert.
Abgefangene CDP-Anfragen gehören ausschließlich ihrem Aufnahmetab. Bei einem
bestätigten Browserabbruch (`Network.loadingFailed`, `canceled` bzw.
`net::ERR_ABORTED`) wird die zugehörige HTTP-Weiterleitung abgebrochen. Jede
Interception-ID erhält höchstens eine abschließende CDP-Operation; insbesondere
wird nach einer verspäteten Antwort mit `Invalid InterceptionId.` (CDP-Code
−32602) kein weiterer Abschlussversuch gestartet. Beim Tab-Abbau werden laufende
Weiterleitungen abgebrochen und ihre Handler abgewartet, bevor der Testserver
ersetzt oder beendet wird. Der Aufnahmebericht enthält die Abbruch- und
abgelaufenen ID-Zähler (`interceptionStats`). Unerwartete Transport- und
Protokollfehler bleiben mit Szenario, HTTP-Methode und URL als blockierende
Aufnahmefehler sichtbar. `tests/unit/visual-interception.test.js` prüft diese
Lebenszyklusverträge unabhängig von der Screenshot-Matrix.
Bei unveränderten Dialogen muss Escape direkt schließen. Die absichtlich
geänderten Import- und Flight-Entwürfe prüfen stattdessen den Bestätigungsdialog:
Escape bewahrt den ursprünglichen Editor einschließlich Eingaben und Fokus,
„Verwerfen“ schließt ihn und gibt die Hintergrundsperre frei. Der verschachtelte
Flight-Hilfedialog prüft zusätzlich die Wiederherstellung seines Elternformulars.
Nur ein Basisstand ohne das gemeinsame Bearbeitungsschutzmodul verwendet in
diesen Szenarien den früheren direkten Escape-Vertrag. Der Kandidat muss stets
den neuen Vertrag erfüllen; die Aufnahmematrix bleibt unverändert.
Beim Backup-Profil prüfen Kandidat und Basis mit Bearbeitungsschutz zusätzlich
eine bewusst geänderte Provider-Auswahl. Der Kandidat muss außerdem ein
unverändertes und ein auf die ursprüngliche Provider-Auswahl zurückgesetztes
Formular direkt schließen; die historischen Basisaufnahmen bleiben auch vor
der Korrektur des initialen Formularzustands vergleichbar.
Die Browser- und Aufnahmetests sind unabhängig von der visuellen Freigabe.
Aufnahmefehler, horizontaler Überlauf und Interaktionsfehler lassen sich nicht
mit einer visuellen Freigabe umgehen.

## Sichtprüfung und Nachweis bei UI-Änderungen

- Reale Vorher-/Nachher-Aufnahmen mit gleichen Testdaten, Viewport, Sprache und Theme. Keine generierten oder retuschierten UI-Bilder als Abnahmebeleg; Lazy-Loading und Interaktionen nicht durch Ersatzinhalte ausblenden.
- Lange Seiten vollständig aufnehmen, betroffenen Bereich in Originalgröße prüfen.
- Betroffene Außenhöhen, Ausrichtung, Abstände, Trennlinien, Überlauf und SVG-Geometrie/Strichstärke messen; Symbole im tatsächlichen Text-/Tag-Kontext prüfen.
- Abnahme am endgültigen Kandidaten gemäß [Designsystem-Entwicklungsleitfaden](DESIGNSYSTEM_ENTWICKLUNG.md). Lokale Teilläufe ersetzen weder vollständigen PR-Vergleich noch Sichtabnahme. Unbeabsichtigte Änderungen korrigieren, nicht pauschal freigeben.

## Dynamischer PR-Vergleich

`Visual Comparison`: PRs nach `develop` und `main`.

| Schritt | Vertrag |
|---|---|
| `Capture base` / `Capture head` | Exakter Basis-Commit und GitHub-Merge-Kandidat, getrennte Checkouts und npm-Abhängigkeiten; parallele Matrix-Jobs |
| Browser/Harness | Playwright-Image, Chromium und Aufnahmerunner des Kandidaten für beide Stände; keine Überschreibung des Basisstands; temporäre Datenverzeichnisse |
| Artefakte | `visual-captures-base` / `visual-captures-head`: PNGs, Geometrie, SVG-Nachweise, Aufnahmebericht; 14 Tage, nur derselbe Workflow-Lauf; Wiederholung ersetzt nur eigenen Aufnahmesatz |
| Vergleich | Beide Aufnahmejobs erfolgreich, getrennte Artefakte vollständig; fehlgeschlagene Aufnahme oder fehlendes Artefakt blockiert Pflichtstatus `Visual Comparison` |
| Reproduzierbarkeit | Übereinstimmende Browser-, Zeit-, Locale-, Zeitzonen- und Rastereinstellungen; unterschiedliche Runner-Hardware möglich, keine pauschale Toleranzerhöhung |

**Dynamischer Szenarienkatalog:**
- Der gemeinsame Runner lädt pro Aufnahmeseite den Katalog aus dem tatsächlich ausgecheckten Stand (`scripts/visual-scenarios.js`). Jeder Stand liefert seine eigenen Routen, Aktionen, Bereitschaftsselektoren und Auflösungen. Stabile Screenshot-IDs verbinden vergleichbare Zustände.
- Neue oder entfallende IDs ergeben sich ausschließlich aus den vollständigen Aufnahmesätzen der beiden Stände. Keine Release-spezifischen `side`-Kennzeichnungen und keine manuelle Nachpflege. Historische `side: "head"`-Einträge zählen zum eigenen Katalog; historische `side: "base"`-Einträge waren nur für dessen damaligen Vorgänger bestimmt.
- Die erweiterten Testdaten erfordern im Kandidaten die Kategorien-API. Ein älterer Basisstand darf ausschließlich deren eindeutig identifizierten `apiEndpointNotFound`-404 zurückgeben; andere API-Fehler und ein fehlender Endpunkt im Kandidaten blockieren weiterhin.
- Ein fehlender/ungültiger Katalog und fehlgeschlagene katalogisierte Aufnahmen blockieren. Berechtigungs-, API-, Interaktions- und Renderingfehler werden niemals als neue/entfallene Screenshots umgedeutet. Der gemeinsame Runner behält die bestehenden Pflichtprüfungen, Fixtures und Rendering-Einstellungen bei.

### Rendering und Vergleich

| Parameter (frische PR-Aufnahmen) | Vertrag |
|---|---|
| `--disable-gpu-rasterization` | CPU-Rasterisierung |
| `--disable-skia-runtime-opts` | Skia-Basispfad ohne CPU-Spezialoptimierungen |
| `--force-color-profile=srgb` | sRGB |
| ANGLE/SwiftShader | Unverändert; reale WebGL-Ansichten bleiben Pflicht |
| Bericht | Raster-Argumente, Plattform, Architektur, CPU-Modell (nur Diagnose); Rasterprofil, Plattform und Architektur müssen übereinstimmen |

**Aufnahmebereich:** Bei Header-, Menü-, Overlay- und Modalaufnahmen wird die Hintergrund-/Seitengeometrie auf den tatsächlich erfassten PNG-Bereich begrenzt. Außerhalb liegende Rechtecke und die unsichtbare Fortsetzung angeschnittener Rechtecke lösen keine Freigabe aus. Die Rohmessungen bleiben in den Capture-Artefakten erhalten; Vergleichs-JSON und Freigabe-Fingerprint verwenden dieselbe begrenzte Geometrie. Dialog-/Footer-Geometrie, Bildmaße, horizontaler Überlauf, Scrollbar und vollständige Seitenaufnahmen bleiben unverändert prüfpflichtig.

**Rundungsrauschen:** Alle Ausnahmen setzen identische Bildmaße und vergleichbare Geometrie voraus. Keine pauschale Farbtoleranz.

| Klassifizierung | Zulässige Abweichung |
|---|---|
| `rendering-noise` | Max. 0,01 % einer auf 1100 px begrenzten Aufnahmefläche; unabhängig von Nachbarschaft |
| `svg-rounding-noise` | Max. 1 RGB-Stufe je Kanal, alle Differenzen in identisch nachgewiesenen SVG-Regionen; lokaler Kantenkontrast in beiden Bildern mindestens 8 RGB-Stufen |
| `edge-rounding-noise` | Max. 2 RGB-Stufen je Kanal, identische Kanalzahl und Alpha; jede achtfach verbundene Gruppe passt in 4 × 4 px, höchstens 16 Differenzpixel im zentrierten 17 × 17-px-Fenster, unveränderter Nachbar mit mindestens 8 RGB-Stufen Kontrast innerhalb von 2 px in beiden Bildern. Kein globales Pixelbudget und keine Höhenbegrenzung. |

SVG-Nachweis: Inline-Struktur, aufgelöste CSS-Eigenschaften, genaue Elementgrenzen/CSS-Kontext sowie SHA-256 geladener SVG-Dateien (auch Bild und CSS-Hintergrund). Eindeutige lokale SVG-ID-Referenzen werden semantisch normalisiert, Definitionen bleiben Teil des Nachweises. Fehlende, nicht nachweisbare oder veränderte Nachweise, externe nicht belegbare Abhängigkeiten, Canvas und WebGL sind von der SVG-Ausnahme ausgeschlossen.

Die Kantenregel akzeptiert verstreute Formularecken, keine längeren verbundenen Linien, lokal dichten Gruppen, Flächen ohne Kantenkontrast oder stärkeren Farbabweichungen. Sämtliche Rauschregeln können kleinste echte Änderungen tolerieren; sie sind keine Garantie für Pixelgleichheit.

**Freigabe:** Bild-/Geometrieänderungen außerhalb der Ausnahmen bleiben prüfpflichtig. Fehlende/unvollständige Aufnahmen blockieren; für normale Seiten müssen gemessene Dokument- und volle Bildhöhe vorliegen. Unterschiedliche Seitenhöhen bei vollständigen Seitenaufnahmen sind freigabepflichtig.

Artefakt `visual-review-<attempt>`:
- `index.html`: portabler Bericht, synchrones Scrollen langer Vorher-/Nachher-/Diff-Aufnahmen.
- Exakte PNG-Rohdifferenzen, maximale RGB-Kanalabweichung und Pixelanzahl bei 1, 2 und mehr Stufen; auch für tolerierte Abweichungen (`ignored` in `changes.json`, keine Freigabe nötig).
- Geometrieänderungen: Vorher-/Nachher-Rechtecke als JSON und Aufnahmeberichte. Neue/entfernte Szenarien: nur vorhandenes Bild.

Historische lokale Baselines: bisheriger Rasterpfad, nicht Teil des CI-Vergleichs. `test:visual:strict` optional (identische Browser-Baselines nötig); `visual:update` in CI verboten. Inkompatibler Basis-Testserver blockiert. Safari, Firefox und reale Mobilgeräte separat prüfen.

## Freigabe im Pull Request

1. PR-Kommentar von `Visual Approval Controller` mit Berichts-ID, Status und Actions-Link öffnen; ZIP aus Artifacts entpacken, `index.html` ansehen.
2. Ohne freigabepflichtige Unterschiede: `Visual Approval` automatisch erfolgreich.
3. Laufender/fehlgeschlagener Vergleich: `Visual Comparison Status` setzt alte Freigabe zurück. Kommentare wirken erst nach erfolgreichem Abschluss des aktuellen Vergleichs; dann erneute Auswertung.

Bei gewollten Abweichungen einen normalen PR-Kommentar schreiben (Beispiele
mit fiktiver Berichts-ID):

```text
/visual-approve 123456789.1 modal-edit__390__dark
/visual-approve 123456789.1 modal-edit modal-new
/visual-approve 123456789.1 all
```

Ein Szenarioname umfasst alle geänderten Breiten und Themes dieses Szenarios.
`all` gilt nur für den angegebenen Bericht. Unbekannte Selektoren verwerfen
den gesamten Befehl. Nur Benutzer mit Repository-Schreibrechten können
freigeben. Die PR-Beschreibung darf weiterhin leer bleiben.

Weitere Commits: neuer Vergleich; identische bereits freigegebene Pixel- und Geometriedifferenzen werden im selben PR wiedererkannt. Berichts-ID und Prüfsummen binden die Freigabe an den konkreten Bericht. Neue/veränderte Differenzen bleiben offen. Freigabekommentare/Bot-Berichte bis zum Merge erhalten; Änderungen/Löschungen wirken bei erneuter Auswertung. Abgelaufene Artefakte: Vergleich neu ausführen.

Ein ausschließlich aus verifizierten, unveränderlichen Release-Metadaten
bestehender automatischer Versions-PR nach `main` erhält eine automatische
visuelle Freigabe, sofern der bestehende Release-Verifizierer ihn bestätigt.
Der Vergleich selbst und alle übrigen Pflichtchecks bleiben erforderlich.

## Einmalige GitHub-Konfiguration

1. Den Workflow zunächst regulär über `develop` nach `main` übernehmen.
   Beide Controller-Workflows müssen im Standardbranch `main` vorhanden sein, weil GitHub
   `workflow_run` und `issue_comment` von dort ausführt. Die erste Einführung
   kann deshalb noch nicht durch den neuen Controller bestätigt werden.
2. Einen Folge-PR öffnen und die Workflows samt PR-Kommentar und Status prüfen.
3. Unter **Settings → Rules → Rulesets** (oder Branch protection rules) für
   `main` und gegebenenfalls `develop` die vorhandenen Prüfungen beibehalten
   und `Visual Comparison` sowie `Visual Approval` als Required status checks
   ergänzen. Als Quelle GitHub Actions auswählen, sofern verfügbar. Nicht den
   Controller-Job `review` als Pflichtcheck auswählen.
4. **Require branches to be up to date before merging** aktivieren. Wird die
   Basis nach einer Aufnahme weiterentwickelt, den PR-Branch aktualisieren;
   dies löst einen neuen Vergleich aus. Ohne diese Einstellung können alte
   Vergleiche bei einer fortgeschriebenen Basis noch als gültig erscheinen.
5. Beim automatischen Versions-PR sicherstellen, dass der vorhandene Release-
   Workflow weiterhin einen echten PR-Lauf auslösen darf. Keine Admin-Bypässe.

Der Controller benutzt ausschließlich den Standardbranch-Code und verarbeitete
JSON-Daten, keine ausführbaren PR-Artefakte. Der Vergleich läuft ohne
Schreibrechte und ohne Release-Secrets. Die Freigabe ist kein Sicherheitsnachweis
gegen vorsätzlich manipulierten PR-Code: Änderungen an Workflows, Testharness
oder Vergleichslogik müssen weiterhin im Code-Review geprüft werden.
