# Teststrategie

## Welche Prüfung beweist was?

| Befehl / Umgebung | Prüfumfang |
|---|---|
| `npm run check` | JS-Syntax, Imports, Modulgrenzen, Übersetzungen, Dokumentationslinks und Deploymentkonfiguration |
| `npm test` | Unit- und Integrationstests für Fachregeln, Persistenz, API, Backup, Migration, Negativfälle (ohne Browser) |
| `npm run test:browser` | Playwright/Chromium: isolierte Komponenten, native DOM-Assertions, Navigation, Formularbedienung, Modals, Fokus, responsive Geometrie, Sprachen, Scroll |
| `npm run test:visual` | 478 gezielte Aufnahmen aus 169 UI-Zuständen: Überlauf und Modalinteraktion; PR-CI vergleicht frische Geometrie und Pixel |
| GitHub Actions | Vollständige PR-Prüfungen; vollständige Push-Prüfungen für `develop`, sofern kein passender Release-PR existiert |

UI-Assertions liegen unter `tests/browser/` und verwenden den produktiven DOM-Renderer in Chromium. Sie prüfen native DOM-Eigenschaften, nicht serialisiertes HTML. Reine Fachlogik-, Controller- und ViewModel-Tests unter `tests/unit/` laufen ohne Chromium. Chromium muss erst vor `npm run test:browser` installiert sein. Ein bestandener Unit-Test ersetzt keinen Browserlauf; Screenshots ersetzen keine Interaktionsprüfung. Der eingeschränkte Modus `WHISKY_BROWSER_DOM_ONLY=true` prüft kein echtes Vorwärts-/Rückwärts-/Neuladen im HTTP-Browser. Die funktionalen Tests für Zoom, Pan und Pointer-Abbrüche im Bildmodal werden auch in WebKit und gezielt in Firefox ausgeführt. Native Mehrfinger-Eingaben werden mit Chromium-CDP geprüft. Reale Mobilgeräte, Safari, Screenreader, WebGL/GPU und Dauerbetrieb benötigen getrennte Abnahmen.

**Testgrundsatz:** Verhalten, API-Ausgaben und DOM messen; keine Unit-Tests, die nur konkrete CSS-/JS-Quelltextzeilen erwarten. Ein fehlgeschlagener Verhaltenstest darf nicht durch das bloße Entfernen seiner Assertion „behoben“ werden.

## Listener-Lebenszyklus

Die AST-basierte View-Prüfung in `scripts/check.js` erfasst direkte und optionale Listener-Referenzen, berechnete literale Schlüssel (auch Template-Literale ohne Ausdrücke), sichtbare lokale `const`-Schlüssel mit direktem String-Initialisierer sowie Referenzen über Memberzugriff und Destrukturierung. Lokale Überschattung wird berücksichtigt. Zusammengesetzte Ausdrücke, mutable Schlüssel, importierte Konstanten und allgemeine Datenflussanalyse werden nicht ausgewertet. Die Prüfung ist eine statische Architekturregel, kein Beweis gegen sämtliche Listener-Lecks; Browser- und Dauerlauftests ergänzen sie.

## Persistenz- und Migrationstests

Startup-Migrationen verwenden den echten Neustart des isolierten Testservers (`ctx.restart(prepare)`). Legacy-Dateien und Transaktionsjournale werden erst nach dem vollständigen Beenden des vorherigen Prozesses vorbereitet; der neue Prozess übernimmt dasselbe Datenverzeichnis und meldet seine eigene HTTP-Bereitschaft. Anschließende API-Prüfungen verwenden seine aktuelle Adresse. Synchrone ZIP-Prüfungen zwischen HTTP-Aufrufen erfolgen ebenfalls im gestoppten Zustand, damit keine ungenutzten HTTP-Verbindungen während der blockierenden Arbeit bestehen bleiben. Keine pauschalen Wiederholungen fehlgeschlagener HTTP-Mutationen.

`tests/unit/backup-zip64.test.js` prüft ZIP64-Verzeichniseinträge und widersprüchliche Offsets. Der Test mit einem echten 4-GiB-Eintrag ist optional (`WCM_TEST_LARGE_BACKUP=1 node --test tests/unit/backup-zip64.test.js`, in PowerShell vorher `$env:WCM_TEST_LARGE_BACKUP = "1"` setzen). Er benötigt ausreichend temporären Speicherplatz und Zeit. Ein übersprungener Großtest ist kein Nachweis einer erfolgreichen Sicherung und Wiederherstellung großer realer Bestände.

