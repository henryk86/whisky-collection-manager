# Teststrategie

## Welche Prüfung beweist was?

| Befehl / Umgebung | Prüfumfang |
|---|---|
| `npm run check` | JS-Syntax, Imports, Modulgrenzen, Übersetzungen, Dokumentationslinks und Deploymentkonfiguration |
| `npm test` | Unit- und Integrationstests für Fachregeln, Persistenz, API, Backup, Migration, Negativfälle (ohne Browser) |
| `npm run test:browser` | Playwright/Chromium: isolierte Komponenten, native DOM-Assertions, Navigation, Formularbedienung, Modals, Fokus, responsive Geometrie, Sprachen, Scroll |
| `npm run test:visual` | 514 gezielte Aufnahmen aus 185 UI-Zuständen: Überlauf und Modalinteraktion; PR-CI vergleicht frische Geometrie und Pixel |
| GitHub Actions | Vollständige PR-Prüfungen; vollständige Push-Prüfungen für `develop`, sofern kein passender Release-PR existiert |

UI-Assertions liegen unter `tests/browser/` und verwenden den produktiven DOM-Renderer in Chromium. Sie prüfen native DOM-Eigenschaften, nicht serialisiertes HTML. Reine Fachlogik-, Controller- und ViewModel-Tests unter `tests/unit/` laufen ohne Chromium. Chromium muss erst vor `npm run test:browser` installiert sein. Ein bestandener Unit-Test ersetzt keinen Browserlauf; Screenshots ersetzen keine Interaktionsprüfung. Der eingeschränkte Modus `WHISKY_BROWSER_DOM_ONLY=true` prüft kein echtes Vorwärts-/Rückwärts-/Neuladen im HTTP-Browser. Die funktionalen Tests für Zoom, Pan und Pointer-Abbrüche im Bildmodal werden auch in WebKit und gezielt in Firefox ausgeführt. Native Mehrfinger-Eingaben werden mit Chromium-CDP geprüft. Reale Mobilgeräte, Safari, Screenreader, WebGL/GPU und Dauerbetrieb benötigen getrennte Abnahmen.

**Testgrundsatz:** Verhalten, API-Ausgaben und DOM messen; keine Unit-Tests, die nur konkrete CSS-/JS-Quelltextzeilen erwarten. Ein fehlgeschlagener Verhaltenstest darf nicht durch das bloße Entfernen seiner Assertion „behoben“ werden.

## Listener-Lebenszyklus

Die AST-basierte View-Prüfung in `scripts/check.js` erfasst direkte und optionale Listener-Referenzen, berechnete literale Schlüssel (auch Template-Literale ohne Ausdrücke), sichtbare lokale `const`-Schlüssel mit direktem String-Initialisierer sowie Referenzen über Memberzugriff und Destrukturierung. Lokale Überschattung wird berücksichtigt. Zusammengesetzte Ausdrücke, mutable Schlüssel, importierte Konstanten und allgemeine Datenflussanalyse werden nicht ausgewertet. Die Prüfung ist eine statische Architekturregel, kein Beweis gegen sämtliche Listener-Lecks; Browser- und Dauerlauftests ergänzen sie. Die editierbare Händler-Combobox verwendet einen einzelnen dokumentweiten `pointerdown`-Listener pro Dokument, der ausschließlich aktuell gemountete Comboboxen abfragt und keine entfernten Formulare festhält. `tests/browser/merchant-suggestions-lifecycle.test.js` sichert diesen Vertrag über jeweils 20 Dialog- und Schnellerfassungs-Formularwechsel mit Chromium-Listenerzählung ab; `npm run test:soak` prüft zusätzlich den längeren Speicher- und DOM-Lebenszyklus ohne gelockerte Budgets.

## Persistenz- und Migrationstests

`tests/unit/collection-save.test.js` vergleicht das Delta einer Alkoholgehaltsänderung bei 580 Flaschen sowie gemischter Änderungen mit der vollständigen Antwortprojektion. Der Test prüft die Anzahl der Prüfsummenberechnungen und Serialisierungen ohne hardwareabhängige Zeitgrenzen sowie Validierungsfehler, Dateiaustausch und erneutes Speichern nach einem Schreibfehler.

`tests/unit/metadata-save.test.js` prüft für Abfüllungen und physische Flaschen, dass der Store beim Bearbeiten ohne tiefe Kopie der gesamten Sammlung auskommt. Die Tests decken isolierte Eingaben, Antworten und Deltas, Tag-Schreibweisen, Fotoverweise, Inventarnummern, Schreibfehler, konkurrierende Bearbeitungen und das erneute Laden vom Datenträger ab.

Startup-Migrationen verwenden den echten Neustart des isolierten Testservers (`ctx.restart(prepare)`). Legacy-Dateien und Transaktionsjournale werden erst nach dem vollständigen Beenden des vorherigen Prozesses vorbereitet; der neue Prozess übernimmt dasselbe Datenverzeichnis und meldet seine eigene HTTP-Bereitschaft. Anschließende API-Prüfungen verwenden seine aktuelle Adresse. Synchrone ZIP-Prüfungen zwischen HTTP-Aufrufen erfolgen ebenfalls im gestoppten Zustand, damit keine ungenutzten HTTP-Verbindungen während der blockierenden Arbeit bestehen bleiben. Keine pauschalen Wiederholungen fehlgeschlagener HTTP-Mutationen.

