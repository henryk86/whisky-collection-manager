# Visuelle Tests und Freigabe

## Prüfungen

```bash
npm run test:browser        # Playwright: Navigation, Fokus, Bedienung, Scroll
npm run test:visual         # frische Aufnahmen, Überlauf, Modalinteraktion
npm run test:visual:strict  # optionaler Vergleich mit historischen Baselines
npm run visual:update       # nur lokal, für den optionalen historischen Vergleich
```

Der gemeinsame Katalog `scripts/visual-scenarios.js` definiert 169 unterschiedliche
UI-Zustände und 478 gezielt gewählte Aufnahmen je Vergleichsseite. Früher wurden
23 Zustände in 194 weitgehend kartesisch kombinierten Aufnahmen abgedeckt.
Die neue Matrix vermeidet eine pauschale Wiederholung desselben Zustands:

| Matrix | Zustände | Aufnahmen pro Zustand |
| --- | ---: | ---: |
| Primär: 390 und 1440 px, beide Themes | 54 | 4 |
| Sekundär: 390 px dunkel, 1440 px hell | 111 | 2 |
| Responsive Filter und Kopplungsheader: 320/390/768/1024/1440 px, beide Themes | 4 | 10 |

Der Katalog trennt funktional unterschiedliche Zustände von bloßen Varianten
von Datenwerten. Er umfasst folgende Gruppen:

| Gruppe | Abdeckung |
| --- | --- |
| Sammlung | Leerzustand, leeres Filterergebnis, zweite Ergebnisseite, Abfüllung mit mehreren Flaschen und Fotos, Karten und Tabelle für Abfüllungen und Flaschen, Filterzustände, Abfüllungsdetails einschließlich langer Namen, Fotos, Inventarnummern, Tags und Whiskybase-Link |
| Navigation und Menüs | Navigationsdrawer ohne Anmeldung, als Administrator und als Nutzer; gespeicherte Ansichten, Spaltenauswahl, Abfüllungs-/Flaschenaktionen, Verkostungswahl, Flight-Auswahl und unzugeordnete Flaschen |
| Analyse | Übersicht sowie Inventar, Herkunft, Profil, Finanzen, Zeitverlauf, Qualität und Versicherung |
| Einstellungen | Allgemein, Destillerien (mit Suchfilter), Tags, Datentransfer, Backups gesperrt/entsperrt, Archivliste und Jobverlauf einschließlich Fehler/Worker offline, Passwortwechsel, Nutzerverwaltung |
| Lager und Landkarte | Raumübersicht mit 3D-Vorschauen, Raumplan 2D/3D und Vollbild, gemischte Schrankfronten/Schubladen, Regale, leeres Lager, Flaschensuche, Kartenausschnitte und Abfüllungsvorschau |
| Verkostung | Gesamt- und Abfüllungsliste, Anzeige und Bearbeitung interner/externer Verkostungen, Flight geplant/in Durchführung/abgeschlossen/nicht verfügbare Flasche, Vorschlag/keine Kandidaten/gefilterter Bestand/Ähnlichkeitsfokus sowie Metadatenbearbeitung |
| Schnellerfassung | Laptop- und Smartphone-Einrichtung, QR und manueller Code, gekoppelt/unerreichbar/wartend, Warteschlange, aktive Fotoerfassung und Geräteoptionen, Uploadfehler, Bestätigungen, Scanner; globaler Header in allen drei Zuständen, lange Gerätenamen, Gegenstelle Laptop |
| Gemeinsame Zustände | Fotoeditor mit Freistellung und Maske, Mehrbild-Lightbox mit Zoom und Verschiebung, Upload-/Restore-Fortschritt, Toasts, ungespeicherte Eingaben, Feldkonflikt, Import bei geöffnetem Editor |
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
Animationen. Der neue Block mit 60 Szenarien und 174 Aufnahmen wird in einem eigenen isolierten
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
vertikale Anordnung der Geschmacksachsen. `modal-flight-expanded` öffnet sämtliche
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

Bei einer optischen Änderung zunächst dieselbe reale Ansicht im Ausgangsstand und im Kandidaten mit vergleichbaren Testdaten, Viewport, Sprache und Theme aufnehmen. Konzepte aus der echten Anwendung rendern; generierte UI-Bilder oder nachträglich retuschierte Screenshots sind kein Abnahmebeleg. Bei langen Seiten die bestehende Full-Page-Erfassung nutzen und den betroffenen Bereich auch in lesbarer Originalgröße prüfen. Lazy-Loading- und Interaktionszustände nicht durch frei erfundene Ersatzinhalte ausblenden.