## Asynchrone UI-Tests

`session().open()` wartet auf den dargestellten initialen Seiteninhalt statt nur auf den Seitenheader. Ein Klick, ein History-Wechsel oder ein abgeschlossener HTTP-Request allein garantiert danach nicht, dass die Zielansicht gerendert wurde. Vor direkten DOM-Abfragen, Mengen-, Sichtbarkeits- und Geometrie-Assertions auf den fachlich eindeutigen Zielzustand warten (zum Beispiel den individuellen Verkostungseditor, das aktive Navigationsziel oder die konkrete Flasche). Die vorherige Seite kann während der Navigation weiterhin sichtbar sein (`main[inert]`); insbesondere bei gemeinsam genutzten CSS-Klassen sowohl auf die konkrete Zielansicht als auch auf den abgeschlossenen Seitenwechsel warten. Auch Negativprüfungen erst nach einem positiven Nachweis der Zielansicht durchführen. Warteprädikate dürfen bei fehlenden Elementen weder werfen noch vorzeitig erfolgreich sein. Keine pauschalen Wartezeiten oder globalen Wartebedingungen nach jedem Klick; Tests für laufende Anfragen, Ladezustände und doppelte Aktionen müssen diese Zwischenzustände weiterhin beobachten können.

## Bearbeitungs- und Navigationsverträge

`tests/unit/edit-guard.test.js` prüft unveränderte und zurückgesetzte Entwürfe, Abbruch, Speicherfehler und gemeinsam genutzte Speicheroperationen. `tests/browser/edit-guard.test.js` prüft den realen Formular- und Verkostungseditor einschließlich expliziter Speicherung, Datum-/Titel-Historie, Fehlern und Navigation. Bei weiteren Editoren die tatsächlichen Ausstiegspfade (Abbrechen, X, Escape, Hintergrund, Wechsel des Datensatzes und Route) sowie die Aufbewahrung verschachtelter Entwürfe abdecken. DOM-only-Prüfungen ersetzen keine reale Browser-History- oder Mehrgeräteabnahme.

## Lebenszyklus abgefangener Browser-Anfragen

Im DOM-only-Modus übernimmt eine einzige HTTP-Umleitung pro Browser-Kontext die Weiterleitung zum isolierten Testserver; seitenspezifische Playwright-Overrides haben Vorrang. Wiederholte Aufrufe von `open()` registrieren keine weiteren Weiterleitungshandler. Beim Sitzungsabbau wird die Annahme neuer Weiterleitungen beendet, laufende Antwortvorbereitungen werden über `AbortSignal` abgebrochen, bereits begonnene Route-Operationen werden vollständig abgewartet. Erst nach dem Wechsel auf ein leeres Dokument werden seitenspezifische Overrides entfernt. Der Kontext-Handler bleibt bis zum Schließen des Kontexts installiert; der Testserver wird erst nach Abschluss aller Weiterleitungen beendet. Der Lifecycle gilt auch für isolierte DOM-Komponenten-Fixtures. Jede Anfrage erhält höchstens eine abschließende Route-Operation. Unerwartete Transport-, Datei- und Playwright-Fehler werden dem Test-Runner gemeldet, auch wenn fachliche Assertions bereits bestanden wurden. Kein globales Ignorieren von Route-Exceptions. Normale HTTP-Sitzungen ohne Overrides bleiben ohne Weiterleitungsinterceptor; sie behalten ihr natives Cache-Verhalten.

`tests/browser/route-lifecycle.test.js` sichert insbesondere abgebrochene und verspätete Antworten, bereits laufende Route-Operationen, sichtbare Fehler und den Abbau bei einer unvollständigen HTTP-Antwort und einem verzögerten Fallback im echten Browser ab.

## Performance-Regressionen

`tests/browser/performance-startup.test.js` prüft mit isolierten Browser-Kontexten bei 390 px Breite den tatsächlichen Ressourcenbedarf beim Direktaufruf. Verbindliche Budgets für JavaScript- und Template-Anfragen sowie eine API-Allowlist pro Route verhindern das versehentliche Vorladen nicht benötigter Ressourcen. Die Build-Kennung wird aus den Pfaden entfernt, damit die Prüfung auch für inhaltsadressierte Ressourcen greift. Der Detailtest prüft zusätzlich, dass die Lagerabfrage die Anzeige nicht blockiert und Formulare ihre weiteren Daten erst beim Öffnen laden. Die Tests laufen automatisch mit `npm run test:browser` im Chromium-Job des Checks-Workflows. Parallel führt der WebKit-Job dieselben Performance-Verträge aus (`WHISKY_BROWSER_ENGINE=webkit node --test tests/browser/performance-startup.test.js`). Das ist eine Engine-Prüfung, keine Abnahme auf einem iPhone.