`tests/unit/backup-zip64.test.js` prüft ZIP64-Verzeichniseinträge und widersprüchliche Offsets. Der Test mit einem echten 4-GiB-Eintrag ist optional (`WCM_TEST_LARGE_BACKUP=1 node --test tests/unit/backup-zip64.test.js`, in PowerShell vorher `$env:WCM_TEST_LARGE_BACKUP = "1"` setzen). Er benötigt ausreichend temporären Speicherplatz und Zeit. Ein übersprungener Großtest ist kein Nachweis einer erfolgreichen Sicherung und Wiederherstellung großer realer Bestände.

## Asynchrone UI-Tests

- `session().open()`: initialer gerenderter Inhalt, nicht nur Header.
- Nach Klick/History/HTTP-Abschluss auf fachlich eindeutigen Zielzustand und abgeschlossenen Seitenwechsel warten; bisherige Seite kann als `main[inert]` sichtbar sein. Negativassertion erst nach positivem Nachweis des Ziels.
- Warteprädikate dürfen bei fehlenden Elementen nicht werfen oder vorzeitig bestehen. Keine pauschalen Wartezeiten/globalen Klick-Waits; laufende Anfragen, Ladezustände und doppelte Aktionen müssen prüfbar bleiben.

## Bearbeitungs- und Navigationsverträge

`tests/unit/edit-guard.test.js` prüft unveränderte und zurückgesetzte Entwürfe, Abbruch, Speicherfehler und gemeinsam genutzte Speicheroperationen. `tests/browser/edit-guard.test.js` prüft den realen Formular- und Verkostungseditor einschließlich expliziter Speicherung, Datum-/Titel-Historie, Fehlern und Navigation. `tests/browser/quick-capture-profile-guard.test.js` sichert den Erfassungsprofil-Editor einschließlich struktureller Entwürfe, Abbruch, Verwerfen, erfolgsabhängigem Speichern sowie Konflikten nach Änderungen und Löschung durch einen zweiten HTTP-Client ab. `tests/integration/capture-profiles.test.js` prüft zusätzlich den starken Konto-Validator, Header-/Legacy-Verträge und die Nichtmutation bei Konflikten; `tests/unit/capture-profile-merge.test.js` prüft disjunkte Feldoptionen und überlappende Änderungen. Bei weiteren Editoren die tatsächlichen Ausstiegspfade (Abbrechen, X, Escape, Hintergrund, Wechsel des Datensatzes und Route) sowie die Aufbewahrung verschachtelter Entwürfe abdecken. DOM-only-Prüfungen ersetzen keine reale Browser-History- oder Mehrgeräteabnahme.

## Lebenszyklus abgefangener Browser-Anfragen

**DOM-only-Weiterleitung:** Ein HTTP-Interceptor pro Browser-Kontext, keine zusätzlichen Handler bei `open()`. Seitenspezifische Overrides haben Vorrang. Normale HTTP-Sitzungen ohne Overrides bleiben interceptorfrei (nativer Cache).

Abbau: neue Weiterleitungen sperren → ausstehende Antwortvorbereitungen per `AbortSignal` abbrechen → begonnene Route-Operationen abwarten → leeres Dokument → seitenspezifische Overrides entfernen → Kontext schließen → Testserver stoppen. Kontext-Handler bleibt bis zum Schließen. Gilt auch für isolierte Komponenten-Fixtures. Pro Anfrage höchstens eine abschließende Route-Operation; unerwartete Transport-, Datei- und Playwright-Fehler immer melden.

`tests/browser/route-lifecycle.test.js` sichert insbesondere abgebrochene und verspätete Antworten, bereits laufende Route-Operationen, sichtbare Fehler und den Abbau bei einer unvollständigen HTTP-Antwort und einem verzögerten Fallback im echten Browser ab.

Der eigenständig versionierte Sidecar-Vertrag der Erfassungsprofile wird mit `tests/integration/capture-profile-sidecar.test.js` geprüft: Legacy-Lesen, migrationserhaltende Mutationen, Restore-Preview, beschädigte Einzelprofile und JSON-Dateien, revisionsgeschützte Einzelreparatur sowie Kontolöschung bei intaktem und beschädigtem Sidecar. Browserregressionen liegen in `tests/browser/quick-capture-profiles-repair.test.js` und prüfen den Reparaturdialog und die weiter verfügbare Standard-Schnellerfassung. Das Collection-Schema bleibt unverändert.

## Performance-Regressionen

