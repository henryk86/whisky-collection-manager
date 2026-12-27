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

### Dev Container für VS Code

Als Alternative zur nativen Entwicklungsumgebung kann das Repository in einem
Linux-Dev-Container geöffnet werden. Voraussetzung auf dem Host sind Docker
(z. B. Docker Desktop mit Linux-Containern unter Windows), VS Code und die
Erweiterung **Dev Containers** (`ms-vscode-remote.remote-containers`).

1. Das Repository in VS Code öffnen.
2. In der Befehlspalette (`F1`) **Dev Containers: Reopen in Container** wählen.
3. Den ersten Image-Build und die automatische Installation mittels `npm ci`
   abwarten. Der erste Build benötigt Internetzugang und mehrere GB Speicher.
4. Ein Terminal in VS Code öffnen. Dort können die normalen Projektbefehle
   ohne separate Installation auf dem Host ausgeführt werden:

   ```bash
   npm run check
   npm test
   npm run test:browser
   npm run test:browser:webkit
   WHISKY_BROWSER_ENGINE=webkit node --test tests/browser/performance-startup.test.js
   WHISKY_BROWSER_ENGINE=firefox node --test tests/browser/photo-viewer-zoom.test.js
   npm run test:visual
   npm run test:a11y
   python3 -B -m unittest discover -s tests/unit -p '*_test.py'
   ```

Der Container verwendet Node.js 26, Linux-Systemwerkzeuge für die
Integrationstests, Chromium, Firefox und WebKit aus der zum npm-Lock passenden
Playwright-Installation sowie den Accessibility-Auditor axe-core in der
CI-Version. Der visuelle Test erhält automatisch den passenden
Chromium-Pfad. Windows-spezifische Persistenztests, GitHub-Release-Gates und
Produktions-Docker-Tests benötigen weiterhin ihre jeweiligen Umgebungen.
Bei Änderungen der npm-Abhängigkeiten `npm ci` im Container ausführen; bei
Änderungen der Playwright-Version oder des Dev-Container-Images zusätzlich
**Dev Containers: Rebuild Container** wählen.

Der Quellcode bleibt im geöffneten Arbeitsverzeichnis des Hosts. Für
`node_modules` verwendet der Container ein separates Docker-Volume; dadurch
bleiben native Windows-Installationen unverändert. Der Container benutzt
keinen gemounteten Docker-Socket und startet weder Produktionsdienste noch die
App automatisch. Die bisherige lokale `.env` und die Daten im Arbeitsverzeichnis
werden nicht automatisch geändert oder isoliert: für unabhängige Testdaten
eine separate Arbeitskopie oder einen eigenen `WHISKY_DATA_DIR` verwenden,
unter Linux mit entsprechenden Pfaden.

Für den Entwicklungsserver einmal `npm start` ausführen und beenden, danach
`npm run dev` verwenden. VS Code leitet die Standardports 3100 (HTTP, falls
aktiviert) und 3543 (HTTPS) lokal weiter; vorhandene TLS- und Host-Prüfungen
bleiben unverändert. Native Startbefehle und die Produktions-Docker-Installation
sind weiterhin möglich.

#### OpenPGP-signierte Git-Commits

Git kann im Container oder weiterhin auf dem Host verwendet werden. VS Code
unterstützt die Weiterleitung des GPG-Agenten; GnuPG ist im Dev-Container-Image
installiert. Der private Schlüssel bleibt auf dem Host.

Unter Windows benötigt die Weiterleitung natives GnuPG (Gpg4win/Kleopatra).
Die allein mit Git for Windows gelieferte GPG-Umgebung in Git Bash reicht dafür
nicht aus. Eine funktionierende Git-Bash-Installation muss nicht entfernt werden.

1. Gpg4win installieren und VS Code vollständig schließen. Eine neue
   Windows-PowerShell öffnen und mit `Get-Command gpg` prüfen, dass natives
   GnuPG gefunden wird.
2. Mit `gpg --list-secret-keys --keyid-format long` prüfen, ob der vorhandene
   Signaturschlüssel verfügbar ist. Falls nicht, den bestehenden Schlüssel
   aus Git Bash sicher exportieren und in Gpg4win importieren. Temporäre
   private Schlüsseldateien ausschließlich außerhalb des Repositorys und
   Containers aufbewahren und nach erfolgreichem Import entfernen. Es ist
   kein neuer Schlüssel und keine erneute Registrierung bei GitHub nötig.
3. In der Windows-PowerShell den Agenten starten und prüfen:

   ```powershell
   gpgconf --launch gpg-agent
   gpg-connect-agent "KEYINFO --list" /bye
   ```

