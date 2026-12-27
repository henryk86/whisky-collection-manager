# Architektur

## Überblick

Node.js-Server, native Browser-ES-Module, JSON-Persistenz; kein Frontend-Framework oder Build-Schritt. Getrennte Darstellung, UI-Zustand, Fachlogik und Speicherung.

| Bereich | Zuständigkeit |
|---|---|
| `public/app.js`, `public/js/navigation/`, `public/js/events.js` | Browserstart, Routing, History, delegierte Aktionen |
| `public/js/views/` | Datenbindung und Komposition der Fachansichten |
| `public/js/features/` | Fachcontroller und seitenübergreifende Funktionen, einschließlich Schnellerfassung |
| `public/templates/` | HTML- und SVG-Struktur der UI |
| `public/js/ui/`, `public/styles/` | Designsystem, Dialoge, Widgets, 3D-Renderer, Fachstyles |
| `public/js/domain/` | Abgeleitete Anzeige-/Analyseberechnungen |
| `public/locales/de.json`, `en.json` | Gemeinsame Oberflächentexte einschließlich des Menüeintrags Hilfe |
| `public/locales/help/<Sprache>.json` | Die Hilfeseite importiert beim ersten Aufruf nur den aktiven Sprachkatalog. Weitere Aufrufe im selben Dokument nutzen den Modulcache. |
| `server/app.js`, `server/http/` | Zentraler HTTP-Einstieg, Sicherheitsprüfungen, Header, statische Dateien |
| `server/routes/` | Fachlich gruppierte HTTP-Endpunkte und gemeinsamer API-Dispatcher |
| `server/services/` | Server-Anwendungsfälle und Schreibabläufe |
| `server/domain/`, `shared/` | Validierung und DOM-freie Fachlogik |
| `server/storage/` | JSON-Dateien, atomare Schreibvorgänge, Migration beim Laden |
| `worker/` | Geplante Backups |
| `scripts/`, `tests/` | Setup, CI, Release, Unit-/Integration-/Browsertests |

## Backend-Routen und Vertrauensgrenzen

`server/app.js`: Host-, Origin- und Sitzungsprüfung vor API-Dispatch. Version, Sitzungsstatus, Login und Logout sind öffentlich; Passwortwechsel/Benutzerverwaltung sitzungsgebunden. Bildimport-CORS umgeht keine Anmeldung; Backup-Worker mit separatem Service-Token.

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

- Fachrouten: Pfad, Methode, Metadaten, Serviceaufruf (`contract.js`); keine direkten Store-Zugriffe oder Schreibvorgänge.
- `server/http/compression.js`: zentrale Aushandlung und asynchrone Streaming-Komprimierung (Brotli-Qualität 3, gzip-Level 4); explizite Route-Opt-ins, unveränderte Fach-ETags, `Vary` und getrennte Build-Validatoren. Kein Kompressionscache und kein vollständiges Einlesen statischer Dateien.
- Dispatcher: JSON-Parsing, direkte Weitergabe binärer Uploads, ETags/State-Deltas, JSON-/Inline-/Download-Antworten; liest Store-Revisionen.
- Services und tiefere Schichten: Fachvalidierung, administrative Berechtigungen, Persistenz. Keine Routen-Imports.

## Persistenz