`tests/browser/performance-startup.test.js` prüft mit isolierten Browser-Kontexten bei 390 px Breite den tatsächlichen Ressourcenbedarf beim Direktaufruf. Versionierte Regressionsbudgets für JavaScript- und Template-Anfragen sowie eine API-Allowlist pro Route verhindern das versehentliche Vorladen nicht benötigter Ressourcen. Die Budgets sind projektbezogene Referenzwerte, keine absoluten Leistungsgrenzen. Fachlich sinnvolle zusätzliche Module oder Übersetzungen dürfen eine begründete Anpassung auslösen; tatsächliche Ladezeiten, übertragene Daten, Lazy Loading und Bedienbarkeit sind getrennt zu bewerten. Die Build-Kennung wird aus den Pfaden entfernt, damit die Prüfung auch für inhaltsadressierte Ressourcen greift. Die Sitzungsprüfung bleibt beim Start verpflichtend; Authentifizierungscontroller und dessen Templates werden erst bei einer blockierten Sitzung, einer offenen Ersteinrichtung, einer Kontoaktion oder der benötigten Benutzerverwaltung geladen. Der Detailtest prüft zusätzlich, dass die Lagerabfrage die Anzeige nicht blockiert und Formulare ihre weiteren Daten erst beim Öffnen laden. Die Tests laufen automatisch mit `npm run test:browser` im Chromium-Job des Checks-Workflows. Parallel führt der WebKit-Job dieselben Performance-Verträge aus (`WHISKY_BROWSER_ENGINE=webkit node --test tests/browser/performance-startup.test.js`). Das ist eine Engine-Prüfung, keine Abnahme auf einem iPhone.

**Byte-Budgets:** Routenspezifische Obergrenzen für dekodierte JS-/Template-/API-Antwortkörper; gemeinsame Grenzen Übersetzungen 414.500 Byte, CSS 347.000 Byte, WASM/ONNX 0 beim geprüften Start. Das CSS-Referenzbudget wurde für das gemeinsame Händler-Combobox-Control nach einer Messung von 345.920 Byte maßvoll angehoben; vorhandene fachliche Kommentare bleiben unverändert. Eine weitere Erhöhung erfordert erneut eine begründete Prüfung der tatsächlich ausgelieferten Styles und eine synchrone Dokumentationsanpassung. Das JS-Budget der Lageransicht beträgt 810.000 Byte, einschließlich Möbelgruppen und Kameraausrichtung im Gruppenfokus. Die drei versionierten Sprachdateien `de.json`, `en.json` und `index.json` umfassen nach Erweiterung der Schnellerfassungs-Suche zusammen 405.054 dekodierte Byte; deshalb wurde die Grenze in Integrations- und Browser-Ressourcentests von 405.000 auf 406.000 Byte angepasst. Für den eigenständig versionierten Erfassungsprofil-Speicher sind zwei spezifische API-Fehler und vier Reparatur-/Sicherheitshinweise auf Deutsch und Englisch nötig. Die gemessenen drei dekodierten Locale-Antworten stiegen dadurch auf 407.143 Byte; daher wurde ausschließlich das Locale-Budget synchron auf 407.500 Byte angehoben. Der Restore-Hinweis auf beschädigte Profile und die Meldung zur Größengrenze ergeben gemessene 407.705 Byte; die Grenze beträgt deshalb 408.000 Byte. Bestehende Übersetzungen, Kommentare und Test-Assertions wurden nicht gekürzt. Keine Messung komprimierter Übertragungsgrößen.

**E1 Umfangsschalter – gemessener JS-Startumfang:** Beim Zusammenführen der
Versicherungs- und Finanzschalter in `openedBottleScope()` steigt die
Einstellungs-Startlast von 589.958 auf 590.428 dekodierte JS-Byte. Der
zusätzliche gemeinsame Renderer ersetzt voneinander abweichende Zustands- und
ARIA-Implementierungen; ohne ihn wäre die Bedienung und Wartung weiter doppelt.
Nur für `?view=settings` steigt deshalb die JS-Grenze von 590.000 auf
591.000 Byte. Die anderen Routengrenzen, CSS-, Locale- und Test-Assertions
bleiben unverändert. Bestehende Kommentare werden dafür nicht gekürzt.

**Sammlungsübersicht – Aufteilung nach Flaschen und Samples:** Die Kacheln
weisen beide Arten getrennt aus. Die JS-Startlast der Startseite steigt dadurch
knapp über 590.000 Byte; ihre Grenze beträgt deshalb wie bei den Einstellungen
591.000 Byte.

**Cache:** Native HTTP-Browser messen versionierte Ressourcen zusätzlich via Resource Timing. Warmnavigation: tatsächliche Build-Anfragen am Testserver, höchstens 10 % der kalten HTTP-Antwortkörper, Status 200/304, gleiche Build-Kennung und Pfade. Kein Vertrauen auf Resource-Timing-Treffer. Expliziter Reload nur Diagnose (unterschiedliche Engine-Revalidierung). DOM-only kann HTTP-Cache-Verträge nicht prüfen.

Der Skalierungstest importiert isolierte Bestände mit 10, 100, 600 und 3000 Flaschen über die öffentliche API. Der Direktaufruf derselben einzelnen Abfüllung muss in allen Fällen ohne vollständige Sammlung oder Lagerverwaltung auskommen und insgesamt unter 4000 Byte API-Antworten bleiben. Die Tests messen keine Server-Laufzeitgrenze. Chromium protokolliert zusätzlich Skript- und Task-Zeit über CDP, ohne absolute Zeitgrenzen wegen unterschiedlicher Hardware und Runner-Last. Fotodaten, echte Mobilgeräte und langfristige CPU-/Speicherbelastung erfordern weiterhin getrennte Messungen.

