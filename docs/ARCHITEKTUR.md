# Architektur

## Überblick

WhiskyCollectionManager besteht aus einem Node.js-Server und nativen Browser-ES-Modulen ohne Datenbank, Frontend-Framework oder Build-Schritt. Die Oberfläche verwendet gemeinsame UI-Renderer und CSS-Tokens. Darstellung, UI-Zustand, Fachregeln und Persistenz sind getrennt.

| Bereich | Zuständigkeit |
|---|---|
| `public/app.js`, `public/js/navigation/`, `public/js/events.js` | Browserstart, Routing, History, delegierte Aktionen |
| `public/js/views/` | Datenbindung und Komposition der Fachansichten |
| `public/js/features/` | Fachcontroller und seitenübergreifende Funktionen, einschließlich Schnellerfassung |
| `public/templates/` | HTML- und SVG-Struktur der UI |
| `public/js/ui/`, `public/styles/` | Designsystem, Dialoge, Widgets, 3D-Renderer, Fachstyles |
| `public/js/domain/` | Abgeleitete Anzeige-/Analyseberechnungen |
| `public/locales/de.json`, `en.json` | Übersetzungsschlüssel und Sprachvarianten |
| `server/app.js`, `server/http/` | Zentraler HTTP-Einstieg, Sicherheitsprüfungen, Header, statische Dateien |
| `server/routes/` | Fachlich gruppierte HTTP-Endpunkte und gemeinsamer API-Dispatcher |
| `server/services/` | Server-Anwendungsfälle und Schreibabläufe |
| `server/domain/`, `shared/` | Validierung und DOM-freie Fachlogik |
| `server/storage/` | JSON-Dateien, atomare Schreibvorgänge, Migration beim Laden |
| `worker/` | Geplante Backups |
| `scripts/`, `tests/` | Setup, CI, Release, Unit-/Integration-/Browsertests |

## Backend-Routen und Vertrauensgrenzen

`server/app.js` prüft Host, Herkunft schreibender Anfragen und Sitzungsberechtigung vor der API-Weiterleitung. Version, Sitzungsstatus, Login und Logout sind wie dokumentiert öffentlich; der Passwortwechsel und die Benutzerverwaltung unterliegen ihren eigenen Sitzungsregeln. Die CORS-Ausnahme für den Bildimport umgeht die Loginpflicht nicht. Der interne Backup-Worker wird über seinen eigenen Token im Backup-Service autorisiert.

`server/routes/index.js` registriert die Fachmodule und führt die erste zu HTTP-Methode und Pfad passende Route aus. Literalpfade wie `/api/warehouse/furniture/bulk` stehen vor konkurrierenden ID-Pfaden. Die Routen sind nach Anwendungsfall aufgeteilt:

| Modul in `server/routes/` | Zuständigkeit |
|---|---|
| `system.js` | Version und Healthcheck |
| `auth.js` | Sitzungen, Passwörter, Benutzerverwaltung |
| `collection.js` | Sammlung, Abfüllungen, Flaschen, Fotos, Dokumente und CSV-/XLSX-Listenexport |
| `quick-capture.js` | Kopplung, Geräte-Heartbeats, Warteschlange physischer Flaschen und Sitzungsende |
| `tastings.js` | Verkostungen, externe Verkostungen und Flights |
| `warehouse.js` | Räume, Möbel, Fächer, Raumtransfer und Flaschenzuweisungen |
| `distilleries.js` | Destillerieverzeichnis und Geokodierung |
| `settings.js` | Sammlungseinstellungen und gespeicherte Ansichten |
| `staged-images.js` | Temporäre Bildübergabe für den externen Import |
| `backups.js` | Backup-Profile, Aufträge, ZIP-Export, Archivdownloads und interner Worker-Endpunkt |
| `recovery.js` | ZIP-Upload, Entsperren, Vorschau, Download und Wiederherstellung |