- `collection.json`: **Schema 14**, Abfüllungen, physische Flaschen, Fotos/Nachweise als Metadaten, abfüllungsbezogene Verkostungen unter `bottlings[].tastings[]`, optionale `tags: string[]` direkt an Abfüllungen und physischen Flaschen. Der Tag-Katalog wird abgeleitet; globale Änderungen einschließlich gespeicherter Filter erfolgen in einer Collection-Transaktion.
- `settings.json`, `tastingFlights.json`, `distilleries.json`: jeweils **Schema 1**; `externalTastings.json`: **Schema 2**. Sammlungseinstellungen, externe Verkostungen, Flights und Destillerien liegen in getrennten Dateien. Die Sammlungs-API führt die fünf Dateien zu einer vollständigen Sammlung zusammen. Die optionale Whiskyregion gehört zur produzierenden Destillerie. Bei fehlendem Feld darf die Herkunftsmigration den Katalogwert übernehmen. Ein gespeicherter Leerstring gilt auch beim Neustart als ausdrücklich leere Region.
- `warehouse.json`: **Schema 1**, Räume, Möbel, Fächer und Zuweisungen anhand stabiler IDs; getrennt von der Sammlung.
- `user.json`: optionale Login- und Kontenverwaltung; nicht im Repository veröffentlichen.
- `data/capture-profiles.json`: Unabhängig versioniertes Sidecar, aktuell Schema 1 `{schemaVersion: 1, profilesByUser: {<accountId>: [...]}}`, mit verlustfreier Leseunterstützung für das historische unversionierte Kontomap-Format. Bestehende Daten werden beim Lesen nicht umgeschrieben; eine bestätigte Mutation veröffentlicht das neue Format atomar. Die Restore-Vorprüfung meldet beschädigte Profile als `captureProfilesDamaged`, macht die Sammlung aber nicht davon abhängig: Dieselben Bytes werden übernommen. Abgelehnt wird nur ein Pfad, der keine reguläre Datei ist. Lesen und Schreiben verwenden dieselbe Grenze `MAX_CAPTURE_PROFILE_BYTES` (4 MiB), damit jeder bestätigte Stand wieder lesbar ist. Im Live-Betrieb bleiben ungültige einzelne Profile isoliert und als Original-JSON ausdrücklich reparierbar; syntaktisch beschädigte Dateien bleiben unangetastet und sperren die Profilverwaltung sowie die davon abhängige Kategorien- und Kontolöschung (503 `api.errors.captureProfilesStorageInvalid`), nicht die Fotoerfassung. Die Kontolöschung bereinigt eigene Profile vor Abschluss. Bestandteil vollständiger Backups, unabhängig von Kopplungsdatei und Collection-Schema 14.
- `.wcm-quick-capture.json` direkt unter `WHISKY_DATA_DIR`: atomar geschriebene, befristete Kopplungen und Flaschenwarteschlangen, Zugangsdaten ausschließlich als Hashes. Diese Datei liegt außerhalb von `data/`, `images/` und `documents/` und ist nicht Bestandteil des Sammlungs-ZIP-Backups. Bereits gespeicherte Flaschen und Fotos werden regulär gesichert.
- Fotos, Dokumente und lokale Modell-Dateien liegen in eigenen Verzeichnissen. Listenexporte enthalten keine Bilddateien; vollständige ZIP-Backups umfassen die gespeicherten Dateien.
- Schreibzugriffe werden validiert und serialisiert; Bestandsdateien werden über `shared/durable-files.js` atomar aktualisiert: temporäre Datei schreiben, Datei synchronisieren, veröffentlichen, Elternverzeichnis synchronisieren (POSIX). Referenzierte Medien werden vor den zugehörigen JSON-Metadaten veröffentlicht. Bei einer nachträglichen Synchronisationsstörung dürfen bereits referenzierte neue Dateien nicht gelöscht werden. API-Clients können ETags für Revalidierung und optionale State-Deltas verwenden (siehe [API](API.md)).

- Der Collection-Store hält neben dem bestätigten Bestand die kanonischen JSON-Texte seiner fünf Dateien im Arbeitsspeicher. Beim ersten Schreiben nach dem Laden baut er die Vergleichsbasis aus dem geladenen Bestand auf. Bei einem Dateiaustausch, einer Cache-Invalidierung oder einem Veröffentlichungsfehler verwirft er sie. Jede neue Arbeitskopie wird vor der Veröffentlichung als vollständiger Snapshot validiert und serialisiert. Nur nach bestätigter Veröffentlichung übernimmt der Store Snapshot und Texte gemeinsam.
- Bei Metadatenänderungen an bestehenden Abfüllungen und physischen Flaschen kopiert der Store innerhalb der gemeinsamen Schreibwarteschlange nur den bearbeiteten Datensatz tief. Bei einer Abfüllung gehören ihre Flaschen und Verkostungen dazu. Bei einer einzelnen Flasche ersetzt der Store lediglich deren Eintrag in einer flach kopierten Abfüllung mit eigener Flaschenliste. Unveränderte Daten bleiben intern gemeinsam genutzt. Die Bearbeitung erhält unabhängige Referenzdaten, der Cache eine eigene Kopie des bearbeiteten Datensatzes. Bei einer neuen Inventarnummer werden Nummernhistorie und Zähler im selben Vorgang aktualisiert. Die vollständige Validierung und die dauerhafte Veröffentlichung gelten auch für diese Änderungen. Allgemeine Mutationen wie Neuanlage und Löschung arbeiten mit einer vollständigen privaten Kopie.
- Für das Collection-Delta vergleicht der Server die gespeicherten Felder mit der bisherigen Version. Fassanteile gehen nur als Anzahl ein. Anzeigenamen und Bearbeitungs- und Löschprüfwerte berechnet er für die geänderten oder neuen Datensätze einschließlich ihrer Untereinträge. Die vollständige Leseantwort verwendet dieselben Projektionsfunktionen.

- Dateiübergreifende Sammlungsänderungen verwenden ein dauerhaftes Redo-Journal (`.collection-transaction.json`). Vor weiteren Zugriffen wird eine unterbrochene Veröffentlichung vollständig wiederholt. Fehlende oder widersprüchliche Teildateien werden nicht durch leere Daten ersetzt. Einzeldateiänderungen benötigen kein Journal. Ein bestätigter Daten-Commit bleibt auch bei fehlgeschlagener Journalbereinigung erfolgreich; fehlende Dauerhaftigkeit und ausstehende Veröffentlichung werden separat gemeldet.