Die Anfragebudgets werden durch routenspezifische Byte-Obergrenzen für dekodierte JavaScript-, Template- und API-Antworten ergänzt. Gemeinsame Grenzen gelten für Übersetzungen (400.000 Byte), CSS (340.000 Byte) und WASM/ONNX (0 Byte beim Start der geprüften Routen). Die Messung liest tatsächliche Antwortkörper; sie entspricht nicht der komprimierten Netzwerkübertragung. Im nativen HTTP-Browser wird zusätzlich die Übertragung versionierter statischer Ressourcen mit Resource Timing begrenzt. Ein separater Cache-Test prüft eine erneute Navigation mit warmem Cache anhand der tatsächlich am Testserver eingegangenen Build-Anfragen (höchstens 10 % der kalten HTTP-Antwortkörper, Status 200 oder 304, unveränderte Build-Kennung und Ressourcenpfade). Der Test hängt nicht von Resource-Timing-Einträgen für Cache-Treffer ab. Explizites Neuladen wird als Diagnose protokolliert, weil Engines dabei unterschiedlich revalidieren. Der DOM-only-Modus kann diese HTTP-Cache-Verträge nicht prüfen.

Der Skalierungstest importiert isolierte Bestände mit 10, 100, 600 und 3000 Flaschen über die öffentliche API. Der Direktaufruf derselben einzelnen Abfüllung muss in allen Fällen ohne vollständige Sammlung oder Lagerverwaltung auskommen und insgesamt unter 4000 Byte API-Antworten bleiben. Die Tests messen keine Server-Laufzeitgrenze. Chromium protokolliert zusätzlich Skript- und Task-Zeit über CDP, ohne absolute Zeitgrenzen wegen unterschiedlicher Hardware und Runner-Last. Fotodaten, echte Mobilgeräte und langfristige CPU-/Speicherbelastung erfordern weiterhin getrennte Messungen.

## Ressourcen- und Cache-Lebenszyklen

`tests/unit/resource-lifecycle.test.js` steuert HTTP-Antworten deterministisch: parallele GETs, verspätete Antworten nach einer Mutation oder einem Sitzungswechsel, A-B-A-Routenwechsel, konkurrierende Einstellungen-/Kartenprojektionen während einer Mutation und exakte Aktionsabhängigkeiten. `tests/unit/derived-caches.test.js` prüft persistente Derivate, Quoten und unveränderliche Build-Bytes. `tests/integration/performance-resources.test.js` prüft zusätzlich die reale WebP-Auslieferung, die Build-Kennung und die Nicht-Erreichbarkeit der privaten Cache-Dateien. Die Tests decken zusätzlich widersprüchliche Serverrevisionen, verspätete Antworten trotz Abbruch, eine suspendierte Authentifizierungsansicht und bedingte konkurrierende PATCH-Anfragen ab. `tests/browser/resource-consistency.test.js` prüft erhaltene Konfliktentwürfe und die Authentifizierungsansicht. `tests/integration/resource-consistency.test.js` prüft revisionsübergreifende GETs, HTTP 304, atomare Schreibkonflikte in den zusätzlichen Fachobjekten und unabhängige Fotoänderungen. `tests/unit/edit-conflict-fields.test.js` prüft die Drei-Wege-Zusammenführung und referenzbasierte Bildvorbereitung. Browserprüfungen prüfen die explizite Feldentscheidung vor erneuter Speicherung sowie erfolgreiche Bildwiederholung und statischen Endzustand. Cache-Tests prüfen die Wiederverwendung des persistenten Quellindexes ohne Original-I/O, die Begrenzung der Hintergrundbefüllung, die Manifest-Wiederverwendung und die Neuerfassung veränderter Dateien vor HTTP-Bereitschaft. `tests/unit/photo-work-queue.test.js` prüft reservierte Vorschaukapazität, Deduplizierung, Priorität und Freigabe fehlgeschlagener Jobs. Der Bildkonverter wird im Docker-Build auf seine WebP-Funktion geprüft.

## Geräteübergreifende Schnellerfassung

