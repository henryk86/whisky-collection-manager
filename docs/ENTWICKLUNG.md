# Entwicklung

## Schnellstart

Node.js ≥ 26 (CI und Docker: Node.js 26, Typdefinitionen: `@types/node` 26.x). `npm start` startet den Setup-/Starthelfer; `npm run dev` startet den Node-Server im Watch-Modus mit explizit aktiviertem Live-Asset-Modus. Unit- und Integrationstests benötigen kein Chromium. Chromium nur für die Browser- und visuellen Tests installieren:

```bash
npm ci
npm run check
npm test
npx playwright-core install --with-deps chromium
npm run test:browser
npm run test:visual
```

`npm run hooks:install` installiert optional die lokale Commit-Nachrichtenprüfung. npm-Abhängigkeiten und Modelldateien können beim erstmaligen Setup Internetzugang benötigen. Die Anwendung nutzt native Browser-ES-Module ohne Frontend-Build.

## Entwicklungsserver

Nach dem einmaligen Setup (`npm start`, anschließend beenden) genügt für die laufende Entwicklung `npm run dev`. Die Frontend-Dateien (HTML, CSS, JavaScript, Templates und Sprachdateien) werden direkt aus dem Arbeitsverzeichnis ohne Browser-Cache ausgeliefert. Nach einer Änderung reicht ein Neuladen im Browser (F5); die laufende Serversitzung bleibt dabei erhalten. Änderungen an serverseitig importierten JavaScript-Modulen (einschließlich gemeinsam genutzter Module) lösen weiterhin einen automatischen Node-Watch-Neustart aus. Dabei gehen die prozesslokalen Anmeldesitzungen verloren.

Der Live-Asset-Modus ist ausschließlich über `npm run dev` (lokaler Watch-Launcher) oder den expliziten Startparameter `--dev` des Servers aktiv. Er erzeugt keinen Build-Snapshot und bietet keine unveränderliche Version für bereits geöffnete Seiten. Für Produktion, Release-Prüfung und unveränderliche Asset-Tests weiterhin `npm start` bzw. Docker und die regulären Testbefehle verwenden. Host-, Sitzungs-, Pfad- und CSP-Prüfungen bleiben auch im Entwicklungsmodus aktiv.


### Lokale Web Debug Toolbar

Die Toolbar ist standardmäßig deaktiviert. Für die lokale Entwicklung in `.env`
explizit `WCM_DEBUG_TOOLBAR=true` setzen und anschließend starten:

```bash
npm run dev
```

Mit aktivierter Toolbar lauscht der Entwicklungsserver ausschließlich auf
`127.0.0.1`. Die Anwendung unter der konfigurierten localhost-HTTP(S)-Adresse
öffnen. Kein LAN-Zugriff, Reverse Proxy oder Port-Tunnel für diesen Modus;
für Tests auf anderen Geräten die Toolbar wieder deaktivieren. Die Einstellung
wird beim Serverstart gelesen. Zum Abschalten die Zeile entfernen oder auf
`false` setzen und den Server neu starten. `npm start` und Docker aktivieren
keine Debug-Funktionen, selbst wenn das Flag gesetzt ist. Ein Start des
Debug-Launchers mit aktiviertem Flag und `NODE_ENV=production` wird abgelehnt.

Die Leiste am unteren Rand öffnet ihre Detailpanels per Klick. Escape oder das
Schließsymbol schließt das Panel; das Minus minimiert die ganze Leiste zum
Wiederöffnen. Auf kleinen Displays lässt sich die Kategorienleiste horizontal
scrollen. Die Toolbar folgt Sprache und Theme der Anwendung.