Zusätzlich zur Pixelprüfung die relevanten Größen messen: tatsächliche Außenhöhen und vertikale Ausrichtung zusammengehöriger Steuerelemente, Abstände und Trennlinien, Überlauf sowie SVG-Geometrie einschließlich Strichstärke, soweit betroffen. Für Symbole die tatsächliche Einbettung in Text/Tags und ihre erkennbare Form im vorgesehenen Maßstab ansehen. Ein bestandener Screenshot- oder Bounding-Box-Test allein bedeutet nicht, dass die Darstellung dem freigegebenen Entwurf entspricht.

Geprüfte Zustände, Screenshots und offene Prüfungen müssen zum endgültigen Kandidaten gehören. Einen lokalen fokussierten Lauf als solchen ausweisen; er ersetzt den vollständigen dynamischen PR-Vergleich nicht. Die konkrete Abnahmematrix ergibt sich aus dem [Designsystem-Entwicklungsleitfaden](DESIGNSYSTEM_ENTWICKLUNG.md). Unbeabsichtigte Änderungen außerhalb des Auftrags beheben statt über eine pauschale visuelle Freigabe zu akzeptieren.

## Dynamischer PR-Vergleich

`Visual Comparison` läuft bei PRs nach `develop` und `main`. Der Workflow
checkt den exakten Basis-Commit und den von GitHub erzeugten Merge-Kandidaten
in getrennten Verzeichnissen aus. Beide Versionen erhalten ihre eigenen
npm-Abhängigkeiten. Zwei unabhängige Matrix-Jobs (`Capture base` und
`Capture head`) führen die Aufnahmen parallel auf getrennten GitHub-Runnern aus.
Beide verwenden dasselbe anhand des Merge-Kandidaten aufgelöste Playwright-Image,
dessen Chromium-Version und dessen Aufnahmerunner. Dieser startet den jeweiligen
Testserver aus dem zugehörigen Checkout mit dessen Anwendungsdateien und
Abhängigkeiten. Es werden keine Testskripte oder Anwendungsdateien im Basisstand
überschrieben. Die Testserver benutzen temporäre Datenverzeichnisse.
Jeder Job veröffentlicht ausschließlich seine eigenen PNGs, Geometrie- und
SVG-Nachweise sowie den Aufnahmebericht als `visual-captures-base` bzw.
`visual-captures-head`. Die Artefakte sind auf denselben Workflow-Lauf begrenzt;
bei einer erneuten Ausführung ersetzt nur der wiederholte Aufnahmejob sein
Artefakt. Beide Aufnahmesätze bleiben 14 Tage verfügbar. Der separate Vergleichsjob
startet erst nach erfolgreichem Abschluss beider Matrix-Jobs, lädt die beiden
Artefakte getrennt und prüft sie mit der unveränderten Vergleichslogik. Fehlende
Artefakte oder fehlgeschlagene Aufnahmejobs verhindern einen erfolgreichen
Pflichtstatus `Visual Comparison`. Die visuelle Freigabe und ihre Bindung an die
exakten PR-Revisionen bleiben unverändert. Separate Runner können trotz gleicher
Browser- und Container-Version unterschiedliche Hardware haben; die bestehenden
Rausch- und Geometrieprüfungen werden dafür nicht gelockert. Bei Änderungen der Testfixtures
und der Selektoren sind die fachlichen Zustände für beide Stände kompatibel zu
halten. Bewusst neue bzw. entfernte Szenarien können im gemeinsamen Szenariokatalog
vorübergehend mit der Eigenschaft `side: "head"` bzw. `side: "base"` beschränkt werden;
die Beschränkung ist nach Übernahme in beide Zielbranches zu entfernen bzw. das
entfallene Szenario zu löschen. Der Rollenänderungsdialog verwendet zusätzlich
`baseFeature: "auth-user-role"`: Eine absichtlich ungültige, nicht mutierende
API-Anfrage mit dem Testadministrator prüft, ob der Basisstand den Endpunkt
bereits besitzt. Nur HTTP 404 mit `api.errors.apiEndpointNotFound` schließt
seine zwei Aufnahmen im Basisstand aus; der Kandidat muss sie immer liefern.
Sobald der Endpunkt existiert, wird der Dialog auf beiden Seiten geprüft.
Analog prüft der Runner die Schnellerfassungs-API und den kompakten Header-
Statusendpunkt mit einem ungültigen Gerätetoken, ohne Daten zu ändern. Nur der
exakte Dispatcherfehler HTTP 404 mit `api.errors.apiEndpointNotFound` erlaubt
die jeweiligen fehlenden Basisaufnahmen; der Kandidat muss beide Endpunkte
und sämtliche Aufnahmen liefern.
Die bestätigte Abwesenheit steht als `unavailableBaseFeatures` im Aufnahmebericht.
Andere API-Fehler, fehlende UI-Elemente und fehlgeschlagene gemeinsame Szenarien
blockieren weiterhin und werden nicht automatisch als neu oder entfernt eingestuft.
Unvereinbare Browser-, Zeit-, Locale- oder Zeitzonen-Einstellungen schlagen fehl.
Für frische PR-Aufnahmen verwendet der gemeinsame Harness CPU-Rasterisierung
(`--disable-gpu-rasterization`), den Skia-Basispfad ohne zur Laufzeit erkannte
CPU-Spezialoptimierungen (`--disable-skia-runtime-opts`) und sRGB
(`--force-color-profile=srgb`). Die ANGLE-/SwiftShader-Konfiguration und die
Pflichtprüfung realer WebGL-Ansichten bleiben erhalten. Dies vereinheitlicht
insbesondere die Rasterisierung von SVG, Farbverläufen und Rahmen, ohne
Produktiv-CSS oder die Aufnahmeinhalte zu verändern. Die Aufnahmeberichte
enthalten Raster-Argumente, Plattform, Architektur und CPU-Modell; unterschiedliche
Rasterprofile, Plattformen oder Architekturen verhindern einen Vergleich.
Das CPU-Modell dient der Diagnose und ist kein Freigabekriterium. Historische
lokale Baselines behalten ihren bisherigen Rasterpfad.