4. VS Code aus dieser PowerShell mit `code .` im Repository starten und
   den Dev Container öffnen. Falls das Image noch kein GnuPG enthält, einmal
   neu bauen. Die Einstellung **Forward WSL Services** muss nicht deaktiviert
   werden; die Signierung wurde mit aktivierter Einstellung erfolgreich geprüft.
5. Falls der öffentliche Schlüssel im Container fehlt (auch nach einem Rebuild
   möglich), in der Windows-PowerShell im Repository exportieren:

   ```powershell
   $key = git config --get user.signingkey
   gpg --armor --output wcm-signing-public.asc --export $key
   ```

   Im Container importieren und die temporäre öffentliche Datei entfernen:

   ```bash
   gpg --import wcm-signing-public.asc
   rm wcm-signing-public.asc
   ```

6. Im Container die Konfiguration und Signierung prüfen:

   ```bash
   git config --get user.signingkey
   git config --get commit.gpgsign
   echo "WCM signing test" | gpg --local-user "$(git config --get user.signingkey)" --clearsign
   ```

   Nach dem nächsten regulären Commit mit `git log -1 --show-signature`
   und nach dem Push mit dem GitHub-Status **Verified** kontrollieren.

Falls Git auf einen Windows-spezifischen GPG-Programmpfad verweist, im
Container die globale Git-Konfiguration auf `gpg` setzen:

```bash
git config --global gpg.program gpg
```

Repository-lokale Git-Einstellungen werden mit dem Host geteilt und sollten
nicht auf einen nur im Container gültigen Pfad umgestellt werden.

Bei `No secret key` trotz importiertem öffentlichen Schlüssel zunächst die
Agent-Weiterleitung prüfen: `gpg-connect-agent 'KEYINFO --list' /bye` und
`ps -ef | grep '[g]pg-agent'` im Container sowie die GPG-Meldungen unter
**Dev Containers: Show Container Log**. Ein lokaler Agent ohne Schlüssel
ist kein Nachweis einer funktionierenden Weiterleitung. VS Code vollständig
schließen und aus der PowerShell mit funktionierendem Gpg4win erneut öffnen;
ein erneuter Rebuild oder Schlüsselimport ist nicht grundsätzlich erforderlich.
Die genaue Ursache eines zuvor beobachteten Weiterleitungsfehlers wurde nicht
abschließend festgestellt. Falls die Weiterleitung nicht funktioniert, können
Commits weiterhin auf dem Host signiert werden. Die Commit-Signierung muss
nicht deaktiviert werden.