Die Fachmodule definieren Pfad, Methode, Metadaten und Serviceaufruf gemäß `contract.js`. Der Dispatcher verarbeitet JSON, lässt binäre Uploads direkt zum zuständigen Service durch, setzt ETags und State-Delta-Antworten und behandelt JSON-, Inline- und Download-Antworten einheitlich. Fachvalidierung, Berechtigungen für administrative Backup-/Kontenoperationen und Persistenz verbleiben in den Services und den darunterliegenden Schichten. Nur der Dispatcher liest Revisionskennungen direkt aus den Stores. Fachrouten schreiben keine Daten selbst. Services, Domain-, Storage- und HTTP-Hilfsmodule importieren keine Routen.

## Persistenz

- `collection.json`: **Schema 10**, Abfüllungen, physische Flaschen, Fotos/Nachweise als Metadaten, abfüllungsbezogene Verkostungen unter `bottlings[].tastings[]`, optionale `tags: string[]` direkt an Abfüllungen und physischen Flaschen. Der Tag-Katalog wird abgeleitet; globale Änderungen einschließlich gespeicherter Filter erfolgen in einer Collection-Transaktion.
- `settings.json`, `tastingFlights.json`, `distilleries.json`: jeweils **Schema 1**; `externalTastings.json`: **Schema 2**. Sammlungseinstellungen, externe Verkostungen, Flights und Destillerien liegen in getrennten Dateien. Die Sammlungs-API führt die fünf Dateien zu einer vollständigen Sammlung zusammen.
- `warehouse.json`: **Schema 1**, Räume, Möbel, Fächer und Zuweisungen anhand stabiler IDs; getrennt von der Sammlung.
- `user.json`: optionale Login- und Kontenverwaltung; nicht im Repository veröffentlichen.
- `.wcm-quick-capture.json` direkt unter `WHISKY_DATA_DIR`: atomar geschriebene, befristete Kopplungen und Flaschenwarteschlangen, Zugangsdaten ausschließlich als Hashes. Diese Datei liegt außerhalb von `data/`, `images/` und `documents/` und ist nicht Bestandteil des Sammlungs-ZIP-Backups. Bereits gespeicherte Flaschen und Fotos werden regulär gesichert.
- Fotos, Dokumente und lokale Modell-Dateien liegen in eigenen Verzeichnissen. Listenexporte enthalten keine Bilddateien; vollständige ZIP-Backups umfassen die gespeicherten Dateien.
- Schreibzugriffe werden validiert und serialisiert; Bestandsdateien werden über `shared/durable-files.js` atomar aktualisiert: temporäre Datei schreiben, Datei synchronisieren, veröffentlichen, Elternverzeichnis synchronisieren (POSIX). Referenzierte Medien werden vor den zugehörigen JSON-Metadaten veröffentlicht. Bei einer nachträglichen Synchronisationsstörung dürfen bereits referenzierte neue Dateien nicht gelöscht werden. API-Clients können ETags für Revalidierung und optionale State-Deltas verwenden (siehe [API](API.md)).

- Dateiübergreifende Sammlungsänderungen verwenden ein dauerhaftes Redo-Journal (`.collection-transaction.json`). Vor weiteren Zugriffen wird eine unterbrochene Veröffentlichung vollständig wiederholt. Fehlende oder widersprüchliche Teildateien werden nicht durch leere Daten ersetzt. Einzeldateiänderungen benötigen kein Journal. Ein bestätigter Daten-Commit bleibt auch bei fehlgeschlagener Journalbereinigung erfolgreich; fehlende Dauerhaftigkeit und ausstehende Veröffentlichung werden separat gemeldet.