| Testdatei | Abgesicherter Vertrag |
|---|---|
| `tests/integration/quick-capture.test.js` | Code-Kopplungs-API, Rollen- und Kontogrenzen, geordnete konkrete Flaschen-IDs, Fotos, Abschluss, Entkopplung, Neustart und ungültige Zugangsdaten |
| `tests/unit/quick-capture-cache.test.js` | Wiederverwendung unveränderter Sitzungsdaten und gefilterter Warteschlange; Invalidierung nach Löschen, Wiederherstellen eines früheren Sammlungsstands, Dateiersetzung und Ablauf; keine Veröffentlichung fehlgeschlagener Sitzungsmutationen |
| `tests/unit/quick-capture-polling.test.js` | Geräte-Heartbeats prüfen Login und Kontozuordnung, erneuern aber weder Inaktivitätsfrist noch absolute Login-Dauer; explizite Mutationen erneuern die Inaktivitätsfrist |
| `tests/browser/quick-capture.test.js` | QR-Erzeugung und Dekodierung, Rollenwahl, Gerätename, automatische Übergabe der physischen Flasche, Original-Upload, Abschluss und erneute Kopplung |
| `tests/browser/quick-capture-header.test.js` | Globaler Status beider Geräte, Navigation, Kopplung und Entkopplung, beide Themes, acht Breiten von 320 bis 1440 px, 44-px-Bedienflächen, kein horizontaler Überlauf, nur ein Statuszyklus je Tab, Projektionswechsel, Request-Timeout und Wiederaufnahme nach einem Fehler |

Die Unit- und Integrationstests sind Teil von `npm test`, die Browserprüfungen von `npm run test:browser`. Die Browser-Tests verwenden getrennte Browser-Kontexte und teilweise simulierte Geräteinformationen und Netzwerkfehler. Für die praktische Abnahme weiterhin Kamera, Netzwerkwechsel, Hintergrund-/Sperrbildschirm, Sitzungsablauf und längere Foto-Serien mit echten Mobilgeräten prüfen.

## Browser-Testumgebung in CI

`check.yml` führt die vollständige Pflichtprüfung bei PRs nach `develop` und `main` sowie bei manueller Ausführung aus. `develop-checks.yml` prüft bei jedem Push auf `develop` die Commit-Nachrichten und ruft dieselbe Testsuite nur dann auf, wenn kein offener, konfliktfrei mergebarer Release-PR mit identischem Head-Commit sicher festgestellt werden kann. Die PR-Prüfung des Merge-Kandidaten bleibt stets erforderlich; bei API-Fehlern, unklarer Mergefähigkeit oder abweichender Revision läuft die vollständige Push-Prüfung als Rückfall. Der visuelle PR-Vergleich, die erweiterte Qualitätssicherung und die Release-Prüfungen bleiben davon unabhängig.

Die Chromium-, WebKit- und Firefox-Jobs, der visuelle PR-Vergleich und die Release-Browserprüfung verwenden das offizielle Playwright-Image `mcr.microsoft.com/playwright:v<VERSION>-noble` mit vorinstallierten Browsern und Systembibliotheken. Der wiederverwendbare Workflow `playwright-image.yml` ermittelt die genaue Version aus `package-lock.json` und prüft sie gegen die fest deklarierte `playwright-core`-Version in `package.json` des jeweiligen Test-Commits. Dependabot-Updates wechseln damit automatisch das Image. `npm ci` installiert weiterhin die Projektabhängigkeiten; ein separater Browser- oder Systembibliotheks-Download ist nicht erforderlich. Alle Container-Tests verwenden Node.js 26 und `--ipc=host` für Chromium. Der Firefox-Testschritt setzt `HOME=/root`, damit Firefox unter dem Root-Benutzer des offiziellen Playwright-Containers nicht das von GitHub Actions eingehängte, fremde Home-Verzeichnis verwendet. Der erforderliche Status `test` meldet nur Erfolg, wenn die allgemeinen Prüfungen, alle drei Browser-Jobs und die native Windows-Persistenzprüfung erfolgreich sind. Fehler, übersprungene oder abgebrochene erforderliche Jobs verhindern Erfolg. Der Status `Visual Comparison` erfordert auch bei fehlgeschlagener Image-Auflösung einen erfolgreichen Vergleich. Die Windows-Persistenzprüfung läuft weiterhin nativ. Der Release-Browserjob benötigt nur Lesezugriff; Tag-Erzeugung und Veröffentlichung bleiben außerhalb des Testcontainers.

## Visueller PR-Vergleich