| Panel | Messwerte und Grenzen |
| --- | --- |
| Route | Aktive Seite und anonymisierte Route, Navigation Timing des Dokuments, Zeit bis zum ersten App-Render, letzte Routennavigation und synchroner Render. Kein GPU-/Bildladezeitmesser. |
| API | Aufrufzahlen, Status, offene, abgebrochene, fehlgeschlagene und langsame Fetch-Aufrufe (ab 500 ms). Serverzeit über `Server-Timing` bis Antwortheader, Clientzeit bis Header, vollständige Transferzeit aus Resource Timing soweit eindeutig zuordenbar. Summen paralleler Aufrufe sind keine verstrichene Gesamtzeit. |
| JS | Fehler, unbehandelte Rejections, Ressourcenfehler und `console.warn`/`console.error`. Ereigniskategorie, bekannte Fehlerklasse und ggf. Zeilennummer statt Meldung oder Stacktrace. Native Browsermeldungen sind nicht vollständig erfassbar. |
| Cache | Tatsächliche 304-Wiederverwendung des validierten JSON, gemeinsam genutzte GETs, Invalidierungen, Cache-Einträge, Delta-Anwendung. Null Transferbytes bei dekodierten Ressourcen sind nur ein Indiz für Browser-Cache-Nutzung. Live-Assets bleiben `no-store`. |
| Umgebung | WCM-/Node-Version, Dev-Modus, JSON-Persistenz, Node-Prozessspeicher (RSS, Heap, external), optionaler Browser-Heap, Sprache, Theme, Manifest, PWA-Anzeigemodus und Service-Worker-Status. Kein SQL-Profiler, weil WCM keine Datenbank verwendet. |

Die Laufzeitprobe erfolgt bei Start und Öffnen des Umgebungspanels; nicht
verfügbare Werte bleiben als Strich gekennzeichnet. Die Messwerte gelten für
den aktuellen Browser-Tab seit dem letzten vollständigen Seitenladen.
Es werden höchstens 100 API-Aufrufe und 50 Fehler-/Warnereignisse im RAM des
Tabs gehalten. Keine Cookies, Tokens, IDs, Querywerte, Bodies, privaten
Cache-Schlüssel, Konsolenargumente oder Stacktraces. Für die detaillierte
Fehlersuche weiterhin die Browser-Entwicklertools verwenden.

Die Module liegen außerhalb von `public/` unter `scripts/dev-debug/`. Der
optionale Server-Hook prüft die tatsächliche Socket-Adresse, den lokalen Host,
Origin/Fetch-Metadata und verbietet Proxy-Header; er liefert nur fest erlaubte
Assets und eine minimale `info`-Antwort ohne Cache. Die reguläre Authentifizierung
und Autorisierung der API bleibt unverändert. Ohne Aktivierung werden weder
die Debug-Module importiert noch Timer, PerformanceObserver oder Fetch-Wrapper
installiert. Die Docker-Build-Konfiguration schließt den Launcher und die
Debug-Module aus. Neue Panels werden im Panelregister `panels.js` ergänzt;
Messwerte und Erfassung bleiben in `metrics.js`/`network.js`, Rendering in
`toolbar.js`. Die gezielten visuellen Aufnahmen können lokal mit
`npm run test:visual -- --debug-toolbar-only` ausgeführt werden, ohne den
allgemeinen visuellen CI-Vergleich zu ersetzen.

## Wo ist die Änderung richtig?