- Die vollständige Wiederherstellung nutzt `restore-validation.js`, eine exklusive Anfrage-Sperre (`restore-gate.js`) und ein persistentes Zwei-Phasen-Protokoll (`restore-transaction.js`). Vor Initialisierung der Stores wird eine unterbrochene Transaktion entweder zurückgesetzt oder abgeschlossen. Der Commit-Marker wird erst nach Veröffentlichung und Synchronisation aller drei Datenverzeichnisse geschrieben. Die ursprünglichen Daten bleiben bis dahin erhalten. Voraussetzung ist ein lokales Dateisystem mit unterstütztem Verzeichnis-`fsync` und genau eine schreibende App-Instanz.

**Aktuelle Datenkompatibilität:** Schema 10 ist das gegenwärtige Format. Der Upgrader in `server/storage/migrations.js` unterstützt ältere Schemas. Bei Schema 1–4 werden frühere sensorische/Verkostungsdaten **nicht** in `tastings[]` übernommen; bei Schema 5 bis 9 bleiben vorhandene Verkostungen und Metadaten erhalten. Schema 9 lagert Destillerien aus. Schema 10 ergänzt die optionale Zusatzbezeichnung in Abfüllungen und externen Verkostungen. Schema 7 ergänzt `purchaseEvidence` als optionale Kennzeichnung von Kaufnachweisen. Der Quellstand enthält dazu Tests. Es gibt nach Projektvorgabe **keine erhaltenswerten produktiven Altbestände**, für die eine verlustfreie Migration von Schema 1–4 vorgesehen wäre. Bei späterer Produktivnutzung Datenmigration und Restore ausdrücklich neu bewerten.

## Browser und Datenfluss

Benutzeraktion → delegierte Events/UI-Zustand → `public/js/api.js` → HTTP-Routen → Services → Domain/Storage → API-Antwort → DOM-Abgleich. Ein Mutationsergebnis kann optional ein revisionsgebundenes State-Delta enthalten; bei nicht passender Revision lädt der Browser die Ressource erneut.

Die zentrale Modal-Verwaltung kontrolliert verschachtelte Dialoge, Fokus, Escape und die Hintergrund-Scrollposition. Fachansichten erhalten ihre jeweiligen Daten und Dialogaktionen, nicht eine zweite globale Modalverwaltung. Datenabhängige Lageransichten (Möbel- und Mehrfachverwaltung, Fachinhalt, Flaschenvorschau) registrieren eine aktuelle Renderprojektion anhand ihrer ursprünglichen IDs. Beim Ressourcen-Refresh und beim Wiederherstellen eines übergeordneten Dialogs wird diese Projektion per DOM-Abgleich aktualisiert. Eingabeformulare bleiben dagegen unverändert im Modal-Stack erhalten.

### Geräteübergreifende Schnellerfassung

`public/js/features/quick-capture-client.js` kapselt die kontobezogene lokale Kopplungsinformation, die API-Aufrufe und die Übergabe neu gespeicherter Flaschen. `quick-capture-header.js` besitzt den einzigen periodischen Abfragezyklus pro sichtbarem App-Tab. `public/app.js` synchronisiert ihn mit dem Lebenszyklus der Anwendung und leitet vollständige Warteschlangen an die bedarfsgeladene `quick-capture.js` weiter. Diese verantwortet den Erfassungseditor, die Kopplungsaktionen, lokale Fotoaufträge und deren Bearbeitungsschutz. `quick-capture-qr.js` erzeugt Kopplungslinks und QR-Codes lokal.

Auf anderen Seiten wird nur der kompakte Status angefordert; die Schnellerfassungsseite verwendet denselben Zyklus mit vollständiger Warteschlange für Editor und Header. Die nächste reguläre Abfrage beginnt zwei Sekunden nach Abschluss der vorherigen. Abfragen werden nach fünf Sekunden abgebrochen, bei verborgenem Tab ausgesetzt und beim Sichtbarwerden neu gestartet. Routen-, Kopplungs- und Anmeldewechsel invalidieren ausstehende Antworten. Bestätigte Original-Uploads laufen getrennt von der optionalen Bildbearbeitung; ausstehende lokale Fotos bleiben an die konkrete Flaschen-ID gebunden.