Die PR-CI vergleicht frische Aufnahmen des tatsächlichen Zielbranch-Commits und des Merge-Kandidaten mit derselben Chromium-Version. Überlauf, Aufnahmefehler und Interaktionsfehler blockieren unabhängig von der Freigabe. Bild- und Geometrieänderungen werden gezielt im PR freigegeben. Details: [Visuelle Tests](DESIGNSYSTEM_VISUELLE_TESTS.md).

## Ablauf für Änderungen

1. Betroffene Daten-, GUI-, API-, Deployment- und Dokumentationsverträge ermitteln. Bei Fehlern den unveränderten Ausgangsstand als Vergleich verwenden und den erwarteten Vertrag festhalten.
2. Gezielt einen Verhaltenstest ergänzen oder einen vorhandenen Test nutzen, der den Fehler tatsächlich erkennt. Soweit reproduzierbar denselben Test vor und nach dem Fix ausführen. Fehler nicht durch eine bloße Prüfung des neuen Implementierungsdetails oder durch künstliche Sollwerte kaschieren.
3. Die zutreffenden Formatter ausführen, anschließend `npm run check` und `npm test`; bei UI zusätzlich Browser- und bei Layout visuelle Regression. Reine Dokumentationsänderungen benötigen die statische Prüfung und betroffene Dokumentations-/Release-Tests, nicht lokal die erneute Abnahme einer unveränderten UI. Die CI-Pflichtprüfungen bleiben davon unberührt.
4. Im gesamten PR nur tatsächlich betroffene aktuelle Dokumentation aktualisieren; keine manuellen Release-Einträge. Den endgültigen Diff und die tatsächlich ausgelieferten Dateien gegen die Basis prüfen. Wurde nach einem Test noch Code oder ein Test geändert, die davon betroffenen Prüfungen am finalen Stand wiederholen.
5. Ergebnisse in der Abgabe eindeutig ausweisen: Basis und Kandidat, Werkzeug-/Browser-Versionen, Befehle, bestanden/fehlgeschlagen/übersprungen/nicht ausgeführt, Anzahl der Tests und relevante Fehlermeldungen, soweit verfügbar. Teilläufe, Ersatzwerkzeuge und DOM-only-Modus ausdrücklich kennzeichnen; nicht als vollständige CI ausgeben. Die PR-Beschreibung darf leer bleiben; CI-Ergebnisse nicht mit manueller Hardwarefreigabe verwechseln. Keine release-generierten Teststatus-Angaben für lokale Teilläufe überschreiben.

### Fehlgeschlagene Prüfungen richtig behandeln

| Art der Abweichung | Vorgehen |
|---|---|
| Fachlicher Fehler oder UI-Regression | Tatsächliches Verhalten mit dem bestehenden Vertrag vergleichen; Ursache im zuständigen Modul korrigieren und die beobachtbare Wirkung testen. |
| Falscher Test | Beabsichtigten Vertrag und fehlerhafte Annahme der Assertion nachweisen; Test korrigieren, ohne die fachliche Absicherung zu verlieren. |
| Startup-Budget oder Cache-Vertrag | Tatsächlich geladene Ressourcen und Importgraph analysieren; unnötige Abhängigkeiten bedarfsgerecht laden. Budget/Allowlist nicht allein zur Herstellung eines grünen Laufs erhöhen. Eine fachlich unvermeidbare Budgetänderung gesondert begründen und freigeben lassen. |
| Browserstart, Runner oder Betriebssystem | Konkrete Fehlermeldung, gepinnte Versionen, Rechte und Laufzeitumgebung prüfen. Die Umgebung gezielt korrigieren; nicht als Ausweg Browser-Jobs, Testfälle, Pflichtchecks oder Sicherheitsmechanismen deaktivieren. |
| Fehlende Abhängigkeit/Hardware, Zeitlimit oder übersprungener Test | Nicht als bestanden melden. Ursache und betroffenen Umfang benennen; verfügbare Teilprüfungen ausführen, ihre Aussagegrenze offenlegen. Kein pauschales Ignorieren von Fehlern. |

Neue Tests sollen vorhandene Abdeckung sinnvoll erweitern statt große redundante Matrizen anzulegen. Messungen an tatsächlichen DOM-Boxen, Bildpositionen und Ressourcen sind gegenüber bloßen Text-, Klassen- oder CSS-Quellprüfungen vorzuziehen. Tests belegen konkrete Verträge, keine allgemeine Fehlerfreiheit; für eine Projektbewertung gelten die Evidenzregeln im [Bewertungsmaßstab](BEWERTUNGSMASSSTAB.md).