Die Auswertung vergleicht die gemessene Geometrie und die gerenderten Pixel
mit einer konservativen Rauschtoleranz. Bei unveränderter Geometrie und
identischen Bildmaßen werden höchstens 0,01 % einer maximal 1100 px hohen
Aufnahmefläche an abweichenden Pixeln toleriert, unabhängig von ihrer
Nachbarschaft. Das allgemeine Rauschbudget wächst nicht mit der Seitenhöhe.
Größere Pixelabweichungen und Geometrieänderungen bleiben grundsätzlich freigabepflichtig. Kleine echte Änderungen
unterhalb der Toleranz können dadurch ebenfalls akzeptiert werden. Es gibt keine pauschale Farbtoleranz.
Zusätzlich kann der frische PR-Vergleich reine SVG-Rundungsabweichungen
als `svg-rounding-noise` ausweisen. Dazu müssen die Bildmaße und Geometrie
übereinstimmen und beide Aufnahmen identische SVG-Nachweise enthalten:
Inline-SVG-Struktur und aufgelöste CSS-Eigenschaften, genaue Elementgrenzen
und CSS-Kontext sowie bei geladenen SVG-Dateien deren SHA-256-Fingerabdruck.
Dies gilt auch für Flaschen-Platzhalter als Bild oder CSS-Hintergrund, nicht
nur für den Header. Eindeutige lokale SVG-ID-Referenzen werden semantisch
normalisiert, damit zufällige Testdatensatz-IDs keine falschen Unterschiede
erzeugen; die referenzierten Definitionen bleiben Teil des Nachweises.
Jeder abweichende Pixel muss in einer nachgewiesenen SVG-Region liegen,
auf beiden Bildern einen lokalen Kantenkontrast von mindestens acht
RGB-Stufen haben und sich in jedem RGB-Kanal um höchstens eine Stufe
unterscheiden. Fehlende, nicht nachweisbare oder veränderte SVG-Daten sowie
Pixel außerhalb dieser Bedingungen erlauben keine zusätzliche Ausnahme.
Die bestehende flächenbezogene Rauschgrenze und der historische strikte
Baseline-Vergleich bleiben unverändert. SVGs mit nicht belegbaren externen
Abhängigkeiten, Canvas und WebGL sind von der SVG-Ausnahme ausgeschlossen.
Für vereinzelte Rundungsabweichungen an bestehenden Kanten langer Aufnahmen
existiert zusätzlich die Klassifizierung `edge-rounding-noise`. Bei identischen
Bildmaßen, Kanalzahl und Geometrie, unverändertem Alpha-Kanal und höchstens zwei
RGB-Stufen Differenz pro Kanal entscheidet die lokale Verteilung der Differenzen,
nicht ein globales prozentuales oder absolutes Pixelbudget. Jede achtfach
zusammenhängende Pixelgruppe muss in ein 4 × 4 px großes Rechteck passen;
in einem 17 × 17 px großen Fenster um jeden abweichenden Pixel dürfen höchstens
16 abweichende Pixel einschließlich des Mittelpunkts liegen. Jeder abweichende
Pixel muss auf beiden Bildern innerhalb eines Umkreises von zwei Pixeln einen
unveränderten Nachbarpixel mit mindestens acht RGB-Stufen Kontrast besitzen.
Damit können wiederholte Rundungsabweichungen an voneinander entfernten
Formularecken unabhängig von der Anzahl der Felder und der Aufnahmelänge
akzeptiert werden. Zusammenhängende längere Linien, lokal konzentrierte
Pixelgruppen, Flächen ohne Kantenkontrast und größere Farbabweichungen
sind für diese zusätzliche Ausnahme nicht zulässig. Die allgemeine
1100-px-Rauschgrenze und der historische Baseline-Vergleich bleiben unverändert.
Auch diese eng begrenzte Heuristik kann kleinste echte Änderungen an Kanten
nicht mit Sicherheit von Rasterisierungsrauschen unterscheiden.
Tolerierte Abweichungen erscheinen mit Bildern im Bericht und unter `ignored` in
`changes.json`, blockieren die Freigabe aber nicht. Gewollte Verschiebungen
oder neue Felder dürfen nach Sichtprüfung freigegeben werden. Das Artefakt
`visual-review-<attempt>` enthält einen portablen HTML-Bericht (`index.html`), Vorher-/Nachher-/Diff-PNGs
für Abweichungen sowie die maximale RGB-Kanalabweichung und die Anzahl der
Pixel mit einer, zwei oder mehr Farbstufen Differenz. Die exakten Rohdifferenzen
bleiben auch bei tolerierten Rundungsabweichungen vollständig dokumentiert. Bei Geometrieänderungen
enthält das Artefakt zusätzlich Vorher-/Nachher-Rechtecke
als JSON sowie die Aufnahmeberichte. Neue bzw. entfernte Szenarien
haben nur das jeweils vorhandene Bild. Die Vorher-/Nachher-/Diff-Bilder langer Seiten lassen sich im HTML-Bericht
gemeinsam bis zum Seitenende scrollen. Für normale Seiten sind in beiden frischen
Aufnahmesätzen die gemessene Dokumenthöhe und die vollständige Bildhöhe erforderlich.
Fehlende oder unvollständige Aufnahmen blockieren den Vergleich; unterschiedliche
tatsächliche Seitenhöhen bleiben freigabepflichtig. Safari, Firefox und echte Mobilgeräte benötigen
gesonderte Prüfungen.