`server/services/quick-capture.js` prüft die Kontozuordnung, die Rolle, das Geräte-Token und den Sitzungsablauf bei jedem Zugriff. Die beiden GET-Endpunkte sind Heartbeats, aber keine Aktivität für die Login-Inaktivitätsfrist. Sitzungsdaten werden bei unveränderter Dateisystemidentität (Gerät, Inode, Größe, Änderungszeiten) wiederverwendet; Schreiboperationen erhalten isolierte Kopien. Die gefilterte Warteschlange wird für dieselbe Sitzung und Sammlungsrevision wiederverwendet. Eine geänderte Revision oder Sitzungsdatei erzwingt die erneute Prüfung der referenzierten Flaschen. Die Erreichbarkeit wird pro Geräte-Token im Prozessspeicher geführt (15 Sekunden); die aktive Flasche des Smartphones wird weiterhin aktuell aus Sammlung und Lager projiziert. Es gibt keine dauerhaft offene Verbindung, die ein Restore blockiert.

Weitere Details: [Schnellerfassung](SCHNELLERFASSUNG.md), [API](API.md#geräteübergreifende-schnellerfassung).

### Lokale Bearbeitungsentwürfe

Der gemeinsame Bearbeitungsschutz (`public/js/ui/edit-guard.js`) koordiniert das Verlassen lokaler Entwürfe. Der jeweilige Controller besitzt die fachliche Validierung, den Originalzustand und die Persistenz. Er meldet Änderung, laufende Speicherung, eine mögliche Speicheraktion und Verwerfen an den Schutzmechanismus. Modalteilnehmer sind an die konkrete Dialoginstanz gebunden; verschachtelte Dialoge behalten ihre ursprünglichen DOM-Knoten einschließlich Dateieingaben. Die Navigation führt einen gewünschten Routenwechsel erst nach Freigabe aus. Interne History-Einträge besitzen einen Index, damit ein abgelehnter Browser-Zurück-/Vorwärts-Wechsel ohne zusätzlichen History-Eintrag zurückgenommen werden kann. `beforeunload` verwendet die native Browserwarnung, wenn ein Entwurf geändert oder eine Speicherung aktiv ist; sie garantiert insbesondere auf Mobilgeräten keine Wiederherstellung nach Prozessabbruch.

## Externe UI-Templates

HTML und SVG werden ausschließlich unter `public/templates/` gepflegt,
fachlich gruppiert (z. B. `backups/`, `warehouse/`, `components/`, `icons/`,
`dialogs/`). `public/index.html` bleibt der Einstiegspunkt. Neue
JavaScript-Strings mit Markup sind unzulässig. Der gemeinsame Loader
`public/js/ui/templates.js` löst relative Namen wie
`loadTemplates('backups/backups.html')` zentral auf und lädt die Fragmente
einmal pro Modul. Im Browser liefert ein Renderer einen unveränderlichen RenderPlan.
`composeMarkup` kombiniert RenderPläne, `materialize` klont die statische
DOM-Struktur und setzt Werte als Text, Attribute oder untergeordnete Nodes.
`replaceContent`, `appendContent` und `replaceElement` montieren die Nodes.
Die Dateien werden ohne Build-Schritt vom lokalen HTTP-Server ausgeliefert.

Ein Fragment beginnt mit `<!-- wcm-template:fragmentName -->` und endet mit
`<!-- /wcm-template -->`. `{{text:name}}` bindet Text, `{{t:domain.key}}`
eine Übersetzung. `{{content:name}}` fügt einen untergeordneten RenderPlan
oder einen skalaren Text ein. `{{attr:name}}` bindet einen skalaren Wert
in einem Attribut; `{{attrs:name}}` erwartet ein strukturiertes Objekt aus
Attributnamen und Werten. `{{tag:name}}` ist für validierte strukturelle
Tag-Varianten vorgesehen. Dynamische Daten werden nicht als HTML geparst.
Browser und Node erzeugen dieselben RenderPläne. Die Anwendung montiert ausschließlich native DOM-Knoten. UI-Assertions materialisieren RenderPläne mit dem produktiven Renderer in Chromium; DOM-Tests prüfen Elemente, Attribute, Textinhalte und Formulareigenschaften direkt. Isolierte Komponenten und Interaktionen werden asynchron in den Playwright-Browsertests geprüft, ohne HTML-Serialisierung oder synchronen Testworker. Reine Daten-, Zustands- und ViewModel-Tests bleiben browserfrei. Dynamische Text- und Attributwerte bleiben literal; nur statische HTML-Entitäten werden vom Browser geparst. Bindungen erhalten fachliche Namen.

Die Hauptansichten bereiten Auswahldaten, Filterergebnisse, Geometrie und
abgeleitete Kennzahlen in `public/js/views/models/` auf. ViewModels verändern
keine Quelldaten und erzeugen keine DOM-Knoten. Wiederverwendbare Fachlogik
verbleibt in den Domänenmodulen; `profile-model.js` bereitet den
Backup-Profildialog vor. Views formatieren und binden die vorbereiteten Werte.
Controller koordinieren Navigation, Ereignisse, API-Aufrufe und den Lebenszyklus
zustandsbehafteter Komponenten. Lagerverwaltung trennt Auswahl, Rauminteraktion,
WebGL-Szenen, Inspektionsdialoge und Speicheränderungen. Der Fotoeditor trennt
Entwurf, Vorschau, Werkzeuge, Bildquellen, Export und Speicherung innerhalb
seiner lokalen Sitzung. Modulgrenzen folgen fachlichen Verantwortlichkeiten,
nicht starren Datei- oder Funktionslängen.

`npm run format:html` formatiert die externen Templates mit LF-Zeilenenden.
`npm run check` prüft die Formatierung, HTML-freie JavaScript-Literale,
zentrale Ablage, ausgeglichene Tags, Bindungspositionen, Fragmentreferenzen,
Slot-Bindungen und Übersetzungsschlüssel.

## Sicherheit und Betrieb

Optionale Anmeldung mit Administrator-/Nutzerrollen und Passwörtern als scrypt-Hashes; Sitzungen über HTTP-Cookies. Host-/CSRF-Prüfungen und HTTPS schützen schreibende Operationen. `server/domain/login-attempts.js` reserviert die Kapazität für asynchrone Passwortprüfungen je Konto und direkter Peer-IP. Der Dispatcher prüft die Autorisierung nach dem JSON-Parsing erneut. Statische Dateien werden über kanonische Pfade auf ihren Auslieferungsbereich begrenzt; private Datenverzeichnisse bleiben von der öffentlichen Dateiauslieferung ausgeschlossen. Fotos werden ausschließlich als Rasterdateien mit privatem Cache ausgeliefert. WCM ist für privates LAN oder VPN vorgesehen, nicht für direkte Internetfreigaben. Backup-Schlüssel und Datenverzeichnis getrennt vom Checkout halten. Siehe [Anmeldung](ANMELDUNG.md), [Docker/Backup](DOCKER_BACKUP.md) und [Release-Workflow](RELEASE_WORKFLOW.md).

## Änderungen sicher einbauen

1. Datenformate: `shared/types.js`, `server/domain/validation.js`, Normalisierung, Export/Import und ggf. Migration gemeinsam prüfen.
2. Neue API: Routen, Services, Fehlercodes, deutsche/englische Übersetzungen und Integrations-/Browsertests abstimmen.
3. Neue UI: bestehende Renderer aus [Designsystem](DESIGNSYSTEM.md) nutzen; fachspezifische Geometrie lokal lassen.
4. Dokumentation des **aktuellen** Vertrags bei tatsächlicher Betroffenheit im gesamten PR aktualisieren; einzelne Commits benötigen keine eigene Dokumentationsänderung (siehe [Entwicklung](ENTWICKLUNG.md)).


### Bedarfsgerechter Anwendungsstart

Der Navigationscontroller (`public/js/navigation/controller.js`) unterscheidet den bewussten Einstieg in die Sammlung über Logo oder Menü (erste Paginierungsseite, Scrollposition oben) von der Rückkehr aus Abfüllungsdetails (zuletzt gewählte Paginierungsseite). Filter, Sortierung, Darstellungsmodus und gespeicherte Ansicht werden dabei nicht zurückgesetzt. Browser-Zurück/-Vorwärts und Direktaufrufe mit Suchparametern übernehmen den Sammlungsmodus und die Seitennummer aus der URL. Ein neuer Einstieg ohne Suchparameter verwendet den persönlichen, lokal gespeicherten Sammlungsmodus. Die abfüllungsbezogene Verkostungsübersicht führt über ihren Rücklink zur allgemeinen Verkostungsübersicht.

Persönliche Darstellungspräferenzen (Sammlungsmodus, Kachel-/Tabellenansicht, Tabellenspalten) sind von den serverseitig gespeicherten Ansichten getrennt. Das Laden und temporäre Anpassen einer gespeicherten Ansicht verändert die persönlichen Präferenzen nicht. „Standard“ setzt Filter, Sortierung und Seitennummer zurück und stellt die persönlichen Darstellungspräferenzen wieder her. Namensdialoge und aktive Auswahlzustände werden erst nach bestätigter Persistenz geändert. Ein unklarer Schreibausgang wird durch erneutes Lesen der gespeicherten Ansichten geprüft, bevor derselbe Entwurf erneut übermittelt wird.

Der Composition Root (`public/app.js`) verdrahtet die Controller. `js/navigation/route-loader.js` besitzt den Lebenszyklus des Seitenwechsels. Die bisherige Seite bleibt bis zur synchronen Montage der fertig vorbereiteten Zielansicht sichtbar, ist jedoch vorübergehend inert. `js/resources/manager.js` verwaltet vollständige Ressourcen und Projektionen mit getrennten Publikationsrevisionen. `js/resources/definitions.js` definiert die Datenanforderungen der Routen. `js/events/action-loader.js` löst die an den tatsächlichen Handlergruppen deklarierten Aktionsabhängigkeiten auf. Gleichzeitige HTTP-GETs werden zusammengeführt. Bei Mutationen und Sitzungswechseln werden ausstehende Cache-GETs abgebrochen, verspätete Antworten auch bei einem nicht wirksamen Abbruch verworfen. Ein Session-Wechsel verwirft sämtliche privaten Snapshots und ausstehende Mutationsdeltas. Der Direktaufruf einer Abfüllung verwendet eine getrennte Detailressource; die vollständige Sammlung wird erst für entsprechende Aktionen oder Übersichtsseiten geladen. Die Lagerorte werden separat angefragt und können unabhängig von der ersten Detailanzeige eintreffen oder fehlschlagen. Ein fehlgeschlagener Abruf ist nicht mit einer fehlenden Zuordnung gleichzusetzen. Routen- und Sitzungswechsel verhindern die Veröffentlichung verspäteter Ergebnisse. Auch die Anmelde- und Passwortansicht suspendiert den Ressourcen- und Render-Lebenszyklus unabhängig von einem Wechsel des Sitzungstokens; erst die explizite Rückkehr in die Anwendung setzt ihn fort.

Die Ressourcenanforderungen werden pro Route festgelegt. Hilfe benötigt keine Sammlungsressource; Karte und Einstellungen lesen eigene, getrennte Projektionen. Die Lagerverwaltung nutzt ihre bestehende Flaschenprojektion einschließlich der Vorschaufakten. Inventarnummern werden serverseitig einzeln aufgelöst. Sammlung, Verkostungen und reguläre Analysen verwenden die vollständige Sammlung für ihre clientseitige Suche, Filterung und Planung; nur Versicherungsdokumentation und Flight-Detailansichten mit einem Plan benötigen zusätzlich die Lagerressource (Flights ohne Plan nicht). Eingabeaktionen laden gegebenenfalls weitere Daten erst bei Bedarf. Teilprojektionen werden niemals als vollständige Sammlung in den Anwendungszustand übernommen. Der Lagerabruf validiert die kombinierte Revision von Sammlung und Lager, wenn keine vollständige Sammlung vorliegt.

Sammlung, Lager, Karte, Einstellungen, Detaildaten und Detail-Lagerorte werden mit serverseitigen Revisionsstempeln versehen. Die Stempel enthalten die Server-Instanz, eine monoton geordnete Beobachtung und den jeweiligen Store-ETag. Der Client übernimmt die Herkunftsrevision auch bei HTTP 304, Kopien und validierten State-Deltas. Eine neu beobachtete Revision macht widersprüchliche Snapshots unbrauchbar; benötigte Ressourcen werden erneut validiert, verspätete ältere Antworten dürfen den zuletzt beobachteten Stand nicht zurücksetzen. Das ist keine Live-Synchronisation zwischen Geräten: Ohne Anfrage kennt der Client fremde Änderungen nicht. Abfüllungs-, Flaschen-, Verkostungs-, Flight-, Lager- und Einstellungen-Editoren erfassen deshalb zusätzlich einen starken Datensatzvalidator. Der Destillerieeditor lädt den Validator gezielt für den betroffenen Eintrag, statt den ganzen Katalog damit zu vergrößern. Die Prüfung per `If-Match` erfolgt im serialisierten Schreibvorgang. Bei HTTP 412 wird nicht automatisch überschrieben. Abfüllungs- und Flascheneditoren bieten eine Drei-Wege-Zusammenführung mit expliziter Wahl bei widersprüchlichen Feldern; danach muss erneut gespeichert werden. Andere Datensätze bleiben unabhängig bearbeitbar. Die API-Verträge und der Kompatibilitätsmodus sind in [API](API.md) dokumentiert.


Der Server bereitet vor dem Öffnen des HTTP-/HTTPS-Listeners einen inhaltsadressierten Snapshot der Anwendungsressourcen vor. Er protokolliert die Zahl der übernommenen und neu erfassten Dateien sowie die Vorbereitungsdauer. Ein privates Manifest speichert die Zuordnung zwischen Quellpfad und Dateidentität, Inhalts-Hash und Snapshot-Identität. Stimmen reguläre Quell- und Snapshot-Dateien einschließlich ihrer Dateisystemrevision mit dem Manifest überein, werden ihre vorhandenen Blobs ohne erneutes vollständiges Lesen oder Hashen genutzt. Abweichungen und ein ungültiges Manifest führen zur erneuten Erfassung. Die Asset-Bytes liegen in einem privaten, reproduzierbaren Dateicache (`.wcm-build-cache` unter dem Datenroot), nicht dauerhaft im Prozessspeicher. Die Blobs werden anhand ihres Inhalts validiert und atomar publiziert. Nur die kleine HTML-Einstiegsdatei wird im Speicher gehalten. Beim Initialisieren des aktuellen Builds werden alte Blobs entfernt; wie für die JSON-Persistenz ist ein einzelner Serverprozess pro Datenroot vorgesehen. Der HTML-Einstieg bleibt revalidierungspflichtig; JavaScript, Stylesheets, Templates, Übersetzungen und eingebundene Bibliotheken unter `/build/<sha256>/` sind unveränderlich. Unversionierte URLs bleiben kompatibel. Nach einem Serverneustart mit geändertem Build erkennt der Lazy-Loader bei einem Ladefehler über `/build/current` den ersetzten Build und bietet eine bewusste Aktualisierung an, statt ungefragt Formularinhalte zu verwerfen. Private Ressourcen gehören nicht zum Build-Snapshot. Nur der explizite Entwicklungsstart (`npm run dev`) liefert die Browser-Ressourcen direkt vom Dateisystem mit `Cache-Control: no-store`; er erstellt und verändert keinen Build-Snapshot. Die Zugriffskontrollen bleiben erhalten.

Fotos können über `?variant=display` oder `?variant=thumb` als WebP-Anzeigevarianten abgerufen werden. Die Anzeigegröße folgt der Sammlungseinstellung (Standard 1600 px); Vorschaubilder sind auf maximal 480 px begrenzt. Originale, Freistellungen und Bearbeitungen bleiben unverändert und werden weiterhin für die bisherigen Export- und Editorpfade genutzt. Sharp (mit npm-plattformspezifischen Binärpaketen) erzeugt Varianten in einem kurzlebigen, zeitlich begrenzten Node-Kindprozess lokal bei Bedarf, mit maximal zwei parallelen Konvertierungen, einer begrenzten Warteschlange und einem flüchtigen 64-MiB-Cache sowie einem privaten, persistenten WebP-LRU-Cache (`.wcm-photo-cache`, maximal 512 MiB und 8192 Dateien). Die Schlüssel umfassen Quellinhalt, Konvertierungsrezept mit tatsächlich installierter Sharp-Version und Anzeigegröße. Ein atomar publizierter, separat auf 8192 Referenzen begrenzter Index ordnet die Quell-Dateisystemrevision einem Inhalts-Hash zu. Persistente Treffer benötigen damit auch nach einem Neustart keine Originalbytes. Ein niedriger priorisierter, sequentieller Hintergrundlauf bereitet zunächst Vorschaubilder und danach größere Varianten vor. Er startet nach dem Start, nach Import/Restore und bei geänderter Anzeigegröße; bei Foto- oder Bearbeitungsdateien nur für den betroffenen Besitzer. Die Vorbereitung traversiert ausschließlich die aktuell angezeigten Foto-Referenzen der Sammlung und des Lagers; nicht referenzierte Dateien werden nicht durchsucht. Die Vorverarbeitung lässt 20 % des Datei- und Bytebudgets frei und verdrängt keine Vordergrund-Einträge. Vier der maximal 24 Konvertierungsslots bleiben für Vorschaubilder reserviert; diese werden bevorzugt abgearbeitet. Bei voller Warteschlange wird ein vorhandenes exaktes oder kleineres Derivat verwendet, andernfalls wird kurz auf Kapazität gewartet. Dauerhafte Überlast liefert HTTP 503 mit `Retry-After`, nicht ein großes Original. Sichtbare fehlgeschlagene Varianten werden im Browser höchstens zweimal mit 2 und 4 Sekunden Abstand erneut angefragt. Ein dauerhaft fehlgeschlagenes Bild behält danach die statische Flaschensilhouette. Der native Bildfehler verrät keinen HTTP-Status, weshalb diese begrenzte Wiederholung auch andere Bildfehler umfasst. Fehlender Konverter, GIF, nicht unterstützte Quellen oder tatsächliche Konvertierungsfehler behalten den privaten Original-Fallback. Die reproduzierbaren Varianten sind nicht Bestandteil der Sicherungen; sie überleben Neustarts und können jederzeit gelöscht oder erneut erzeugt werden. Überholte Derivate werden durch das LRU-Limit verdrängt. Der Docker-Build und die Windows-CI prüfen die WebP-Funktion von Sharp. Native Installationen benötigen keine separat installierte Bildsoftware; die npm-Installation enthält die passenden Binärpakete. Bei fehlgeschlagener Installation oder Konvertierung gilt der private Original-Fallback.