**Umfangsschalter und Kategorienamen (W-7/W-8):**
`tests/browser/insurance-open-scope.test.js` prüft die gleiche, zum
Icon passende Aktionsbeschriftung sowie `aria-pressed` und Größe in Versicherungs-,
Finanz- und Einstellungsansicht, einschließlich voneinander unabhängiger
Fachzustände. `tests/integration/custom-categories.test.js` unterscheidet
Kategorienamenkonflikte (409 `api.errors.categoryNameTaken`) von strukturell
ungültigen Eingaben (400) und verwendeten IDs (409 `api.errors.categoryStillUsed`).
Der gemeinsame Kategorienvalidator bleibt die alleinige Regelquelle.
Die bisherigen Startup-Budgets bleiben unverändert und werden mit
`tests/browser/performance-startup.test.js` sowie
`tests/integration/performance-resources.test.js` nachgemessen.

## Ressourcen- und Cache-Lebenszyklen

| Test | Vertragsabdeckung |
|---|---|
| `tests/unit/resource-lifecycle.test.js` | Parallele GETs, verspätete Antworten nach Mutation/Session-Wechsel trotz Abbruch, A-B-A-Routenwechsel, konkurrierende Einstellungs-/Kartenprojektionen, Aktionsabhängigkeiten, Revisionskonflikte, suspendierte Authentifizierungsansicht |
| `tests/unit/derived-caches.test.js` | Persistente Derivate/Quoten, unveränderliche Build-Bytes, Quellindex ohne Original-I/O, Hintergrundbefüllung, Manifest-Wiederverwendung und Neuerfassung vor HTTP-Bereitschaft |
| `tests/integration/performance-resources.test.js` | WebP-Auslieferung, Build-Kennung, private Cache-Dateien nicht erreichbar |
| `tests/browser/resource-consistency.test.js` | Konfliktentwürfe, Authentifizierungsansicht, Feldentscheidung vor erneutem Speichern, Bildwiederholung/statischer Endzustand |
| `tests/integration/resource-consistency.test.js` | Revisionsübergreifende GETs, HTTP 304, bedingte konkurrierende PATCHs/atomare Schreibkonflikte, unabhängige Fotoänderungen |
| `tests/unit/edit-conflict-fields.test.js` | Drei-Wege-Zusammenführung, referenzbasierte Bildvorbereitung |
| `tests/unit/photo-work-queue.test.js` | Reservierte Vorschaukapazität, Deduplizierung, Priorität, Freigabe fehlgeschlagener Jobs |

Docker-Build prüft WebP-Konverter.

**Profil-Refactoring (W-6):** `tests/unit/capture-profile-entry.test.js` verifiziert die DOM-freie Aufteilung von Abfüllungs-, Flaschen- und Lagerdaten und die unveränderte Behandlung fest eingestellter Werte. `tests/browser/quick-capture-profiles-resources.test.js` erstellt über die bestehende Testfixture genau 538 physische Flaschen. Nach Auswahl eines Profils wird eine einzige vollständige Collection-Ressource geladen; zwei erfolgreiche Flaschenerfassungen dürfen keinen zusätzlichen vollständigen `GET /api/collection` auslösen. Die unmittelbar danach ausgeführte Abfüllungssuche muss einen der gerade gespeicherten Datensätze finden. Der Test kontrolliert zusätzlich Routenwechsel und Wiederanbindung des Profileditors sowie eine Flaschenerfassung mit separater, revisionsgesicherter Lagerzuweisung. Fehlt eine validierbare Zustandsdelta-Basis, bleibt das erneute Abrufen über den gemeinsamen Cache der korrekte Fallback; Tests zur Mutation und Revisionskonsistenz sichern diesen Pfad unabhängig ab. Die Profilereignisse sind nur an aktive Seiten-/Modal-Roots gebunden; der Lebenszyklus wird durch bestehende Fotodialog-, Profil-Guard- und neue Navigationsregressionen geprüft. Standard-Kopplung, Kamera, Barcode und echte Mobilgeräte bleiben unabhängig davon eigene Prüffälle.

## Geräteübergreifende Schnellerfassung

| Testdatei | Abgesicherter Vertrag |
|---|---|
| `tests/integration/quick-capture.test.js` | Code-Kopplungs-API, Rollen- und Kontogrenzen, geordnete konkrete Flaschen-IDs, Fotos, Abschluss, Entkopplung, Neustart und ungültige Zugangsdaten |
| `tests/unit/quick-capture-cache.test.js` | Wiederverwendung unveränderter Sitzungsdaten und gefilterter Warteschlange; Invalidierung nach Löschen, Wiederherstellen eines früheren Sammlungsstands, Dateiersetzung und Ablauf; keine Veröffentlichung fehlgeschlagener Sitzungsmutationen |
| `tests/unit/quick-capture-polling.test.js` | Geräte-Heartbeats prüfen Login und Kontozuordnung, erneuern aber weder Inaktivitätsfrist noch absolute Login-Dauer; explizite Mutationen erneuern die Inaktivitätsfrist |
| `tests/browser/quick-capture.test.js` | QR-Erzeugung und Dekodierung, Rollenwahl, Gerätename, automatische Übergabe der physischen Flasche, Original-Upload, Fotoaktionen, Abschluss und erneute Kopplung |
| `tests/browser/quick-capture-heading.test.js` | Gemeinsamer Seitenkopf in beiden Sprachen und Themes, responsive Geometrie |
| `tests/browser/quick-capture-header.test.js` | Globaler Status beider Geräte, Navigation, Kopplung und Entkopplung, beide Themes, acht Breiten von 320 bis 1440 px, 44-px-Bedienflächen, kein horizontaler Überlauf, nur ein Statuszyklus je Tab, Projektionswechsel, Request-Timeout und Wiederaufnahme nach einem Fehler |