- Die vollständige Wiederherstellung nutzt `restore-validation.js`, eine exklusive Anfrage-Sperre (`restore-gate.js`) und ein persistentes Zwei-Phasen-Protokoll (`restore-transaction.js`). Vor Initialisierung der Stores wird eine unterbrochene Transaktion entweder zurückgesetzt oder abgeschlossen. Der Commit-Marker wird erst nach Veröffentlichung und Synchronisation aller drei Datenverzeichnisse geschrieben. Die ursprünglichen Daten bleiben bis dahin erhalten. Voraussetzung ist ein lokales Dateisystem mit unterstütztem Verzeichnis-`fsync` und genau eine schreibende App-Instanz.

**Migration** (`server/storage/migrations.js`):

| Schema | Vertrag |
|---|---|
| 1–4 | Alte Sensorik/Verkostungen werden nicht in `tastings[]` übernommen; keine erhaltenswerten produktiven Altbestände für diese Formate vorgesehen |
| 5–9 | Vorhandene Verkostungen und Metadaten bleiben erhalten; Schema 7 ergänzt `purchaseEvidence`, Schema 9 lagert Destillerien aus |
| 10 | Optionale Zusatzbezeichnung in Abfüllungen und externen Verkostungen; externes Verkostungs-Sidecar Schema 2 |
| 11 | Optionale Angaben zu Label, Abgefüllt für, Zielmarkt und Standardsortiment; individuelle Flaschennummer |
| 12 | Mehrere Destillationsjahre und exakte Destillationsdaten, kompatible Einzelwertprojektion |
| 13 | Optionale Fassanteile und Lieferbelege |
| 14 | Optionale selbst verwaltete Kategorien in `settings.customCategories` mit stabilen IDs; alle alten Sammlungen werden verlustfrei migriert |

WCM wird bereits produktiv genutzt. Migrationen und Rollback bei betroffenen Upgrades anhand gesicherter Kopien produktiver Bestände abnehmen. Aktuelle praktische Nachweise und offene Grenzfallprüfungen: [Technische Prüfungen](TECHNISCHE_SCHULDEN.md).

## Browser und Datenfluss

Benutzeraktion → delegierte Events/UI-Zustand → `public/js/api.js` → HTTP-Routen → Services → Domain/Storage → API-Antwort → DOM-Abgleich. Ein Mutationsergebnis kann optional ein revisionsgebundenes State-Delta enthalten; bei nicht passender Revision lädt der Browser die Ressource erneut.

Die Profil-Erweiterung der Schnellerfassung bleibt lazy geladen: `features/quick-capture-profiles.js` steuert Entwurf, Kamera und Persistenz, `features/quick-capture/profile-fields.js` rendert bestehende Formularcontrols ohne eigene Datenabfrage und `shared/capture-profile-entry.js` konvertiert geprüfte Profilwerte unabhängig von DOM und Browser in Abfüllungs-, Flaschen- und Lagerdaten. Die konfigurierbaren Felder bleiben ausschließlich in `shared/capture-profiles.js` definiert, ihre Grenzwerte in `shared/collection-field-rules.js`. Profilaktionen und Formereignisse werden delegiert an die aktive `.quick-capture-page` sowie den gemeinsamen `#modal-root` gebunden und bei Routenwechsel oder Kontowechsel entfernt. Nicht zu Profilen gehörende Aktionen (z. B. Bildeditor und Kopplung) laufen durch die vorhandene globale Ereignisbehandlung. Eine neue dokumentweite Capture-Phase wird nicht eingerichtet.

Die optionale Profil-Erfassung lädt Collection und Lager bei Bedarf über `requestCachedJson()` mit den vorhandenen Revisionsvalidatoren. Nach einem bestätigten Flaschen-POST führt `loadResources()` das serverseitige Zustandsdelta auf den validierten Katalog zurück; bei konkurrierender Änderung, fehlender Delta-Basis oder unbestätigter Revision wird über den gemeinsamen HTTP-Cache neu validiert. Der ursprüngliche vollständige Collection-GET zusätzlich zum Routen-Refresh entfällt. Der allgemeine Resource-Manager bleibt für die übrigen Seiten zuständig; sein Domain-Revision-Validator verhindert, dass dort ein veralteter Katalog als aktuell gilt. Für die Standard-Kopplung werden weiterhin weder Collection noch Lager vorab geladen. Der Lagerzuweisungspfad bleibt eine separate, revisionsgesicherte Mutation; bei erneutem Speichern wird dieselbe bestätigte Flaschen-ID verwendet.

Zentrale Modal-Verwaltung (`public/js/ui/modal.js`): Stack, Fokus, Escape, Hintergrund-Scrollposition und gemeinsame Bestätigungsverwaltung einschließlich asynchroner Operationen. Die asynchrone Aktionsbestätigung (`confirmAction()`) schließt erst nach erfolgreicher Persistenz; Fehlversuche bleiben korrigierbar. Die reine Entscheidungsbestätigung (`confirm()`) gibt die Benutzerentscheidung vor dem nachfolgenden Fachaufruf zurück. Lager-Möbel-/Fach-/Mehrfachansichten und Flaschenvorschauen registrieren ID-basierte Renderprojektionen; Ressourcen-Refresh und Rückkehr zum übergeordneten Modal aktualisieren sie per DOM-Abgleich. Eingabeformulare bleiben im Stack unverändert.