Für Laufzeitmessungen auf dem Raspberry Pi getrennte Testdaten und wiederholte GET-/ETag-Anfragen benutzen; Schreibtests niemals unbeabsichtigt gegen erhaltenswerte Daten ausführen.


## Erweiterte Qualitätssicherung

| Prüfung | Start | Umfang |
| --- | --- | --- |
| Mehrgeräte-/Mehrbenutzerkonflikte | `npm test`, `npm run test:browser` | Unabhängige authentifizierte API-Sitzungen und zwei getrennte Browser-Kontexte; veraltete Löschbestätigungen, konkurrierende Einzel-/Sammelzuordnungen, Zielbelegung, Entwurfserhalt und Logout-Isolation. Im lokalen DOM-only-Modus werden die UI-Rennen ohne Anmeldung ausgeführt. |
| Funktionale WebKit-Suite | `npm run test:browser:webkit` | Elf explizite funktionale Testdateien zusätzlich zu den Performance-Verträgen; Bestandteil des Pflichtstatus `test`. Native Engine, keine Chromium-Ersatzprüfung. |
| Gezielte Firefox-Regression | `WHISKY_BROWSER_ENGINE=firefox node --test tests/browser/photo-viewer-zoom.test.js` | Native Mausgesten, Zoom, Pan-Grenzen, Galerie und Abbrüche; Bestandteil des Pflichtstatus `test`. |
| Automatisierte Barrierefreiheit | `npm run test:a11y` | axe-core 4.10.3, WCAG 2.x A/AA-Regeln, sechs Ansichten/Dialoge × zwei Themes × zwei Viewportbreiten. Alle Verstöße führen zum Fehler, `incomplete` bleibt im Bericht für manuelle Prüfung. |
| Dauerlauf | `npm run test:soak` | 100 Navigations-, Editor- und Schreibzyklen; erzwungene GC vor Stichproben, Server-Heap/External/RSS sowie Browser-Heap, DOM-Knoten, Dokumente und Listener. `WCM_SOAK_CYCLES` erlaubt 20–1000 Zyklen. Anfangsgrenzen sind grobe Regressionsbudgets, kein Nachweis der Abwesenheit sämtlicher Lecks. |
| Generative Konsistenzprüfung | `npm test` | Reproduzierbare Seeds; Delta-Roundtrips, Validatorinvarianten, generierte Schreibfehler und Recovery aller Teildateien, Lagerzuordnungen gegen ein unabhängiges Modell mit Neustart. |
| Gezieltes Mutation Testing | `npm run test:mutation` | Neun explizite Fehleroperatoren in einer temporären Kopie, zuerst grüne Referenztests. Nur nachgewiesene Assertion-Fehler gelten als erkannt; überlebende Mutationen und Infrastrukturfehler führen zum Fehler. Kein globaler Mutationsscore. |

Der Workflow `quality.yml` startet die Barrierefreiheitsprüfung bei PRs, zusätzlich alle erweiterten Analysen wöchentlich und manuell. Er ist getrennt vom bisherigen Pflichtstatus `test`. axe-core wird isoliert und in fester Version installiert; lokal kann der absolute Pfad zur Datei `axe.min.js` über `WCM_AXE_CORE_PATH` angegeben werden (alternativ ein separat installiertes axe-core). Die JSON-Berichte unter `test-artifacts/` werden auch bei Fehlern hochgeladen. Die Browser-Jobs nutzen dasselbe aus der Lockdatei bestimmte Playwright-Image wie die Pflichtprüfungen. WebKit am Desktop ersetzt keine Safari-Abnahme auf einem physischen iPhone; automatisierte WCAG-Regeln ersetzen keine manuelle Prüfung mit Tastatur und Screenreader.

Der visuelle Abdeckungsvertrag prüft jede Hauptseite aus der tatsächlichen Navigation sowie die expliziten fachlich verschiedenen UI-Zustände. Die erweiterte visuelle Testfixture umfasst Schnellerfassung und Kopplungsheader, Flight-Ergebnisse und Durchführung, Foto-/Masken-/Mehrbildzustände, Backup- und Restore-Dialoge, gemischte Lagerfronten und gemeinsame Fortschritts- und Konfliktdialoge. Verwendet werden isolierte Datenbestände und gezielt kontrollierte API-Antworten; native Betriebssystemdialoge und externe Dienste bleiben funktionalen Tests bzw. der praktischen Abnahme vorbehalten. Siehe [Visuelle Tests und Freigabe](DESIGNSYSTEM_VISUELLE_TESTS.md).