Die Unit- und Integrationstests sind Teil von `npm test`, die Browserprüfungen von `npm run test:browser`. Die Browser-Tests verwenden getrennte Browser-Kontexte und teilweise simulierte Geräteinformationen und Netzwerkfehler. Für die praktische Abnahme weiterhin Kamera, Netzwerkwechsel, Hintergrund-/Sperrbildschirm, Sitzungsablauf und längere Foto-Serien mit echten Mobilgeräten prüfen.

Die Chromium-Regression `tests/browser/designsystem-phase5.test.js` sichert die
44-px-Mindesthöhe aller sichtbaren Exportaktionen einschließlich des gemeinsam
gerenderten Schalters für offene Flaschen in den Einstellungen bei mobilen und
Desktop-Breiten ab. `tests/browser/insurance-open-scope.test.js` kontrolliert
die gleiche Mindesthöhe in Versicherung und Finanzen und die themenabhängige
Darstellung der Einstellungen.

## Browser-Testumgebung in CI

- `check.yml`: vollständige Pflichtprüfung bei PR nach `develop`/`main` und manuell. Der verpflichtende Status `test` wartet bei `develop → main` zusätzlich auf den vollständigen 100-Zyklen-Soak-Lauf; bei gewöhnlichen PRs und verifizierten reinen Versions-PRs wird dieser Job übersprungen.
- `develop-checks.yml`: Commit-Nachrichten bei jedem Push auf `develop`; vollständige Push-Prüfung außer bei sicher erkanntem offenem, konfliktfrei mergebarem Release-PR mit identischem Head und identischem Git-Dateibaum. API-Fehler/Unklarheit/abweichende Revision: vollständige Prüfung. Merge-Kandidat stets Pflicht; direkte Develop-Prüfung umfasst auch Accessibility. Das Develop-Image wird erst nach passenden erfolgreichen Prüfungen gebaut und veröffentlicht; visuelle PR- und Release-Freigaben bleiben unabhängig.

| CI-Umgebung | Vertrag |
|---|---|
| Browser, visueller Vergleich, Release-Browser | `mcr.microsoft.com/playwright:v<VERSION>-noble`, vorinstallierte Browser/Systembibliotheken |
| `playwright-image.yml` | Lockfile-Version gegen fest deklarierte `playwright-core`-Version des Test-Commits prüfen; Dependabot-Update wechselt Image |
| Container | Node.js 26, `npm ci`; Chromium `--ipc=host`, Firefox `HOME=/root` (kein fremdes GitHub-Home) |
| Windows | Persistenzprüfung nativ |
| Pflichtstatus `test` | Allgemeine Checks, alle drei Browser-Jobs und Windows erfolgreich; bei `develop → main` zusätzlich Soak erfolgreich. Fehlender, abgebrochener oder übersprungener Soak-Lauf beim Release-Kandidaten blockiert. |
| `Visual Comparison` | Vergleich muss erfolgreich sein, auch bei fehlgeschlagener Image-Auflösung kein Erfolg |
| Release-Browserjob | Nur Lesezugriff; Tag/Veröffentlichung außerhalb Testcontainer |

## Visueller PR-Vergleich

Die PR-CI vergleicht frische Aufnahmen des tatsächlichen Zielbranch-Commits und des Merge-Kandidaten mit derselben Chromium-Version. Zwei parallele Aufnahmejobs verwenden den gemeinsamen Kandidaten-Harness, jedoch den jeweils eigenen Szenarienkatalog des ausgecheckten Stands; der Vergleichsjob wartet auf beide erfolgreichen Aufnahmesätze und lädt sie als getrennte Artefakte desselben Workflow-Laufs. Überlauf, Aufnahmefehler und Interaktionsfehler blockieren unabhängig von der Freigabe. Bild- und Geometrieänderungen werden gezielt im PR freigegeben. Details: [Visuelle Tests](DESIGNSYSTEM_VISUELLE_TESTS.md).

## Ablauf für Änderungen

1. Betroffene Verträge und Sollverhalten ermitteln; unveränderten Ausgangsstand als Vergleich nutzen.
2. Verhaltenstest ergänzen/nutzen, möglichst vor Fix rot und danach grün; keine künstlichen Sollwerte oder bloßen Implementierungsassertions.
3. Formatter, `npm run check`, `npm test`; UI zusätzlich Browser, Layout zusätzlich visuell. Dokumentation allein: statische und betroffene Dokumentations-/Release-Prüfungen; CI-Pflichtchecks unverändert.
4. Dokumentation gemäß [Entwicklung](ENTWICKLUNG.md) aktualisieren, endgültigen Lieferdiff prüfen; nach weiteren Änderungen betroffene Prüfungen wiederholen.
5. Abgabe: Basis/Kandidat, Werkzeug-/Browser-Versionen, Befehle, Ergebnisse/Anzahl, Fehler, Skips, nicht ausgeführte Prüfungen. Teilläufe/Ersatzwerkzeuge/DOM-only kennzeichnen; keine CI-/Hardwarefreigabe daraus ableiten.