### Gemeinsame Fachregeln und Internationalisierung

Abfüllungs- und Flaschenfelder werden an denselben Grenzen validiert, unabhängig davon, ob ein Wert aus dem normalen Editor, einer Schnellerfassungs-Profilvorgabe oder direkt aus der API stammt. `shared/collection-field-rules.js` bündelt den Zahlen- und Datumsvertrag sowie die Form der festen Profilwerte; `shared/capture-profiles.js` enthält nur den konfigurierbaren Feldkatalog. Die produktiven Formulare und `server/domain/normalization.js` importieren diesen gemeinsamen Vertrag. Die Schreibvalidierung erfolgt bei neuen/ausdrücklich geänderten Werten; Lesbarkeit und Teiländerungen älterer Datensätze bleiben erhalten. Die Freigabe des Shared-Moduls in `server/http/static-files.js` ist für den immutable Build erforderlich. `shared/capture-profile-references.js` prüft die unabhängig gespeicherten Profilvorgaben gegen die aktuellen Kategorien, Destillerien und Lagerfächer. Die API schreibt Profil-Sidecars innerhalb von `collection-store.runExclusive`; `settings.updateCategories` prüft in `collection-store.change` alle Konten vor dem Entfernen einer Kategorie. Beides nutzt dieselbe Mutationswarteschlange und verhindert dadurch Kategorie-/Profil-TOCTOU-Rennen. Die Validierung kopiert keine Flaschenlisten und lädt das Lager nur bei tatsächlichen Fachvorgaben. Andere Lagerlöschvorgänge können ältere Fachvorgaben invalidieren; diese bleiben dann als reparierbare Profil-Einträge lesbar und dürfen nicht unsichtbar zur Erfassung verwendet werden.

| Modul | Vertrag |
|---|---|
| `shared/bottle-status.js` | Stabile englische Flaschenstatus- und Volumentyp-IDs, Übersetzungsschlüssel |
| `shared/collection-selectors.js` | Gemeinsame Flaschen- und Destilleriezuordnungen für Browser und Server |
| `server/domain/create-physical-bottle.js` | Gemeinsame Flaschenerzeugung innerhalb der bestehenden Sammlungsänderung, keine unabhängige Persistenz |
| `public/js/domain/countries.js`, `cask-classification.js` | Länderzuordnung und Fassklassifikation; gemeinsame fachliche Kategorien statt Anzeigezeichenketten |
| `shared/backup-targets.js`, `backup-control.js` | Gemeinsame Backup-Validierungs- und Kontrolldateifunktionen; Server und Worker prüfen weiterhin unabhängig |
| `public/js/features/media-io.js` | Gemeinsame Bildlade- und Dateikonvertierungsfunktionen |
| `public/js/ui/section-navigation.js` | Darstellung und Aktivierung der gemeinsamen Abschnittsnavigation |

Fachlogik liefert stabile sprachunabhängige IDs; Übersetzung und lokalisierte Formatierung erfolgen an der UI- oder Exportgrenze. CSV/XLSX übernehmen die aktive Sprache über `lang` und verwenden `server/exports/localization.js` mit den vorhandenen Katalogen. Benutzerinhalte, gespeicherte Fachwerte und wiederherstellbare Backup-Formate bleiben unverändert. Eingabealiase und ältere Filterwerte werden an der Eingabegrenze kompatibel aufgelöst. Die Browserpräferenzen für Sprache und Theme sind von Sammlungsdaten getrennt. Der Header-Button durchläuft Light, Dark und Auto (System), zeigt den gewählten Modus an und speichert ihn browserlokal. Auto folgt `prefers-color-scheme` auch während der Nutzung.

Versicherungsumfang: Der gemeinsame `openedBottleScope()`-Renderer wird sowohl
für Versicherungsreports als auch für die Finanzanalyse verwendet und verändert
nur den jeweils zugehörigen Zustand. Die grundlegende `eligible()`-Prüfung und
die kompakte `countInsuranceStock()`-Projektion bleiben in
`shared/bottle-status.js`: Dieses bereits eingebundene Modul benötigt keine
weiteren Imports. Ein Verschieben in `shared/insurance-inventory.js` würde die
Foto- und Datumsabhängigkeiten unnötig in die Einstellungen-Startladung ziehen.
Die fachliche Auswertung und ihre Exporte bleiben in `insurance-inventory.js`.

### Geräteübergreifende Schnellerfassung