Die lokalen historischen Referenzen sind nicht Bestandteil dieses CI-Vergleichs.
Auch für ältere Basisstände wird der aktuelle Aufnahmerunner verwendet. Ist der
Testserver des Basisstands nicht kompatibel, schlägt der Vergleich ausdrücklich
fehl. `visual:update` ist in CI verboten. `test:visual:strict` benötigt weiterhin identische historische
Browser-Baselines, ist aber kein Pflichtcheck.

## Freigabe im Pull Request

Der Controller `Visual Approval Controller` veröffentlicht einen PR-Kommentar
mit Berichts-ID, Status je Screenshot und Link zum Actions-Lauf. Das ZIP aus
Artifacts herunterladen, entpacken und `index.html` öffnen. Ohne Abweichungen
wird `Visual Approval` automatisch erfolgreich.

Die Freigabeauswertung startet erst nach einem erfolgreichen, abgeschlossenen
`Visual Comparison`. Der separate Workflow `Visual Comparison Status` setzt
eine alte Freigabe bei einem laufenden oder fehlgeschlagenen Vergleich zurück.
Freigabekommentare während eines laufenden Vergleichs können keine Freigabe
erteilen; der erfolgreiche Abschluss wertet die Kommentare erneut aus.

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

Weitere Commits erfordern einen neuen Vergleich. Bereits freigegebene identische
Vorher-/Nachher-Pixel und Geometrien werden innerhalb desselben PR wiedererkannt;
neue oder veränderte Abweichungen bleiben offen. Berichts-ID und Prüfsummen
verhindern die pauschale Freigabe eines neueren Berichts durch einen alten
Kommentar. Freigabekommentare und Bot-Berichte bis zum Merge nicht löschen.
Bearbeitete bzw. gelöschte Freigabekommentare werden bei erneuter Auswertung
berücksichtigt. Nach Ablauf der Artefakte den Vergleich erneut ausführen.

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