### Fehlgeschlagene Prüfungen richtig behandeln

| Art der Abweichung | Vorgehen |
|---|---|
| Fachlicher Fehler oder UI-Regression | Tatsächliches Verhalten mit dem bestehenden Vertrag vergleichen; Ursache im zuständigen Modul korrigieren und die beobachtbare Wirkung testen. |
| Falscher Test | Beabsichtigten Vertrag und fehlerhafte Annahme der Assertion nachweisen; Test korrigieren, ohne die fachliche Absicherung zu verlieren. |
| Startup-Budget oder Cache-Vertrag | Tatsächlich geladene Ressourcen und Importgraph analysieren; unnötige Abhängigkeiten bedarfsgerecht laden. Budget/Allowlist nicht allein zur Herstellung eines grünen Laufs erhöhen. Eine fachlich begründete Änderung des Referenzbudgets transparent dokumentieren und freigeben lassen; sinnvolle Modulgrenzen nicht nur zur Einhaltung historischer Zahlen aufgeben. |
| Browserstart, Runner oder Betriebssystem | Konkrete Fehlermeldung, gepinnte Versionen, Rechte und Laufzeitumgebung prüfen. Die Umgebung gezielt korrigieren; nicht als Ausweg Browser-Jobs, Testfälle, Pflichtchecks oder Sicherheitsmechanismen deaktivieren. |
| Fehlende Abhängigkeit/Hardware, Zeitlimit oder übersprungener Test | Nicht als bestanden melden. Ursache und betroffenen Umfang benennen; verfügbare Teilprüfungen ausführen, ihre Aussagegrenze offenlegen. Kein pauschales Ignorieren von Fehlern. |

Neue Tests sollen vorhandene Abdeckung sinnvoll erweitern statt große redundante Matrizen anzulegen. Messungen an tatsächlichen DOM-Boxen, Bildpositionen und Ressourcen sind gegenüber bloßen Text-, Klassen- oder CSS-Quellprüfungen vorzuziehen. Tests belegen konkrete Verträge, keine allgemeine Fehlerfreiheit; für eine Projektbewertung gelten die Evidenzregeln im [Bewertungsmaßstab](BEWERTUNGSMASSSTAB.md).

Für reproduzierbare Laufzeitmessungen auf dem Raspberry Pi getrennte Testdaten und wiederholte GET-/ETag-Anfragen benutzen; Schreibtests niemals unbeabsichtigt gegen erhaltenswerte Daten ausführen. Berichtete Praxisergebnisse aus dem laufenden Produktivbetrieb (einschließlich Backup und systemübergreifendem Restore) sind in den [Technischen Prüfungen](TECHNISCHE_SCHULDEN.md) von noch offenen Grenzfall- und Langzeitnachweisen getrennt dokumentiert.


## Gemeinsame Feldvalidierung (C2)

`tests/unit/collection-field-rules.test.js` vergleicht Zahlen- und ISO-Datumsgrenzen mit Profil-Festwerten und serverseitiger Normalisierung, insbesondere ABV 500, unmögliche Kalendertage und physische 0,5-ml-Flaschen; der Schutz unveränderter Altwerte wird separat geprüft. `tests/integration/capture-field-rules.test.js` testet Profile- und Schreibendpunkte mit einem isolierten Datenverzeichnis, einschließlich unveränderter Revisionen bei Ablehnung. `tests/browser/quick-capture-field-validation.test.js` prüft die tatsächliche 0,5-ml-Eingabe und eine unsichtbare gültige Festvorgabe. Die regulären Startup-Ressourcenbudgets bleiben bestehen; das neue Shared-Modul muss in der expliziten Browser-Allowlist stehen.

## Referenzintegrität der Erfassungsprofile

`tests/integration/capture-profile-references.test.js` sichert den Löschschutz für Kategorien, die nur in Profilen vorkommen, die referenzbezogene Profil-PUT-Ablehnung (400 `api.errors.profileRefMissing`), die unveränderte Lesbarkeit und Reparierbarkeit verwaister Altvorgaben sowie den Schutz beschädigter Einträge. Vier wiederholte parallele Kategorie-/Profil-Mutationen prüfen, dass nach dem Commit nie eine neue verwaiste Kategorie-ID gespeichert ist. `tests/browser/quick-capture-reference-repair.test.js` prüft in Chromium, dass ungültige feste Kategorie-, Destillerie- und Fachvorgaben die Erfassung sperren, ursprüngliche IDs und Feldfehler zugänglich sichtbar bleiben und der Editor sie reparieren kann. Die reale Modalgeometrie wird bei 390 px Dark und 1440 px Light kontrolliert. Für neue `shared/`-Module gilt die HTTP-Allowlist, nicht ein globaler Startup-Import. Die gemessenen Startgrenzen für JavaScript und Locales bleiben unverändert.