| Modul | Aufgabe |
|---|---|
| `public/js/features/quick-capture-client.js` | Kontobezogene lokale Kopplungsdaten, API, Flaschenübergabe |
| `quick-capture-header.js` | Einziger Polling-Zyklus je sichtbarem Tab |
| `public/app.js` | Lebenszyklus, Weitergabe vollständiger Warteschlangen an bedarfsgeladenen Editor |
| `quick-capture.js` | Erfassungseditor, Kopplung, lokale Fotoaufträge, Bearbeitungsschutz |
| `quick-capture-profiles.js` | Bedarfsgeladene Eingabeprofile, Datenerfassung, stabiler Modal-EditParticipant und optionaler Foto-Upload; Standardprofil bleibt ohne eigenes Formular |
| `server/services/quick-capture-profiles.js` | Separater langlebiger Profilspeicher mit benutzerbezogenem `If-Match`/`editRevision`-Validator; legacy Body-Revision nur zur Kompatibilität |
| `shared/capture-profile-merge.js` | DOM-freie Drei-Wege-Zusammenführung anhand von Profil-ID, Feldoptionen und Feldreihenfolge; überschneidende Konflikte bleiben entscheidungspflichtig |
| `shared/capture-profile-references.js` | Gemeinsame DOM-freie Diagnose verschwundener Kategorie-, Destillerie- und Fachvorgaben; Identitäten werden nie automatisch umgedeutet |
| `quick-capture-qr.js` | Lokale Kopplungslinks/QR-Codes |
| `server/services/quick-capture.js` | Kontozuordnung, Rolle, Geräte-Token, Ablauf bei jedem Zugriff |