- UI-Views und Ereignisse: `public/js/views/`, `public/js/events.js`; Zuständigkeiten des Designsystems in [Designsystem-Entwicklung](DESIGNSYSTEM_ENTWICKLUNG.md).
- API und serverseitige Anwendungsfälle: `server/routes/` (fachbezogene Endpunktdefinitionen), `server/services/`, `server/domain/`; JSON-Zugriff: `server/storage/`. Neue Endpunkte im zuständigen Fachmodul definieren und neue Module in `server/routes/index.js` registrieren. Sicherheitsprüfungen und allgemeine HTTP-Antwortlogik bleiben zentral.
- Domänenreine Logik: `shared/` und `public/js/domain/`; kein DOM in `shared/`.
- Sprachtexte: `public/locales/de.json` und `en.json`, im Renderer `t(key)`; Benutzereingaben unverändert als Text-/Attributdaten an den RenderPlan binden; nicht vorab HTML-escapen oder später dekodieren. Keine fest einkodierten GUI-Texte.
- CSS: gemeinsame Komponenten/Tokens unter `public/styles/`, Fachstile nur für spezielle Ansichten. Den äußeren Seitenrahmen nicht pro Fachansicht redefinieren.
- Lager: `server/services/warehouse.js`, `public/js/views/warehouse.js`, `public/js/views/warehouse-presentation.js`, `public/styles/warehouse.css`.
- Schnellerfassung: `public/js/features/quick-capture-client.js` (Kopplung und Übergabe), `quick-capture-header.js` (gemeinsamer Abfragezyklus und Header), `quick-capture.js` (Erfassungseditor), `server/routes/quick-capture.js` und `server/services/quick-capture.js` (Sitzungs- und Warteschlangenvertrag). Keine zweite periodische Statusabfrage im Editor; Heartbeats nicht als Login-Aktivität behandeln. Siehe [Architektur](ARCHITEKTUR.md#geräteübergreifende-schnellerfassung) und [Teststrategie](TESTSTRATEGIE.md#geräteübergreifende-schnellerfassung).

Fehlerfälle zuerst anhand der tatsächlich gerenderten Oberfläche oder API nachstellen. Automatische Tests greifen nicht auf fremde Datenverzeichnisse zu; Integrationstests starten eigene Serverprozesse mit isolierten Dateien.

## Auswirkungen vor der Umsetzung prüfen

Bei einer neuen oder geänderten fachlichen Eigenschaft zunächst die zuständige Datenebene und alle lesenden/schreibenden Pfade ermitteln. Eine Abfüllungseigenschaft gehört beispielsweise zur Abfüllung, nicht redundant zu jeder physischen Flasche oder als gespeicherter System-Tag. Die vorhandene Semantik von unbekannten, fehlenden, explizit negativen und positiven Angaben erhalten; `false` oder `0` nicht durch Truthiness verlieren. Eingabewerte erst an der dafür vorgesehenen Grenze normalisieren.

| Änderungsbereich | Betroffene Verträge und Verbraucher prüfen |
|---|---|
| Abfüllung/Flasche und weitere Fachobjekte | Shared-Typen und Validierung, API, Persistenz, Teilupdates, Konflikte, Altbestände, Backup/Restore, Import und Export |
| Erfassung, Änderung oder Import | Formulare, Formularzustand, Importvorschau, Rückübernahme, serverseitige Validierung und Fehlertexte |
| Darstellung und Auswahl | Detailseite, beide Kachel-/Tabellenmodi, Filter, gespeicherte Ansichten, Spaltenauswahl, Suche, Sortierung und weitere vorhandene Verbraucher je nach fachlicher Relevanz |
| Generische Import-Schnittstelle | Providerunabhängiger Vertrag, explizite negative Werte, fehlende Werte, Schutz bekannter Angaben, ältere Clients; separate Erweiterungen nicht ungefragt ins Hauptrepository übernehmen |
| Ressource oder Modul | Direktaufrufe, Lazy Loading, Importgraph, Cache/Revisionsschutz und die betroffenen Startup-Budgets |
| UI und Texte | Komponenten, vorhandene Tokens, alle betroffenen Zustände, beide Sprachen, responsive Ansichten, Interaktion und Barrierefreiheit |
| Deployment oder Tests | Gepinnte Werkzeuge, native Browser/Plattformen, Pflichtstatus und Release-Sicherheit |

Die Tabelle ist eine Auswirkungsprüfung, kein Auftrag, alle genannten Bereiche zu verändern. Nur tatsächlich betroffene Pfade ändern und die übrigen Verträge erhalten. Bei einem isolierten UI-Fix bleiben Datenmodell und API unberührt. Bei getrennten Repositories deren tatsächlichen Quellstand prüfen und Änderungen getrennt liefern; ein nicht verfügbarer Client wird als nicht geprüft benannt.

Vor einem Fix den Sollzustand aus dem Nutzerauftrag und dem bestehenden Fachvertrag ableiten, das beobachtete Verhalten eingrenzen und einen Regressionstest möglichst schon am unveränderten Stand scheitern lassen. Bei einem CI-Fehler zuerst feststellen, ob Anwendung, Assertion, Testharness oder Laufzeitumgebung die Ursache ist. Den Fehler dort korrigieren, nicht durch eine pauschale Änderung an anderen Schichten.

## Code-Stil und dokumentierte Schnittstellen

Für JavaScript gilt verbindlich der [Google JavaScript Style Guide](https://google.github.io/styleguide/jsguide.html). Das Repository behält reine JavaScript-ES-Module bei (keine Umstellung auf Java oder TypeScript). Bei JavaScript-Änderungen vor der Abgabe:

```bash
npm run format:js
npm run format:check
npm run check:jsdoc
npm run check
```

Jede benannte Funktion im Produktiv- und Werkzeugcode, auch interne Funktionen, benannte Arrow-Funktionen, Klassenmethoden, Accessors und benannte Objekthandler, benötigt **vollständige, typisierte JSDoc**: aussagekräftiger Zweck, jeder Parameter mit korrektem Namen, Typ und Erklärung, `@return` bei einem Rückgabewert, bei Bedarf `@throws`, Nebenwirkungen und Vertrauensgrenzen. Dies gilt insbesondere auch für Server, Worker und Shared Modules. Unter `tests/` darf die JSDoc für lokale Hilfsfunktionen und Test-Doubles kurz oder ganz entfallen; vorhandene Tags müssen syntaktisch gültig sein und dürfen keine doppelten oder eindeutig falschen Parameternamen enthalten. Wiederverwendbare Test-Helfer mit nicht offensichtlichem Verhalten sollen dokumentiert werden. Die Anforderungen an Assertions, Testabdeckung und Testverhalten bleiben unverändert. Anonyme Inline-Callbacks ohne eigene Schnittstelle benötigen keine separaten JSDoc-Blöcke. Keine erfundenen Typen oder Kommentare, die nur den Namen wiederholen. Bestehende Shared-/JSDoc-Fachtypen bei Änderungen präzise nutzen; unbekannte externe Daten eingrenzen. Ein bestandener nicht-strikter `checkJs`-Lauf ist kein Nachweis vollständiger Typsicherheit. Keine pauschalen Casts, Unterdrückungen oder projektweiten Typänderungen zur Beseitigung einzelner Fehler. JSDoc auf Englisch schreiben. Typen an tatsächlichen Rückgabepfaden und Aufrufstellen prüfen; RenderPläne sind kein HTML-String. Fachliche Strukturen mit wiederverwendbaren Typen am zuständigen Modul dokumentieren. Defaults als optionale Parameter kennzeichnen und Einheiten, Nullwerte, relevante Nebenwirkungen und Fehler beschreiben. Keine Mindestlänge für Kommentare und keine Platzhaltertexte. Die statische Prüfung erfasst nur eindeutig erkennbare Vertragsverletzungen, nicht die vollständige fachliche Korrektheit. `check:jsdoc` prüft vollständige Verträge und bekannte Platzhaltermuster im Produktiv- und Werkzeugcode, die öffentlichen Exportverträge sowie vorhandene Testdokumentation nach den erleichterten Kriterien. `check-js-types.js` prüft mit TypeScript `checkJs` sämtliche projekteigenen Produktiv- und Werkzeugmodule. Neue Module in allen Quellverzeichnissen werden automatisch erfasst; `npm run check:jsdoc:all` führt dieselbe verbindliche Prüfung aus. Node-Typen werden über die festgelegten Entwicklungsabhängigkeiten bezogen. Für die im Browser über absolute URLs eingebundenen Fremdbibliotheken beschränkt `types/browser-vendors.d.ts` die Typverträge auf die tatsächlich genutzten APIs. Diese Deklarationen sind bei einer Aktualisierung der Bibliotheken mitzuprüfen. Tests sind nicht Bestandteil der semantischen Typprüfung. Funktionen und Methoden werden durch Leerzeilen getrennt. Es gibt kein verbindliches Zeichenlimit für JavaScript-Zeilen. Lesbarkeit hat Vorrang; lange Ausdrücke bei Bedarf fachlich sinnvoll gliedern. Strings, Übersetzungsschlüssel, URLs, Selektoren, RegExps und Template-Literale niemals zur Einhaltung einer Zeilenlänge durch Zeilenfortsetzungen zerreißen.

Acorn analysiert JavaScript für die HTML-Template-Prüfung, die strukturelle JSDoc-Prüfung und die syntaxbewusste Formatierung. Der projektspezifische Formatter bearbeitet Abstände, Einrückung, Semikolons und Layoutregeln; er prüft dabei, dass der Syntaxbaum unverändert bleibt. TypeScript wird ausschließlich über die lokale Compiler-CLI (`tsc --noEmit`) für die semantische Typprüfung eingesetzt. Es gibt keine Abhängigkeit von der früheren Compiler-API. Neue JSDoc-Funktionstypen verwenden die TypeScript-Pfeilsyntax. Der Formatter erzwingt keine Zeilenlänge und teilt keine Literale auf. Bei nicht automatisch prüfbaren Google-Konventionen ist die Code-Review-Prüfung verpflichtend.

## Zeilenenden

Alle Textdateien verwenden plattformübergreifend LF. `.gitattributes` erzwingt LF beim Git-Checkout, auch unter Windows. Die VS-Code-Workspace-Einstellung `files.eol` und `.editorconfig` geben LF für neue Dateien vor. Bereits geöffnete CRLF-Dateien bei Bedarf über die Statusleiste von CRLF auf LF umstellen und speichern. Binärdateien werden von Git nicht als Text normalisiert.

## HTML-Template-Formatierung

Externe HTML-Templates liegen zentral und fachlich gruppiert unter
`public/templates/`. Module laden sie mit einem relativen Namen wie
`loadTemplates('warehouse/warehouse.html')`. Sie werden mit `npm run format:html` formatiert und mit
`npm run format:html:check` geprüft. Die Formatierung bewahrt Inline-Text,
Attributwerte, Platzhalter und whitespace-sensitive Elemente. Sie wird auch
in `npm run check` geprüft. Neue dynamische HTML-Strings sind unzulässig;
Views kombinieren RenderPläne und montieren native DOM-Nodes.

## CSS-Formatierung

CSS wird einheitlich gemäß dem CSS-Teil des [Google HTML/CSS Style Guide](https://google.github.io/styleguide/htmlcssguide.html) formatiert: zwei Leerzeichen, eine Deklaration je Zeile, getrennte Selektoren in Listen und Leerzeilen zwischen Regeln. Neue oder veränderte CSS-Dateien vor dem Commit formatieren:

```bash
npm run format:css
npm run format:css:check
```

`npm run check` erzwingt die Formatierung auch in CI. Der Formatter verändert keine Selektoren, Werte oder Deklarations- und Importreihenfolgen. Für Änderungen am tatsächlichen Layout zusätzlich `npm run test:visual` ausführen; Formatierung allein darf keine UI-Änderung verursachen.

## Änderungen und Dokumentation

Bei einem PR die Gesamtheit aller enthaltenen Commits auf Dokumentationsbedarf prüfen und nur tatsächlich betroffene aktuelle `.md`-Dateien aktualisieren. Eine gesonderte Änderung pro Commit oder Patch ist nicht nötig. Ist keine Dokumentation betroffen, muss das weder im Commit noch im PR begründet werden. **Die PR-Beschreibung ist optional und darf leer bleiben**; GitHub Actions prüft ihren Inhalt nicht. Nur `CHANGELOG.md` enthält Änderungshistorie; der Release-Workflow erzeugt diese aus den Commits. In normalen Entwicklungsänderungen Changelog, Versionsnummer, Release-Quellmanifest und Release-Teststatus nicht manuell ändern. Beide READMEs inhaltlich synchron halten und neue Funktionen in die vorhandene Struktur integrieren, nicht als Nachtrag anhängen. [Projektregeln](../AGENTS.md), [Release-Workflow](RELEASE_WORKFLOW.md).

Der statische `npm run check` prüft Dokumentationslinks und ausgewählte Inkonsistenzen; fachliche Richtigkeit muss beim Review gegen den Code geprüft werden. `docs/TESTSTATUS.md` beschreibt den vom Release-Workflow erzeugten Prüfstand, **keine** stets aktuellen CI-Resultate. Lokale Läufe und Prüfgrenzen in der Abgabe ausweisen, nicht in diesem Release-Snapshot.

## Tests

- `npm run check`: Syntax, Imports, Sprachdateien, Links, Deploymentregeln.
- `npm test`: Unit- und Integrationstests ohne Browser (OpenSSL für einzelne TLS-Tests).
- `npm run test:browser`: Playwright/Chromium für isolierte UI-Komponenten und die vollständige Anwendung einschließlich echter History/Reload (nicht im DOM-only-Modus).
- `npm run test:visual`: lokale Aufnahmen mit Überlauf- und Interaktionsprüfungen. PR-CI vergleicht Basis und Merge-Kandidat mit demselben Browser; Geometrie- und Pixeländerungen benötigen eine gezielte Freigabe. Details: [Visuelle Tests](DESIGNSYSTEM_VISUELLE_TESTS.md).
- `npm run verify`: `npm run check && npm test`.

Screenshotdateien für die README aus der tatsächlich laufenden Anwendung mit geeigneten Demo-Daten erstellen. Keine generierten Ersatzbilder, keine Aufnahmefehler als Dokumentationsbilder übernehmen. Bei visuellen Änderungen die [Design- und Abnahmeregeln](DESIGNSYSTEM_ENTWICKLUNG.md) beachten. Chromium-Emulation ist kein Ersatz für Safari/iOS-/Android-Hardware.

Für Reviews und Projektbewertungen gilt der [Bewertungsmaßstab](BEWERTUNGSMASSSTAB.md); lokale Teilergebnisse sind kein neuer Release-Teststatus.