## Erweiterte Qualitätssicherung

| Prüfung | Start | Umfang |
| --- | --- | --- |
| Mehrgeräte-/Mehrbenutzerkonflikte | `npm test`, `npm run test:browser` | Unabhängige authentifizierte API-Sitzungen und zwei getrennte Browser-Kontexte; veraltete Löschbestätigungen, konkurrierende Einzel-/Sammelzuordnungen, Zielbelegung, Entwurfserhalt und Logout-Isolation. Im lokalen DOM-only-Modus werden die UI-Rennen ohne Anmeldung ausgeführt. |
| Funktionale WebKit-Suite | `npm run test:browser:webkit` | Elf explizite funktionale Testdateien zusätzlich zu den Performance-Verträgen; Bestandteil des Pflichtstatus `test`. Native Engine, keine Chromium-Ersatzprüfung. |
| Gezielte Firefox-Regression | `WHISKY_BROWSER_ENGINE=firefox node --test tests/browser/photo-viewer-zoom.test.js` | Native Mausgesten, Zoom, Pan-Grenzen, Galerie und Abbrüche; Bestandteil des Pflichtstatus `test`. |
| Automatisierte Barrierefreiheit | `npm run test:a11y` | axe-core 4.10.3, WCAG 2.x A/AA-Regeln, 17 Ansichten/Dialoge × zwei Themes × zwei Viewportbreiten (68 Prüfungen). Alle Verstöße führen zum Fehler, `incomplete` bleibt im Bericht für manuelle Prüfung. |
| Tastatur und Fokus | `node --test tests/browser/keyboard-focus.test.js` | Filterauswahl und Escape, Fokusgrenzen und verschachtelte Flight-Dialoge, Foto- und Flight-Sortierung ohne Drag-and-drop, Bildeditor-Tabnavigation sowie Lagerzuordnung und Fokuswiederherstellung. Bestandteil der funktionalen Chromium-Suite. |
| Dauerlauf | `npm run test:soak` | 100 Navigations-, Editor- und Schreibzyklen; erzwungene GC vor Stichproben, Server-Heap/External/RSS sowie Browser-Heap, DOM-Knoten, Dokumente und Listener. `WCM_SOAK_CYCLES` erlaubt 20–1000 Zyklen. Anfangsgrenzen sind grobe Regressionsbudgets, kein Nachweis der Abwesenheit sämtlicher Lecks. |
| Generative Konsistenzprüfung | `npm test` | Reproduzierbare Seeds; Delta-Roundtrips, Validatorinvarianten, generierte Schreibfehler und Recovery aller Teildateien, Lagerzuordnungen gegen ein unabhängiges Modell mit Neustart. |
| Gezieltes Mutation Testing | `npm run test:mutation` | Neun explizite Fehleroperatoren in einer temporären Kopie, zuerst grüne Referenztests. Nur nachgewiesene Assertion-Fehler gelten als erkannt; überlebende Mutationen und Infrastrukturfehler führen zum Fehler. Kein globaler Mutationsscore. |

**Release-Soak-Gate:** Für einen PR `develop → main` aus demselben Repository startet `check.yml` zusätzlich den Job `release-soak` mit `npm run test:soak` im über die Lockdatei aufgelösten Playwright-Container (Node 26, `npm ci`). Er nutzt die regulären 100 Zyklen und unveränderte Speicher-, DOM- und Listenergrenzen. Der bestehende erforderliche Status `test` prüft das tatsächliche Jobergebnis und wird bei `failed`, `cancelled` oder `skipped` rot. Andere Feature-PRs, direkte `develop`-Prüfungen und verifizierte reine Versions-PRs erhalten keinen zusätzlichen Soak-Lauf; für sie verlangt `test` ausdrücklich `skipped`. Der Job veröffentlicht bei Erfolg und Fehler `test-artifacts/` als `release-soak-<run_id>` (sofern erzeugt). Der Job ist kein eigener zusätzlich zu konfigurierender Branch-Protection-Status: Der bestehende verpflichtende Status `test` muss als required check für `main` eingerichtet bleiben. Dies kann nicht aus dem Repository heraus erzwungen werden. `tests/integration/deployment-contracts.test.js` prüft die Gate-Verkabelung und Fail-Closed-Szenarien; der echte 100-Zyklen-Lauf muss in GitHub Actions erfolgreich sein.

Der Workflow `quality.yml` startet die Barrierefreiheitsprüfung bei PRs und bei vollständigen direkten Develop-Prüfungen, zusätzlich alle erweiterten Analysen wöchentlich und manuell. Er ist getrennt vom bisherigen Pflichtstatus `test`. axe-core wird isoliert und in fester Version installiert; lokal kann der absolute Pfad zur Datei `axe.min.js` über `WCM_AXE_CORE_PATH` angegeben werden (alternativ ein separat installiertes axe-core). Die JSON-Berichte unter `test-artifacts/` werden auch bei Fehlern hochgeladen. Die Browser-Jobs nutzen dasselbe aus der Lockdatei bestimmte Playwright-Image wie die Pflichtprüfungen. WebKit am Desktop ersetzt keine Safari-Abnahme auf einem physischen iPhone; automatisierte WCAG-Regeln ersetzen keine manuelle Prüfung mit Tastatur und Screenreader.