- Status-/Warteschlangenabfrage und Fristen: [API](API.md#geräteübergreifende-schnellerfassung). Routen-, Kopplungs- und Anmeldewechsel invalidieren ausstehende Antworten. Lokale ausstehende Fotos an Flaschen-ID binden; Original-Upload getrennt von optionaler Bearbeitung.
- Besitzerkontingente: vier Sitzungen je Konto, 32 für den gemeinsamen Gastbestand; keine globale Konkurrenz zwischen Konten. Verwaltungs-IDs sind von Geräteberechtigungen getrennt; Altsitzungen ohne ID bleiben ohne Datenmigration verwaltbar. Kontenlöschungen werden beim nächsten Zugriff auf den Sitzungsspeicher abgeglichen. Der gemeinsame Dialog verwendet kontobasierte Berechtigungen (Admin kontenübergreifend), keine Geräte-Token als Ersatz für die Anmeldung.
- Servercache: Sitzungsdaten nach Dateisystemidentität (Gerät, Inode, Größe, Änderungszeiten), isolierte Kopien für Schreibvorgänge; gefilterte Warteschlange nach Sitzung und Sammlungsrevision. Neue Revision/Datei erzwingt erneute Referenzprüfung. Aktive Smartphone-Flasche aktuell aus Sammlung/Lager projizieren.
- Erreichbarkeit im Prozessspeicher je Geräte-Token; keine dauerhafte Verbindung durch Restore-Gate. Die Schnellerfassung verwendet die gemeinsamen Fotokacheln, Galerie, Bildeditor und Löschbestätigung der Flaschendetails. Die lokale Upload-Warteschlange und der Bearbeitungsschutz bleiben erfassungsspezifisch. Der globale Theme-Controller gilt auch hier; das Theme ist eine lokale Browserpräferenz und kein Kopplungsmerkmal. [Bedienung](SCHNELLERFASSUNG.md).

### Lokale Bearbeitungsentwürfe

`public/js/ui/edit-guard.js`: gemeinsame Navigation-/Modal-Freigabe. Controller melden Originalzustand, Änderung, laufende Speicherung, Speicheraktion und Verwerfen; Fachvalidierung/Persistenz bleiben beim Controller. Teilnehmer an Dialoginstanz gebunden; verschachtelte Modals erhalten DOM-Knoten und Dateieingaben. History-Index ermöglicht Rücknahme abgelehnter Zurück-/Vorwärts-Wechsel ohne neuen Eintrag. `beforeunload` warnt bei Änderungen/laufender Speicherung; keine Wiederherstellungsgarantie nach Prozessabbruch (insbesondere mobil).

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

Fragmentgrenzen: `<!-- wcm-template:fragmentName -->` / `<!-- /wcm-template -->`.

| Slot | Wert |
|---|---|
| `{{text:name}}` | Text |
| `{{t:domain.key}}` | Übersetzung |
| `{{content:name}}` | RenderPlan oder skalarer Text |
| `{{attr:name}}` | Skalarer Attributwert |
| `{{attrs:name}}` | Strukturiertes Attributobjekt |
| `{{tag:name}}` | Validierte Tag-Variante |

Fachliche Slot-Namen; dynamische Werte literal, nie als HTML parsen. Nur statische HTML-Entitäten werden geparst. Node/Browser erzeugen identische RenderPläne. Chromium-UI-Tests prüfen native Nodes, Attribute, Texte und Formularwerte mit produktivem Renderer; asynchrone Komponenten-/Interaktionstests ohne HTML-Serialisierung/synchronen Worker. Daten-/Zustands-/ViewModel-Tests bleiben browserfrei.

- ViewModels (`public/js/views/models/`): Auswahldaten, Filter, Geometrie, Kennzahlen; keine DOM-Knoten oder Quelldatenmutation. `profile-model.js`: Backup-Profildialog.
- Views: Formatierung und Bindung. Controller: Navigation, Events, API, Komponentenlebenszyklen.
- Fachlogik in Domänenmodulen. Lager: Auswahl, Rauminteraktion, WebGL, Inspektionsdialoge, Speicherung getrennt. Fotoeditor: Entwurf, Vorschau, Werkzeuge, Quellen, Export, Speicherung. Modulgrenzen nach Fachverantwortung.

`npm run format:html` formatiert die externen Templates mit LF-Zeilenenden.
`npm run check` prüft die Formatierung, HTML-freie JavaScript-Literale,
zentrale Ablage, ausgeglichene Tags, Bindungspositionen, Fragmentreferenzen,
Slot-Bindungen und Übersetzungsschlüssel.

## Sicherheit und Betrieb

Sicherheitsgrenzen: [Anmeldung](ANMELDUNG.md), [Docker/Backup](DOCKER_BACKUP.md). `server/http/request-security.js` validiert die Host-Angabe und das Anfrageziel gemeinsam, bevor die Origin-Prüfung erfolgt. `server/domain/login-attempts.js` reserviert Passwortprüfkapazität je Konto/Peer-IP und liefert Wartehinweise für HTTP 429; Dispatcher autorisiert erneut nach JSON-Parsing. Kanonische Pfade begrenzen statische Auslieferung, private Daten bleiben ausgeschlossen; Fotos nur als Rasterdateien mit privatem Cache. Backup-Schlüssel/Daten außerhalb des Checkouts.

## Änderungen sicher einbauen

1. Datenformate: `shared/types.js`, `server/domain/validation.js`, Normalisierung, Export/Import und ggf. Migration gemeinsam prüfen.
2. Neue API: Routen, Services, Fehlercodes, deutsche/englische Übersetzungen und Integrations-/Browsertests abstimmen.
3. Neue UI: bestehende Renderer aus [Designsystem](DESIGNSYSTEM.md) nutzen; fachspezifische Geometrie lokal lassen.
4. Dokumentation des **aktuellen** Vertrags bei tatsächlicher Betroffenheit im gesamten PR aktualisieren; einzelne Commits benötigen keine eigene Dokumentationsänderung (siehe [Entwicklung](ENTWICKLUNG.md)).


### Bedarfsgerechter Anwendungsstart

Der Navigationscontroller (`public/js/navigation/controller.js`) unterscheidet den bewussten Einstieg in die Sammlung über Logo oder Menü (erste Paginierungsseite, Scrollposition oben) von der Rückkehr aus Abfüllungsdetails (zuletzt gewählte Paginierungsseite). Filter, Sortierung, Darstellungsmodus und gespeicherte Ansicht werden dabei nicht zurückgesetzt. Browser-Zurück/-Vorwärts und Direktaufrufe mit Suchparametern übernehmen den Sammlungsmodus und die Seitennummer aus der URL. Ein neuer Einstieg ohne Suchparameter verwendet den persönlichen, lokal gespeicherten Sammlungsmodus. Die abfüllungsbezogene Verkostungsübersicht führt über ihren Rücklink zur allgemeinen Verkostungsübersicht.

Die Sammlungsfilter verwenden fünf Bereiche: Allgemein, Fass & Reifung, Bestand & Kauf, Geschmacksprofil und Tags. Fassgruppen werden mit derselben Freitextklassifikation wie in der Tasting-Planung und Analyse abgeleitet. Mehrfachauswahlen innerhalb eines Feldes sind ODER-verknüpft; unterschiedliche Kriterien gelten gemeinsam. Bestandskriterien müssen dieselbe physische Flasche treffen. Fassnummer und Lagerort sind nur optionale Tabellenspalten, keine Filter. Die ursprüngliche Fassangabe bleibt unverändert. Erweiterte Kriterien werden optional in `filters.overviewFilters` gespeichert; ältere Ansichten bleiben lesbar. Lagerdaten werden für die Lagerortdarstellung bei Bedarf geladen.

Persönliche Darstellungspräferenzen (Sammlungsmodus, Kachel-/Tabellenansicht, Tabellenspalten) sind von den serverseitig gespeicherten Ansichten getrennt. Das Laden und temporäre Anpassen einer gespeicherten Ansicht verändert die persönlichen Präferenzen nicht. „Standard“ setzt Filter, Sortierung und Seitennummer zurück und stellt die persönlichen Darstellungspräferenzen wieder her. Namensdialoge und aktive Auswahlzustände werden erst nach bestätigter Persistenz geändert. Ein unklarer Schreibausgang wird durch erneutes Lesen der gespeicherten Ansichten geprüft, bevor derselbe Entwurf erneut übermittelt wird.

| Modul | Vertrag |
|---|---|
| `public/app.js` | Composition Root |
| `js/navigation/route-loader.js` | Seitenwechsel: bisherige Ansicht inert bis synchrone Montage des vorbereiteten Ziels |
| `js/resources/manager.js` | Vollständige Ressourcen/Projektionen mit getrennten Publikationsrevisionen; gleiche GETs zusammenführen |
| `js/resources/definitions.js` | Routen-Datenanforderungen |
| `js/events/action-loader.js` | Explizite Aktionsgruppen; Implementierung und Ressourcen erst bei Benutzung laden |

Die Mehrfachauswahl wird erst mit der Sammlungsansicht geladen. Die Aktionsmodule für Backup, Analyse, Import, Lager, Verkostungen und Fotoeditor werden erst bei einer zugeordneten Aktion geladen und wiederverwendet. Die exakte Registrierung wird mit den tatsächlich geladenen Handlern abgeglichen; nach asynchroner Vorbereitung prüft der Dispatcher weiterhin Route, Sitzung und Modal vor dem Ausführen der Aktion.

Mutationen/Sitzungswechsel brechen Cache-GETs ab; verspätete Antworten auch bei unwirksamem Abbruch verwerfen. Sitzungswechsel verwerfen private Snapshots und ausstehende Deltas. Anmeldung/Passwortansicht suspendiert Ressourcen-/Render-Lebenszyklus bis expliziter Rückkehr, auch ohne Tokenwechsel. Routen-/Sitzungswechsel verhindern verspätete Publikation. Abfüllungsdirektaufruf: eigene Detailressource, separate Lagerorte; fehlgeschlagene Lagerabfrage ist keine fehlende Zuordnung.

| Route / Aktion | Ressource |
|---|---|
| Hilfe, Schnellerfassung | Kein vollständiger Sammlungsabruf für den Routenstart. Die Profilsuche lädt die Sammlung bei Bedarf. |
| Karte, Einstellungen, Fassanteile | Je eigene Projektion über `/api/collection/map`, `/api/collection/settings` bzw. `/api/cask-participations` |
| Lager | Flaschenprojektion inkl. Vorschaufakten; ohne volle Sammlung kombinierte Lager-/Sammlungsrevision validieren |
| Inventarnummer | Serverseitige Einzelauflösung |
| Sammlung, Verkostungen, reguläre Analysen | Vollständige Sammlung |
| Datenqualität und Versicherungsdokumentation | Zusätzlich Lager zur Prüfung der Zuordnungen |
| Physische Flaschen in der Sammlungsübersicht | Zusätzlich Lager bei eingeblendeter Lagerortspalte oder Sortierung nach Lagerfach |
| Flight-Details | Zusätzlich Lager bei geplanten Flights oder vorhandenen Planpositionen |
| Eingabeaktionen | Weitere Daten bei Bedarf |

Teilprojektionen niemals als vollständige Sammlung publizieren.

**Revisionen:** Serverinstanz, monotone Beobachtungsreihenfolge und Store-ETag für Sammlung, Lager, Karte, Einstellungen, Details und Detail-Lagerorte. Herkunftsrevision auch bei HTTP 304, Kopien und State-Deltas übernehmen. Neue Revision invalidiert widersprüchliche Snapshots; ältere Antworten dürfen Stand nicht zurücksetzen. Keine Live-Synchronisation ohne Anfrage.

**Editoren:** Starke Datensatzvalidatoren für Abfüllungen, Flaschen, Verkostungen, Flights, Lager, Einstellungen; Destillerievalidator gezielt laden. `If-Match` im serialisierten Schreibvorgang prüfen; HTTP 412 ohne automatisches Überschreiben. Abfüllungs-/Flascheneditor: Drei-Wege-Zusammenführung, explizite Entscheidung bei Feldkonflikt, erneut speichern. Andere Datensätze bleiben bearbeitbar. [API-Verträge](API.md).


### Build-Ressourcen

- Vor HTTP-/HTTPS-Listener: inhaltsadressierten Snapshot vorbereiten; Anzahl übernommener/neuer Dateien und Dauer protokollieren.
- Privates Manifest: Quellpfad, Dateisystemidentität/-revision, Inhalts-Hash, Snapshot-Identität. Unveränderte reguläre Quell-/Snapshot-Dateien ohne erneutes Lesen/Hashen übernehmen; Abweichung/ungültiges Manifest neu erfassen.
- `.wcm-build-cache`: reproduzierbare private Blobs, Inhaltsvalidierung und atomare Publikation; nur HTML-Einstieg im Speicher. Alte Blobs beim Start entfernen; ein Serverprozess pro Datenroot.
- Sprachdateien im Build-Snapshot ohne JSON-Formatierungsleerraum serialisieren; Quelltexte bleiben unverändert. Manifestidentität berücksichtigt die Serialisierungsregel, Inhalts-Hashes und ETags beziehen sich auf die ausgelieferten Bytes.
- HTML revalidieren; `/build/<sha256>/` für JS, CSS, Templates, Übersetzungen und Bibliotheken unveränderlich. Unversionierte URLs kompatibel. Keine privaten Ressourcen im Snapshot.
- Lazy-Load-Fehler nach Build-Wechsel: `/build/current` prüfen und Aktualisierung anbieten, keine ungefragte Entwurfsverwerfung.
- Nur `npm run dev`: direkte Dateiauslieferung, `Cache-Control: no-store`, kein Snapshot-Aufbau/-Schreiben; Zugriffsschutz unverändert.

### Fotoressourcen

Der Abfüllungs- und Flascheneditor sammelt native Dateiauswahlen in einem formulargebundenen Entwurf (`features/forms/media-selection.js`). Die gemeinsame Foto-/Dokumentdarstellung liegt in `ui/bottle-attachments.js`; Originalaufbereitung, automatische Korrektur, Freistellung und Upload verwenden dieselben Funktionen wie die Detailseite. Ein Entwurf hält lokale Blob-URLs und bereitet Bilder seriell vor. Verschachtelte Modals behalten den Entwurf; endgültiges Schließen gibt die Ressourcen frei. Die Flaschen-/Abfüllungserstellung und einzelne Anhangs-POSTs nutzen stabile optionale Erstellungs-UUIDs. Bereits bestätigte Schritte werden beim erneuten Speichern ausgelassen. Die Persistenz mehrerer Anhänge ist nicht atomar; Teilerfolge bleiben gespeichert und unbestätigte Anhänge im geöffneten Formular. Ein Entwurf überlebt keinen Seitenreload. Die Erstellungsidentität folgt den typ- und eigentümerbezogenen ID-Gültigkeitsbereichen aus der [API-Dokumentation](API.md#dateien--nachweise); typübergreifende Nachschlagefunktionen dürfen keine sammlungsweite UUID-Eindeutigkeit voraussetzen.

Darstellungsvertrag, Cache, Konvertierung und Fehlerfälle: [Anzeigevarianten](PHOTO_FREISTELLUNG.md#anzeigevarianten).

### Fassanteile

Die optionale Eigenschaft `caskParticipations` in der Kernsammlung enthält Beteiligungen mit mehreren Fasspositionen, Dokumentreferenzen und unveränderlichen Lieferbelegen. Sie bleibt bis zur ersten Nutzung vollständig optional (Schema 14). Die Übernahme physischer Flaschen und der Lieferbeleg werden gemeinsam in einer serialisierten Sammlungstransaktion veröffentlicht; Fehler erzeugen keine Teilübernahmen. Vertragsdokumente liegen wie Flaschendokumente im privaten Dokumentverzeichnis und werden bei der Backup-Wiederherstellung auf Größe und SHA-256 geprüft.

## Bestandsprüfung

Der Prüfdienst liest die validierten Sammlungs- und Lagerdateien in einem separaten, auf eine Stunde begrenzten Prozess. Er folgt keinen symbolischen Verknüpfungen im Medienbaum. Er vergleicht Dokumentgrößen und SHA-256-Prüfsummen und prüft Bildsignaturen. Optional dekodiert Sharp das erste Bild mit maximal 20 MiB Eingabe und 64 Megapixeln. Abweichungen werden protokolliert. Es gibt keine automatische Bereinigung. Der Worker liefert dem Server für löschbare Einzelbilder eine zufällige Kennung und einen internen Dateistand aus Gerät, Inode, Größe und Zeitstempeln. Die Löschaktion prüft in der Schreibwarteschlange Berechtigung, Auftrag, Revisionen, aktuelle Verweise aus Sammlung und Lager, Verzeichnisbaum, Dateistand, Linkzahl und Bildsignatur erneut. Nur die Kennung und der Bericht, keine internen Dateimerkmale, gehen an den Client. Der Bericht ist an die Revisionen von Sammlung und Lager gebunden.

Die Wartungsansicht hält den letzten vollständigen Bericht, die Fotoliste und beide Auswahlen mit dem jeweiligen Seitenstand im Arbeitsspeicher des Tabs. Beim erneuten Einhängen der Einstellungen wird der Zustand anhand von Sitzung und Konto geprüft. Die Detailnavigation verwendet stabile Eintragskennungen für die Fokusrückgabe. Nach einer Änderung der Sammlungsrevision wird die bereits geöffnete Fotoliste anhand des aktuellen Katalogs abgeglichen. Der datierte Bestandsbericht bleibt eine Momentaufnahme. Die gemeinsame Auswahlkomponente `public/js/features/media-selection.js` verwaltet die Kontrollkästchen der sichtbaren Seite. Die Listen halten ihre Auswahlen getrennt über Seitenwechsel hinweg. Die Bildkennungen zum Löschen gelten nur für den aktuellen Serverauftrag. Ein im Tab weiterhin sichtbarer Bericht verlängert dessen Gültigkeit nicht.