Weitere Hinweise:
[Git-Zugangsdaten in Dev Containers](https://code.visualstudio.com/remote/advancedcontainers/sharing-git-credentials).

### Lokale Umgebungskonfiguration

Starthelfer und Server verwenden den nativen Node.js-Parser für `.env`. Bereits gesetzte Prozessvariablen (auch leere Werte) haben Vorrang. Innerhalb der Datei gilt die letzte Zuweisung eines Namens; Werte mit einem literalen `#` in Anführungszeichen setzen. Bei einem Update von Versionen vor 1.30.1 insbesondere unquotierte `#` in Werten und doppelte Zuweisungen prüfen: Der frühere Parser behielt `#` im Wert und verwendete die erste Zuweisung. Docker Compose und die Installationsskripte verwenden eigene Parser; für gemeinsam genutzte Dateien gilt die [portable Syntax](DOCKER_BACKUP.md#portable-env-syntax).

### HTTP-Komprimierung

Standardmäßig aktiv (auch ohne Reverse-Proxy). Mit `HTTP_COMPRESSION_ENABLED=false` in der nativen `.env` bzw. in der Compose-`.env` abschalten; Container danach neu erstellen, den nativen Server neu starten. Die mitgelieferte Nginx-Konfiguration überlässt die Komprimierung der Anwendung. Eigene Proxys sollen insbesondere keine Authentifizierungs-, Kopplungs- oder Backup-Antworten nachträglich komprimieren.

Brotli und gzip werden asynchron mit moderaten Stufen verarbeitet; auf schwacher Hardware sind Antwortzeit, CPU- und Speicherbedarf gegen die eingesparte Übertragungsmenge abzuwägen. Zum Vergleich `Accept-Encoding: identity`, `gzip` und `br` mit derselben Sammlung anfordern. Details zu Cache- und Download-Verträgen siehe [API](API.md#http-antwortkomprimierung).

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
- Alle `help.*`-Texte gehören in `public/locales/help/<Sprache>.json`. Für jede registrierte Sprache ist ein vollständiger Hilfekatalog nötig. Die Hilfeseite liest diese Schlüssel mit `helpText` über den gemeinsamen Übersetzer. Der Menüeintrag `navigation.help` und die kontextbezogenen Hilfen anderer Ansichten bleiben im allgemeinen Katalog. Beim Ergänzen von Themen und Schritten die Reihenfolge und Anzahl in `HELP_TOPICS` bzw. `HELP_GUIDES` und die Schrittzahlen der Anleitungen abgleichen.
- Sprachtexte: `public/locales/de.json` und `en.json`, im Renderer `t(key)`; in Fachlogik stabile englische IDs und vorhandene fachbezogene Konstanten statt Anzeigenamen verwenden. Benutzereingaben unverändert als Text-/Attributdaten an den RenderPlan binden; nicht vorab HTML-escapen oder später dekodieren. Keine fest einkodierten GUI-Texte. CSV/XLSX verwenden dieselben Kataloge serverseitig über `server/exports/localization.js`, andere benutzerlesbare Exporte die aktive UI-Sprache. Anzeigewerte über die gemeinsamen Formatierer in `shared/display-format.js` (UI: `public/js/ui/format.js` und `formatNumber` aus i18n) lokalisieren: vollständige Kalenderdaten DE `DD.MM.YYYY`, EN `DD MMM YYYY` mit Großbuchstaben; Geldbeträge in der Anzeige mit zwei Nachkommastellen und nachgestelltem Währungscode. Jahreszahlen und Identifikatoren nicht gruppieren. CSV-Zahlen bleiben ungegruppiert und erhalten ihre gespeicherte Präzision, XLSX-Zahlen bleiben numerische Zellen. Gespeicherte IDs, Originalinhalte und Backup-/Importformate nicht lokalisieren. Die Prüfung `check-i18n.js` erkennt unter anderem bekannte fest einkodierte deutsche Anzeigetexte; sie ist keine vollständige Spracherkennung.
- Gemeinsame Fachregeln und Komponenten zuerst in den bestehenden zuständigen Modulen suchen (siehe [Architektur](ARCHITEKTUR.md#gemeinsame-fachregeln-und-internationalisierung)). Keine parallelen Klassifikationen, Statusdefinitionen oder Editoren einführen. Unabhängige Vertrauensgrenzen bleiben auch bei gemeinsamen Validierungsfunktionen erhalten.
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

**JSDoc-Vertrag (Englisch)**

- Alle benannten Funktionen, Methoden, Accessors, Arrow-Funktionen und Objekthandler im Produktiv-/Werkzeugcode: Zweck, jeder `@param` mit korrektem Namen/Typ/Erklärung, `@return` bei Rückgabewert, ggf. `@throws`, Einheiten, Nullwerte, Nebenwirkungen, Vertrauensgrenzen. Defaults als optionale Parameter; keine erfundenen Typen, Namenswiederholungen, Platzhalter oder Mindestlänge.
- Vorhandene Shared-/JSDoc-Fachtypen verwenden, wiederverwendbare Strukturen am zuständigen Modul definieren. Unbekannte externe Werte eingrenzen; Typen an Rückgabepfaden/Aufrufstellen prüfen. RenderPlan ist kein HTML-String. Keine pauschalen Casts, Unterdrückungen oder projektweiten Typänderungen für Einzelfehler.
- Anonyme Inline-Callbacks ohne eigene Schnittstelle benötigen keinen Block. `tests/`: lokale Helfer/Test-Doubles ohne vollständige JSDoc zulässig; vorhandene Tags syntaktisch korrekt, keine falschen/doppelten Parameter. Nicht offensichtliche wiederverwendbare Helfer dokumentieren; Assertions/Abdeckung unverändert.
- `check:jsdoc`: Vollständigkeit, Platzhaltermuster, Exportverträge und Testtags. `check-js-types.js` / `npm run check:jsdoc:all`: semantisches `checkJs` aller projekteigenen Produktiv-/Werkzeugmodule (auch neue Dateien), keine Tests. Kein Nachweis vollständiger Typsicherheit oder fachlicher Korrektheit.
- Node-Typen als gepinnte Dev-Abhängigkeit; `types/browser-vendors.d.ts` für tatsächlich genutzte APIs absolut importierter Browser-Bibliotheken, bei Updates prüfen.
- Der lokale QR-Encoder (`public/js/vendor/qrcode/`) ist eine browserfähige Adaption von `qrcode-terminal` und liegt außerhalb von npm-Audit/Dependabot. `provenance.json` dokumentiert Upstream-Version, Quellen, Lizenzen, Anpassungen und SHA-256-Prüfsummen (Text mit LF-Zeilenenden). `npm run check` prüft die vollständige lokale Dateiliste und deren Integrität offline. Bei Aktualisierungen die neue Originalversion separat aus dem npm-Registry-Archiv beziehen, Quell- und Lizenzänderungen prüfen, die ESM-Adaption nachvollziehen, Upstream- und lokale Hashes bewusst aktualisieren und `node scripts/check-vendor-qrcode.js --upstream <entpacktes-package-Verzeichnis>` ausführen. QR-Erzeugung und Scan/Kopplung mit den bestehenden Browser- und Unit-Tests erneut prüfen. Die Integritätsprüfung erkennt lokale Abweichungen, ersetzt aber keine regelmäßige Prüfung der Upstream-Version und Sicherheitsmeldungen.

- Leerzeilen zwischen Funktionen/Methoden; keine starre Zeilenlänge. Literale, Schlüssel, URLs, Selektoren und RegExps nicht durch Zeilenfortsetzungen aufteilen.

Acorn: AST für HTML-Template-/JSDoc-Prüfung und JS-Formatter (unveränderter Syntaxbaum). TypeScript nur lokale CLI `tsc --noEmit`, keine Compiler-API. Neue JSDoc-Funktionstypen: Pfeilsyntax. Nicht automatisch prüfbare Google-Konventionen im Review kontrollieren.

## Zeilenenden

Textdateien: LF auf allen Plattformen (`.gitattributes`, `.editorconfig`, VS Code `files.eol`); vorhandenes CRLF bei Bedarf umstellen. Keine Textnormalisierung binärer Dateien.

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

- Dokumentationsbedarf für den gesamten PR prüfen; nur tatsächlich betroffene aktuelle Markdown-Dateien ändern. Kein Pflichtnachtrag je Commit/Patch, keine Begründung ohne Dokumentationsbedarf. PR-Beschreibung optional, CI prüft sie nicht.
- READMEs synchron halten; Funktionen in vorhandene Struktur integrieren. Historie, Version, Changelog, Release-Manifest und Teststatus verwaltet der Release-Workflow, nicht die normale Entwicklung.
- `npm run check`: Links und ausgewählte Inkonsistenzen; fachlicher Abgleich im Review. Lokale Ergebnisse/Prüfgrenzen in Abgabe, nicht in release-generiertem `docs/TESTSTATUS.md`.

[Projektregeln](../AGENTS.md) · [Release-Workflow](RELEASE_WORKFLOW.md)

## Tests

- `npm run check`: Syntax, Imports, Sprachdateien, Links, Deploymentregeln.
- `npm test`: Unit- und Integrationstests ohne Browser (OpenSSL für einzelne TLS-Tests).
- `npm run test:browser`: Playwright/Chromium für isolierte UI-Komponenten und die vollständige Anwendung einschließlich echter History/Reload (nicht im DOM-only-Modus).
- `npm run test:visual`: lokale Aufnahmen mit Überlauf- und Interaktionsprüfungen. PR-CI vergleicht Basis und Merge-Kandidat mit demselben Browser; Geometrie- und Pixeländerungen benötigen eine gezielte Freigabe. Details: [Visuelle Tests](DESIGNSYSTEM_VISUELLE_TESTS.md).
- `npm run verify`: `npm run check && npm test`.

Screenshotdateien für die README aus der tatsächlich laufenden Anwendung mit geeigneten Demo-Daten erstellen. Keine generierten Ersatzbilder, keine Aufnahmefehler als Dokumentationsbilder übernehmen. Bei visuellen Änderungen die [Design- und Abnahmeregeln](DESIGNSYSTEM_ENTWICKLUNG.md) beachten. Chromium-Emulation ist kein Ersatz für Safari/iOS-/Android-Hardware.

Für Reviews und Projektbewertungen gilt der [Bewertungsmaßstab](BEWERTUNGSMASSSTAB.md); lokale Teilergebnisse sind kein neuer Release-Teststatus.

## Collection-Schemaänderungen

Neue dauerhaft gespeicherte Collection-Funktionen (auch optionale Einstellungen wie eigene Kategorien) erfordern eine bewusste Erhöhung der JSON-`schemaVersion`, getrennt von der Anwendungsversion. Im selben Änderungssatz sind Seed, Typdefinition, Validierung, Migration, Split-Dateien, Journal-Recovery, Backup/Restore, API- und Architektur-Dokumentation und Migrationstests aufeinander abzustimmen. Historische Versionen und ihre Rückwärtskompatibilität dürfen nicht durch pauschale Versionsersetzungen verändert werden.