Die Accessibility-Matrix umfasst Sammlung, Abfüllungsdetails, Abfüllungseditor, Bildeditor, Hilfe, Einstellungen, Lager und 3D-Raumansicht, Analyse und Abfüllungsprofil, Verkostungsübersicht, Flight-Planer, Verkostungsdetails und -editor, Flight-Details, Destilleriekarte und aktive Schnellerfassung. Die Fixtures enthalten reale Zuordnungen, Fotos, Verkostungen und gekoppelte Sitzungen. Kartenkacheln werden lokal bereitgestellt; die 3D-Prüfung benötigt ein tatsächlich gerendertes Three.js-Canvas (Chromium mit Software-WebGL). Fehlende Voraussetzungen gelten nicht als bestandene Prüfung. Vor und nach jedem Audit wird das aktive Theme kontrolliert.

Der visuelle Abdeckungsvertrag prüft jede Hauptseite aus der tatsächlichen Navigation sowie die expliziten fachlich verschiedenen UI-Zustände. Die erweiterte visuelle Testfixture umfasst Schnellerfassung und Kopplungsheader, Flight-Ergebnisse und Durchführung, Foto-/Masken-/Mehrbildzustände, Backup- und Restore-Dialoge mit abbrechbarer Vorbereitung, bestätigtem Abschluss und Sicherheitskopienverwaltung, gemischte Lagerfronten und gemeinsame Fortschritts- und Konfliktdialoge. Verwendet werden isolierte Datenbestände und gezielt kontrollierte API-Antworten; native Betriebssystemdialoge und externe Dienste bleiben funktionalen Tests bzw. der praktischen Abnahme vorbehalten. Siehe [Visuelle Tests und Freigabe](DESIGNSYSTEM_VISUELLE_TESTS.md).

## Bestandsprüfung

Die ausdrücklich gestartete Prüfung lädt das Berichtsmodul erst beim Klick. Der Einstieg in den Einstellungen und die delegierte Aktion ergeben 592.590 dekodierte JS-Byte (Grenze 593.000). Deutsch und Englisch einschließlich Prüfhinweisen und Fehlern belegen 410.261 Byte (Grenze 411.000). Der Integrationstest prüft defekte und fehlende Bilder, ungenutzte Dateien, unveränderte Bestandsdaten und konkurrierende Änderungen. Der Browsertest prüft den expliziten Start und den Bericht auf einem schmalen Bildschirm.

Für Fotoauswahl, Filter, Fortschritt, Fehler und Bestätigung in beiden Sprachen werden 412.129 dekodierte Locale-Byte benötigt (Grenze 414.500). Bildverarbeitung und Arbeitsliste werden erst auf Anforderung geladen. Der mobile Browsertest verwendet eine deterministische Segmentierung, prüft Originalerhalt, Ausnahmen, erneutes Öffnen und eine veraltete Bearbeitungsanfrage.

Die Datenqualitätsliste nutzt die vorhandenen Analyse-, Formular- und Paginierungskomponenten. Der Analysestart benötigt mit der gefilterten Arbeitsliste, Ausnahmeanzeige und gemeinsamen Seitennavigation 558.941 dekodierte JS-Byte in weiterhin 86 Modulen. Das JS-Budget dieser Route beträgt 559.000 Byte. Die Lagerdaten werden nur für die Unterseiten Datenqualität und Versicherung geladen.

Der Einstieg „Wartung“, die Zeitangaben für beide Prüfstände, die Regionsvalidierung und die Einheit der Hinweisnavigation ergeben zusammen mit den übrigen Übersetzungen 414.163 dekodierte Byte einschließlich der Texte für Seitenauswahl, Löschbestätigung und OK-Markierung in beiden Sprachen (+364 Byte). Deshalb gilt für beide Sprachen zusammen ein Budget von 414.500 Byte. Die Ergebnislogik lädt erst auf Anforderung. Die Wartungstests prüfen die aktive Vorschau nach einem Referenzbild, den Sprung zum beschädigten Foto, die Abbruchfunktion und die Einzelbestätigung zur Löschung. Die Integrationstests prüfen auch fremde Rollen, ausgetauschte oder veränderte Dateien, Mehrfachverknüpfungen, Dokumente, Wiederholungen und überholte Revisionen. Der Browsertest in `tests/browser/inventory-check.test.js` prüft die Höhe der Prüfaktionen sowie die Rückkehr über beide Detailverweise mit zwei Seiten, Filter, Markierung und Fokus.

Die Regionsvorschläge im Destillerienformular und die direkte Auswahl der betroffenen Brennereien in der Datenqualität nutzen bereits geladene Module. Die gemessenen Startgrößen liegen damit um 590 Byte (Einstellungen) und 941 Byte (Analyse) über den bisherigen Grenzen. Beide JS-Grenzen steigen jeweils um 1.000 Byte. Der Browser prüft Vorschläge per Tastatur, freie Eingabe und die Aktualisierung mehrerer Abfüllungen. Der Integrationstest prüft zusätzlich das Leeren der Region über einen Neustart hinweg.
