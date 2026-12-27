# Lokale HTTP-API

Basisadresse: `https://<SERVER-IP>:3543`; Collection `schemaVersion: 14`. Betrieb nur im privaten LAN/VPN. Bei Loginpflicht erfordern Sammlung, Bilder und Downloads eine gültige Sitzung; administrative Backups zusätzlich App-Administratorrolle und Backup-Administrator-Schlüssel. [Anmeldung](ANMELDUNG.md).

- JSON-POST/PATCH: `Content-Type: application/json`, JSON-Objekt, maximal 26 MiB; ungültiges JSON/Nicht-Objekt: 400.
- Bekannte Fehler: `{ "error": "Invalid path.", "errorCode": "api.errors.invalidPath" }`, optional `errorParams` (z. B. `{ "field": "abv" }`). Sicherer englischer Fallback, Übersetzung über `public/locales/de.json` / `en.json`.
- Unbekannte Fehler: neutrale englische Meldung mit HTTP-Status, keine Interna. Konflikt 409, nicht gefunden 404.
- Definitionen: `server/routes/`; schreibbare Felder/Normalisierung: `server/domain/normalization.js`.

### Destillerien und Standortsuche

- `POST /api/map/find-distillery`: nutzerinitiierte OpenStreetMap-/Nominatim-Suche nach Destillerien; liefert pro Treffer Name, Koordinaten und, falls verfügbar, `country` aus den Adressdetails. Keine Hintergrundabfragen.
- `POST /api/distilleries` und `PATCH /api/distilleries/:id`: optionales `country` (Land der produzierenden Destillerie, maximal 100 Zeichen), zusammen mit Name, Status und Koordinaten. Fehlende Länderangaben bleiben erlaubt; beim Bearbeiten ohne `country` bleibt der vorhandene Wert erhalten.
- Beide Endpunkte akzeptieren zusammen mit dem erforderlichen Namen eine optionale Whiskyregion (`region`, Text bis 100 Zeichen ohne Steuerzeichen). Der Dienst entfernt umgebende Leerzeichen. Beim Bearbeiten bleibt ein ausgelassenes Feld unverändert. Ein leerer Text löscht die Region ausdrücklich. Land und Region sind unabhängig voneinander.

### Anmeldung und Nutzerverwaltung

- `GET /api/auth/session`: öffentlich; Status `{required, user, canManageUsers}` (ohne Passwort-Hashes); bei einer Neuinstallation mit offenem Ersteinrichtungshinweis optional `setupNoticeId` (öffentliche, nicht geheime Kennung für den serverweiten Ersteinrichtungshinweis; nur ohne Sitzung und Loginpflicht)
- `POST /api/auth/setup-dismiss`: öffentlich; JSON `{setupNoticeId}`. Entfernt ausschließlich die passende offene Ersteinrichtungskennung dauerhaft aus `user.json`, sofern Loginpflicht aus und keine Sitzung aktiv ist. Ändert weder Loginpflicht noch Konten oder Sitzungen. Fehlende, veraltete oder bereits bestätigte Kennungen sind ein No-op. Gibt den aktuellen Sitzungsstatus zurück; Host-/Origin-Schutz gilt unverändert.
- `POST /api/auth/login`: JSON `{username, password}`, optional `setupNoticeId` zur direkten Aktivierung der Loginpflicht ausschließlich bei passender Ersteinrichtungskennung und erfolgreich verifiziertem initialem Administrator mit ausstehendem Passwortwechsel. Die Einstellung wird vor dem Setzen des Sitzungscookies gespeichert; der Passwortwechsel bleibt Pflicht. Strukturell ungültige Kennungen oder ungültige Zugangsdaten liefern 401. Eine wohlgeformte, nicht mehr passende Kennung bzw. bereits aktivierte Loginpflicht liefert 409 (`api.errors.setupStateChanged`), ohne Sitzung zu erstellen, Einstellungen zu ändern oder Passwort-Fehlversuche zu erhöhen bzw. zurückzusetzen. Bereits aktive Loginlimits gelten weiterhin. Der Client lädt danach den aktuellen Sitzungsstatus. Setzt HttpOnly-/SameSite-Cookie, Secure bei HTTPS; 401 bei ungültigen Zugangsdaten, 429 bei ausgeschöpftem Loginversuchs- oder Nebenläufigkeitslimit mit `Retry-After` (Sekunden) und `errorParams.seconds`
- `POST /api/auth/logout`: beendet die Sitzung; kein JSON-Body erforderlich
- `POST /api/auth/password`: angemeldet, JSON `{currentPassword, newPassword}`; erzwingt nach Erstlogin einen Passwortwechsel und rotiert das Sitzungstoken
- `GET /api/auth/users`: Administrator; gibt nur öffentliche Nutzerinformationen zurück
- `POST /api/auth/users`: Administrator, JSON `{username, password}`; neuer Nutzer mit Rolle `user` und verpflichtendem Passwortwechsel
- `POST /api/auth/users/:id/reset-password`: Administrator, JSON `{password}`; widerruft Sitzungen des Nutzers
- `PATCH /api/auth/users/:id/role`: Administrator, JSON `{role: "admin"|"user"}`; bei tatsächlicher Rollenänderung werden alle Sitzungen des Zielkontos widerrufen. Eigene Herabstufung löscht den Sitzungscookie; 409, falls kein Administrator mit abgeschlossenem Passwortwechsel übrig bliebe. Der Passwortwechselstatus und die Zugangsdaten bleiben unverändert. Eine unveränderte Rolle ist ein erfolgreicher No-op.
- `DELETE /api/auth/users/:id`: Administrator; nur normale Nutzerkonten können gelöscht werden. Zugehörige Erfassungsprofile werden aus dem unabhängigen Sidecar dauerhaft entfernt; Fehler bei dessen Bereinigung verhindern eine erfolgreiche Benutzerlöschung (unlesbare Datei: 503 `api.errors.captureProfilesStorageInvalid`).
- `PATCH /api/auth/config`: Administrator, JSON `{required: true|false}`; schaltet die Loginpflicht um

Neue Passwörter müssen die lokale Passwortregel erfüllen (mindestens 12 Zeichen, maximal 256 UTF-8-Bytes, keine Steuerzeichen oder offensichtlich schwachen Muster); schwache neue Werte werden mit 400 und `api.errors.weakPassword` abgewiesen. Bestehende Zugangsdaten bleiben verwendbar. Bei aktiver Loginpflicht antworten geschützte Endpunkte ohne Sitzung mit 401. Bei erzwungenem Passwortwechsel sind sie bis zur Änderung mit 403 gesperrt. `GET /api/version` bleibt für den Docker-Healthcheck öffentlich; interne Backup-Routen behalten ihre eigene Token-Authentifizierung. Weitere Einzelheiten: [Anmeldung](ANMELDUNG.md).

### Geräteübergreifende Schnellerfassung

Temporäre Laptop-/Smartphone-Sitzung desselben Kontos (alternativ Gast ohne Loginpflicht). Kopplungs-QR lokal erzeugt, Code manuell eingebbar; kein Loginersatz. Sitzungsanfragen nach Start/Join: `X-WCM-Capture` mit Geräte-Token. Antworten nicht cachebar.

| Methode | Pfad | Ergebnis |
| --- | --- | --- |
| GET | `/api/quick-capture/profiles` | Gespeicherte Erfassungsprofile des angemeldeten Kontos bzw. Gasts: `{profiles, invalidProfiles, invalidReferences, editRevision, revision}`. `invalidReferences` enthält je gültiger Profil-ID die momentan nicht auflösbaren Feldvorgaben `{id, fields: [{key, value}]}`; die Original-IDs bleiben zur gezielten Korrektur erhalten. `invalidProfiles` listet schadhafte Einträge mit ursprünglichem Array-Index und unverändertem JSON-Text für die ausdrückliche Reparatur; diese Einträge werden weder zur Erfassung angeboten noch durch normale Profiländerungen entfernt. `editRevision` ist der starke, quotierte Validator des gesamten benutzerbezogenen Profilsets; `revision` bleibt für ältere Clients als unquotierter Legacy-Validator erhalten. Das Standardprofil ist fest eingebaut |
| PUT | `/api/quick-capture/profiles` | `{profiles}` mit HTTP-Header `If-Match: <editRevision>` ersetzt die eigenen Profile nach Validierung. Veralteter/starker Validator: 412 `api.errors.editConflict`, fehlender Validator: 400, ungültige Felder: 400 und fehlende Kategorie-/Destillerie-/Fachreferenzen: 400 `api.errors.profileRefMissing`. Die Verweise werden mit den aktuellen Katalogen innerhalb derselben exklusiven Collection-Mutationswarteschlange wie die Kategorienlöschung geprüft. Für ältere Clients bleibt `{profiles, revision}` ohne Header vorübergehend zulässig (Konflikt: 409 `api.errors.captureProfilesChanged`). Sind Header und Body-Revision gleichzeitig vorhanden, müssen beide den aktuellen Stand bezeichnen; der Header wird nie ignoriert. Beschädigte Altprofile bleiben unberührt. Unlesbare Sidecar-Datei: 503 `api.errors.captureProfilesStorageInvalid`, kein Überschreiben. Würde die Datei aller Konten 4 MiB überschreiten: 413 `api.errors.captureProfilesTooLarge`, der bisherige Stand bleibt erhalten. Keine Änderung an Kopplung oder Warteschlange |

| PUT | `/api/quick-capture/profiles/repair` | `{index, profile}` mit aktuellem `If-Match`: ersetzt ausschließlich einen ausdrücklich ausgewählten, beschädigten Eintrag nach vollständiger Profilvalidierung; 412 bei Revisionskonflikt, 400 bei falschem Index/ungültigem Ersatz oder fehlender Referenz (`api.errors.profileRefMissing`), kein stilles Verwerfen unbekannter Altwerte |
| POST | `/api/quick-capture/start` | Neue Laptop-Sitzung, `{token, code}` |
| POST | `/api/quick-capture/join` | `{code, name?, type?, browser?}` koppelt ein Smartphone und ersetzt die bisherige Smartphone-Berechtigung; liefert `{token}` |
| GET | `/api/quick-capture` | `{role, paired, device, completed, items, active}`: offene Flaschen in Übergabereihenfolge, Anzahl abgeschlossener Flaschen, Status des Gegenübers und aktuelle Flasche nur für das Smartphone |
| GET | `/api/quick-capture/status` | Kompakter globaler Status `{role, paired, device, pending}`; `device` ist das Gegenüber (Name, Gerätefamilie, Erreichbarkeit) oder `null`; keine Flaschendetails oder Fotos |
| POST | `/api/quick-capture/items` | Laptop übergibt `{bottlingId, bottleId}` einer vorhandenen Flasche; Wiederholungen sind idempotent |
| POST | `/api/quick-capture/complete` | Smartphone schließt `{bottleId}` am Anfang der Warteschlange ab; Wiederholungen sind idempotent, andere offene IDs liefern 409 |
| PATCH | `/api/quick-capture/receiver` | Smartphone aktualisiert seinen optionalen Gerätenamen und die erkannte Geräte-/Browserfamilie |
| DELETE | `/api/quick-capture/receiver` | Smartphone oder Laptop widerruft den Smartphone-Token; Laptop-Sitzung, Kopplungscode und Warteschlange bleiben erhalten |
| DELETE | `/api/quick-capture` | Laptop beendet die Sitzung; keine Sammlungseinträge oder Fotos werden gelöscht |
| GET | `/api/quick-capture/sessions` | Liste sichtbarer Sitzungen mit `{id, owner, current, paired, device, producerOnline, expires, pending, completed}`; optionaler Geräte-Token markiert die aktuelle Sitzung |
| DELETE | `/api/quick-capture/sessions/:id` | Beendet eine sichtbare Sitzung auch ohne Geräte-Token; `{closed: true}` |

Schreibvalidierung für Profil-Festwerte und normale Abfüllungs-/Flaschenendpunkte: `shared/collection-field-rules.js` ist die gemeinsame Quelle für Zahlengrenzen, Schrittweiten, echte ISO-Kalenderdaten und gültige Status-/Eigenschaftswerte. Alkoholgehalt 0–100 % mit zwei Dezimalstellen; Jahreszahlen 1–9999 ganzzahlig; Flaschen- und Nennvolumen 0,000001–100.000 ml mit beliebigen Nachkommastellen; Kaufpreis nicht negativ mit zwei Dezimalstellen. Auch unsichtbare feste Felder werden vor dem Speichern geprüft. Neue ungültige Werte liefern HTTP 400, Profilvorgaben `api.errors.invalidCaptureProfiles`, einzelne Abfüllungs-/Flaschenfelder ihre bestehenden spezifischen Fehlercodes. Unveränderte historische Werte werden bei anderen Teiländerungen nicht allein wegen neu verschärfter Schreibregeln verworfen. Die Profil-API prüft `whiskyType`, `distilleryId` und `shelfId` gegen die aktuellen Collection- und Lagerkataloge – auch bei nur voreingestellten (nicht festen) Werten. Bereits gespeicherte, inzwischen verwaiste Vorgaben bleiben über GET sichtbar (`invalidReferences`), werden vor der Erfassung im Profilmanager zur Reparatur angeboten und können nicht unverändert erneut gespeichert werden. Das Profilset bleibt während der Reparatur revisionsgeschützt.

`role` ist `producer` (Laptop) oder `receiver` (Smartphone). Vor der Kopplung ist `device` gleich `null`. Die vollständige Antwort enthält am Gerät zusätzlich `browser`, `lastSeen` (Unix-Zeit in Millisekunden oder `null`) und `ageSeconds` (Sekunden oder `null`). `items` enthält `{bottlingId, bottleId, name, inventoryNumber}`; `active` ist beim Laptop oder bei leerer Warteschlange `null`, beim Smartphone ansonsten `{name, subtitle, bottle, settings, storage}`. `bottle.deleteRevision` ist der Löschvalidator für die Fotoaktionen über die bestehenden Flaschenendpunkte. `storage` ist der Lagerort als Text oder `null`. Die Laptop-Anzeige am Smartphone verwendet die feste Bezeichnung „Laptop“; der individuell vergebene Gerätename bezeichnet das Smartphone.

Unbekannte, abgelaufene, widerrufene oder kontofremde Kopplungsdaten sowie unzulässige Geräte-Rollen liefern 404. Die normale HTTP-Zugriffskontrolle bei aktiver Loginpflicht (401/403) bleibt vorgeschaltet. `start` erzeugt eine Laptop-Berechtigung; `items` und das Beenden der gesamten Sitzung benötigen diese Berechtigung, `complete` und die Namensänderung Smartphone-Operationen; beide Rollen dürfen das Smartphone trennen.

Die Verwaltungsendpunkte sind kontobasiert: normale Konten sehen und beenden nur eigene Sitzungen, angemeldete Administratoren alle Sitzungen, nicht angemeldete Gäste nur den gemeinsamen Gastbestand (sofern keine Loginpflicht besteht). Passwortwechselpflicht bleibt wirksam. `id` ist ein nicht geheimer Verwaltungs-Identifier, kein Kopplungscode oder Geräte-Token. `owner` enthält den Kontonamen oder `null` für Gast; `device` beschreibt das Smartphone oder ist `null`, `expires` ist Unix-Zeit in Millisekunden. `current` markiert bei gültigem `X-WCM-Capture` die Sitzung des anfragenden Geräts. Unbekannte oder nicht sichtbare IDs liefern 404. Beendigung widerruft beide Geräteberechtigungen und entfernt nur die Warteschlange. Im Gastbetrieb kann auch ein anderer Gast die gemeinsame Sitzung verwalten.

**Lebenszyklus und Polling**

| Aspekt | Vertrag |
|---|---|
| Status | Sichtbarer Tab: 2 s nach Abschluss der vorherigen Abfrage; verborgen pausieren, bei Rückkehr neu bestätigen |
| Endpunkt | Schnellerfassungsseite: `/api/quick-capture` für Editor/Header; sonst `/api/quick-capture/status` |
| Timeout | 5 s; Gegenüber nicht erreichbar anzeigen, nächster Zyklus wiederholt; 404 entfernt Header-Anzeige |
| Login | Beide GETs autorisierte Heartbeats, keine Verlängerung der Inaktivitätsfrist |
| Erreichbarkeit | Prozessspeicher, 15 s seit letzter Abfrage des Gegenübers |
| Sitzungsgrenzen | 7 Tage ab Erstellung; max. 4 Sitzungen je Konto, 32 gemeinsame Gast-Sitzungen, 512 Flaschen je Sitzung; bestehende Sitzungen oberhalb des Kontingents bleiben gültig |
| Persistenz | `.wcm-quick-capture.json` direkt unter `WHISKY_DATA_DIR`, atomar, außerhalb Sammlungsbackup; Zugangsdaten SHA-256-Hashes; Name und Geräte-/Browserfamilie bleiben bei Neustart erhalten; gelöschte Besitzer werden beim nächsten Speicherzugriff bereinigt |
| Cache | Sitzungsmetadaten/gefilterte Warteschlange; Dateiersetzung, Ablauf, Sitzungsänderung und Sammlungsrevision vor Wiederverwendung prüfen |

Keine dauerhaft gehaltene Restore-Sperre. Gelöschte Flaschen entfallen; Foto-/Lagerendpunkte unverändert. Originale vor optionaler Browser-Bildbearbeitung speichern; Bearbeitung benötigt geöffneten Browser. Lokal ausgewählte, unbestätigte Fotos nicht persistent. [Bedienung](SCHNELLERFASSUNG.md).

### Revisionsgebundene Mutationsantworten

Der Browser kann bei `POST`, `PUT`, `PATCH` und `DELETE` den optionalen Header `X-WCM-State-Delta: 1` senden. Wenn der Schreibvorgang die Sammlung oder das Lager veraendert, enthaelt die erfolgreiche JSON-Antwort statt des fachlichen Ergebnisses allein einen Umschlag:

```json
{
  "__wcmStateDelta": 1,
  "result": {"id": "example"},
  "updates": [{"before":"W/\"collection-old\"","after":"W/\"collection-new\"",
    "revision":"<server-instance>:<sequence>:W/\"collection-new\"",
    "delta":{"kind":"collection","values":{},"arrays":{"bottlings":{"upsert":[],"remove":[]}}}}]
}
```

- `result`: bisherige fachliche Antwort unverändert.
- `updates[]`: nur geänderte Werte und ID-Einträge; `order` bei Bedarf für Reihenfolge.
- Lager-Vergleichsrevision: `X-WCM-Store-ETag` aus `GET /api/warehouse` (normales `ETag` umfasst zusätzlich Sammlung).
- Delta nur bei passender Ausgangsrevision übernehmen, sonst Ressource neu laden. Ohne Request-Header weiterhin direkte fachliche Antwort; Fehler ohne Zustandsdelta.


`X-WCM-Collection-Revision` und `X-WCM-Warehouse-Revision` bezeichnen die jeweils in der Antwort repräsentierten Store-Stände. Die Stempel sind auch bei HTTP 304 vorhanden. Vollständige Sammlung, Karte, Einstellungen und Abfüllungsdetail tragen den Sammlungsstempel; Lager und Detail-Lagerorte tragen beide. `updates[].revision` bezeichnet den erfolgreich publizierten Stand des betroffenen Stores. Clients behandeln Stempel als opaque Validatoren, die Reihenfolge innerhalb einer Server-Instanz ist monoton. Ein Neustart wechselt die Instanzkennung.

### Optimistische Bearbeitung

`GET /api/collection` und `GET /api/bottlings/:id` liefern für eigene Abfüllungen, ihre Flaschen und Verkostungen das abgeleitete Feld `editRevision` (starker, bereits quotierter Validator). Externe Verkostungen, Flights, die Sammlungseinstellungen und Lagerobjekte liefern entsprechende Validatoren in ihren Ressourcen. `GET /api/distilleries/:id` liefert den einzelnen Katalogeintrag mit Validator; der vollständige Katalog bleibt kompakt. Bedingte PATCH-Anfragen verwenden den Validator unverändert als Header `If-Match`; auch `PUT /api/settings/saved-views` und `PUT /api/tasting-flights/:id/tastings` akzeptieren ihn. `PUT /api/settings/saved-views` liefert die aktualisierten Einstellungen einschließlich ihres neuen `editRevision`-Validators. Bei der gemeinsamen Möbelbearbeitung kann `editRevisions` im Body die Validatoren aller ausgewählten Möbel nach ID enthalten; alle müssen passen, bevor irgendein Möbel verändert wird. Der Vergleich erfolgt innerhalb der serialisierten Mutation, nicht gegen die globale Sammlungsversion. Ein veralteter Validator führt zu HTTP 412 (`api.errors.editConflict`), ohne die Änderung zu übernehmen; ein inzwischen gelöschter Datensatz liefert HTTP 404. Andere Datensätze bleiben unabhängig bearbeitbar. Allgemeine Änderungszeitstempel und separat bearbeitete Bilder, Dokumente und untergeordnete Datensätze sind nicht Teil der Metadatenrevision; bei Möbeln bleibt die Reihenfolge der Fächer relevant. WCM erfasst Validatoren beim Öffnen der Editoren. Die Abfüllungs- und Flascheneditoren vergleichen bei Konflikten ursprünglichen Stand, Entwurf und aktuelle Serverwerte. Unabhängige Änderungen können übernommen werden, widersprüchliche Werte erfordern eine Auswahl und anschließendes erneutes Speichern. Andere Editoren weisen veraltete Schreibvorgänge ab, ohne eine automatische Zusammenführung anzubieten. Externe Alt-Clients dürfen den Header weiterhin weglassen; dann gilt die unbedingte Semantik. `editRevision` ist kein Import- oder Persistenzfeld und wird nicht in Backups geschrieben.

Für bestätigte Löschungen liefern Abfüllungen, physische Flaschen, Räume, Möbel und Fächer zusätzlich `deleteRevision`. Dieser Validator umfasst auch untergeordnete Datensätze, Anhänge und bei Lagerobjekten betroffene Flaschenzuordnungen. DELETE verwendet ihn als `If-Match` (bei Verkostungen und Flights stattdessen `editRevision`). Bei Foto- und Dokumentlöschungen wird der Validator des übergeordneten Datensatzes geprüft. `POST /api/warehouse/furniture/bulk/delete` akzeptiert `deleteRevisions` nach Möbel-ID. Die browserseitige Bestätigung erfasst den Validator vor der Benutzerfreigabe; veraltete Bestätigungen führen zu 412 ohne Teillöschung. Die Validatoren sind abgeleitete API-Felder, keine Persistenzfelder.

Einzelne und gemeinsame Lagerzuordnungen akzeptieren `expectedAssignments` als Objekt mit der bisherigen Fach-ID (oder `null`) je ausgewählter Flasche und bei einem Ziel-Fach `targetRevision` mit dessen `deleteRevision`. Die Prüfung der Quellen, Zielbelegung, Kapazität und anschließende Speicherung erfolgen in derselben Lagertransaktion; bei Konflikten wird keine Teilzuordnung übernommen. Alte API-Clients dürfen die Bedingungen weiterhin weglassen. Die eigenständigen Sammlungs- und Lagerdateien bilden dabei keine gemeinsame ACID-Transaktion. Administrative Löschungen und spezielle Bildeditoroperationen sind nicht Teil dieses Vertrags.

| Methode | Pfad | Ergebnis |
| --- | --- | --- |
| GET | `/api/collection` | Vollständige Sammlung, Schema 14, einschließlich optionaler `settings.establishedYear`; `ETag`, `If-None-Match` → HTTP 304 |
| GET | `/api/collection/settings` | Einstellungen, Destilleriekatalog und aggregierte Tag-Verwendung (`tags` mit `name`, `bottlings`, `bottles`); keine einzelnen Abfüllungen oder Flaschen |
| GET | `/api/collection/map` | Destilleriekatalog und Abfüllungsprojektion mit Namen, Herkunft, Alter, Jahrgängen, Alkoholgehalt und `bottleCount`; keine physischen Flaschendatensätze |
| GET | `/api/bottles/lookup?number=000001` | Exakte Inventarnummer einschließlich führender Nullen; `{match: {bottlingId, bottleId}}` oder `{match: null}` |
| PATCH | `/api/settings` | Gründungsjahr als `{ "establishedYear": 1992 }` speichern oder mit `null` entfernen; alternativ Fotoautomatik als `{ "photoAutomation": { "cutout": true, "adjustments": true } }` speichern. Beide booleschen Werte sind unabhängig wählbar. Sind beide aktiv, erfolgt die Freistellung vor den Anpassungen. `photoMaxSide` (positive ganze Pixelzahl oder `null` für unbegrenzt) kann einzeln oder zusammen mit `photoAutomation` gespeichert werden. `photoDisplayMaxSide` (ganze Pixelzahl von 3 bis 4096, Standard 1600 bei fehlendem Feld) begrenzt neue Freistellungen und korrigierte Anzeigevarianten unabhängig vom Original. Der Browser verkleinert neue Flaschenfotos vor dem Upload proportional; bestehende Fotos bleiben unverändert. |
| GET | `/api/suggest-number` | `{ "number": "000001" }` als Vorschlag; noch nicht reserviert |
| GET | `/api/bottlings/:id` | Einzelne Abfüllung mit Flaschen, Verkostungen, zugehörigen Brennereien und Fotoeinstellungen (404 bei unbekannter ID) |
| GET | `/api/bottlings/:id/storage` | Nur die Lagerorte der Flaschen dieser Abfüllung; Schlüssel sind Flaschen-IDs, Werte sind `null` oder `{shelfId, label}` |
| POST | `/api/bottlings` | Abfüllung mit erster physischer Flasche, Status 201 |
| PATCH | `/api/bottlings/:id` | Aktualisierte Abfüllung |
| DELETE | `/api/bottlings/:id` | Nur ohne enthaltene Flaschen möglich |
| POST | `/api/bottles` | Neue physische Flasche, Status 201 |
| PATCH | `/api/bottles/:id` | Aktualisierte Flasche |
| PATCH | `/api/tags` | Globales Umbenennen, Zusammenführen oder Löschen eines Tags |
| DELETE | `/api/bottles/:id` | Flasche entfernt; Inventarnummer bleibt im Verlauf (kein Auto-Vorschlag), darf manuell erneut vergeben werden, wenn frei |
| POST | `/api/bottles/:id/photos` | Foto angehängt, Status 201 |
| PUT | `/api/bottles/:id/photos/order` | Reihenfolge als `{ "photoIds": ["uuid", ...] }`; exakt dieselben Foto-IDs erforderlich |
| POST | `/api/import-image/stage` | Optionales Bild (Data-URL) für 15 Minuten im Arbeitsspeicher hinterlegen, liefert `{ "token", "expiresInSeconds" }` |
| GET | `/api/import-image/stage/:token` | Temporäre Bildvorschau; nicht Teil der Sammlung |
| POST | `/api/bottles/:id/photos/from-stage` | Kopiert das zuvor übertragene Bild als eigene Datei zur angegebenen Flasche, JSON `{ "token": "uuid" }` |
| PUT | `/api/bottles/:id/photos/:photoId/adjustments` | Nicht-destruktive Bildkorrektur als WebP-Derivat und Zahlenwerte speichern |
| DELETE | `/api/bottles/:id/photos/:photoId/adjustments` | Bildkorrektur entfernen; Original und Freistellung behalten |
| DELETE | `/api/bottles/:id/photos/:photoId` | Einzelnes Foto entfernt |
| POST | `/api/bottles/:id/files` | Anhang zu einer physischen Flasche, Status 201 |
| GET | `/api/bottles/:id/files/:fileId` | Anhang als Datei herunterladen, nicht inline anzeigen |
| PATCH | `/api/bottles/:id/files/:fileId` | Kaufnachweis-Markierung (`purchaseEvidence`: Boolean) setzen oder entfernen |
| DELETE | `/api/bottles/:id/files/:fileId` | Anhang entfernen und zugehörige Datei löschen |
| POST | `/api/distilleries` | Neue Destillerie, Status 201 |
| PATCH | `/api/distilleries/:id` | Destillerie-Stammdaten (Name, Status, Herkunft, Koordinaten) aktualisieren |
| GET | `/api/export/csv?lang=de` | Sammlungslistenexport (UTF-8-CSV mit BOM und Semikolon; Sprache, Datum, Dezimaltrennzeichen und Wahrheitswerte lokalisiert) |
| GET | `/api/export/xlsx?lang=de` | Dieselbe lokalisierte Sammlungslistenprojektion als Excel-Arbeitsmappe; numerische und boolesche Zellen bleiben typisiert; zu lange Textzellen werden lokalisiert markiert gekürzt |
| GET | `/api/export/zip` | AES-256-verschlüsseltes ZIP mit Sammlung, Lager, Fotos und Dokumenten; Admin-Token erforderlich |
| POST | `/api/export/zip/jobs` | Manuelle ZIP-Erstellung im Hintergrund starten (202) |
| GET | `/api/export/zip/jobs/:id` | Status und Fortschritt der ZIP-Erstellung abfragen |
| POST | `/api/export/zip/jobs/:id/ticket` | Download-Ticket für das geprüfte Archiv ausstellen |
| GET | `/api/export/zip/jobs/:id/download` | Geprüftes Archiv mit Backup-Administrator-Schlüssel herunterladen |
| GET | `/api/export/zip/jobs/:id/download/:ticket` | Nativer Browserdownload und zeitlich begrenzte Range-Wiederaufnahme |

### Versicherungsnachweispaket (ZIP64)

- `POST /api/insurance/export/standard` oder `/api/insurance/export/all`: roher PDF-Body (`Content-Type: application/pdf`, maximal 128 MiB), Header `X-WCM-Collection-ETag`, `X-WCM-Warehouse-ETag` (aus `X-WCM-Store-ETag` von `GET /api/warehouse`) und `X-WCM-Insurance-Timestamp` (ISO-UTC). Antwort 201 mit `{id, name}`. `all` schließt nicht leere Samples ein.
- `GET /api/insurance/export/:id`: einmaliger ZIP64-Download mit Originalfotos, Anhängen, Report und Manifest. Das Paket wird stückweise übertragen, nicht als vollständige temporäre ZIP-Datei gespeichert. Der PDF-Zwischenspeicher verfällt nach 15 Minuten, wird beim Downloadabschluss oder Abbruch entfernt und bei Neustart bereinigt.
- Bei geänderten Bestandsrevisionen oder bereits laufendem Export wird die Vorbereitung mit 409 abgelehnt. Es gibt serverweit nur einen Export: Ein laufender Upload oder ein vorbereitetes, nicht abgeholtes Paket (bis zu 15 Minuten) sperrt die Vorbereitung auch für alle anderen Benutzer. Das ist für den vertrauten Benutzerkreis bewusst akzeptiert (siehe [SECURITY.md](../SECURITY.md)). Änderungen während der Übertragung oder inkonsistente Dateiprüfsummen brechen den Download ab. Die normale Loginpflicht gilt für beide Endpunkte; das Paket ist unverschlüsselt.

### Eigenständige Verkostungen je Abfüllung

Abfüllungen und physische Flaschen unterstützen optional `tags: ["Rarität", "Geschenk"]` in ihren POST-/PATCH-Daten. Ein PATCH ohne `tags` erhält die bisherigen Zuordnungen; `tags: []` entfernt alle Tags der betreffenden Entität. Maximal 30 Tags mit je 60 Zeichen werden akzeptiert. Namen werden getrimmt, Unicode-normalisiert und ohne Beachtung der Groß-/Kleinschreibung verglichen. Vorhandene Schreibweisen werden wiederverwendet. Es gibt keine separate Tag-Entität.

`PATCH /api/tags` mit `{ "oldName": "Geschenk", "newName": "Geschenkidee" }` benennt alle Zuordnungen und gespeicherten Filter gemeinsam um; ein vorhandener Zielname führt die Tags zusammen. `newName: null` entfernt die Zuordnungen und den Namen aus gespeicherten Filtern. Die Änderung erfolgt in einer Collection-Transaktion und unterstützt Resource-Deltas.

Eine Abfüllung kann 0–n unabhängige Verkostungen in `bottlings[].tastings[]`
führen (`schemaVersion: 14`). Dieses Array ist Pflicht; historische
Verkostungsformate werden weder angenommen noch migriert.

| Methode | Endpunkt | Funktion |
| --- | --- | --- |
| GET | `/api/bottlings/:id/tastings` | Verkostungen nach Datum absteigend |
| GET | `/api/bottlings/:id/tastings/:tastingId` | Einzelner Eintrag, Status 404 bei falscher Zuordnung |
| POST | `/api/bottlings/:id/tastings` | Eintrag erstellen (Status 201) |
| PATCH | `/api/bottlings/:id/tastings/:tastingId` | Nur angegebene editierbare Felder ändern |
| DELETE | `/api/bottlings/:id/tastings/:tastingId` | Eintrag löschen |

**POST-Beispiel** (der Server vergibt `id`, `createdAt`, `updatedAt`):

```json
{
  "tastedOn": "2026-11-15",
  "title": "Vergleichsverkostung",
  "flavorProfile": null,
  "tastingNotes": {"nose": "Vanille", "palate": "", "finish": ""},
  "whiskyColor": "butter",
  "rating": 87.5
}
```

`tastedOn` ist ein gültiges ISO-Kalenderdatum (`YYYY-MM-DD`, erforderlich),
`title` ein optionaler String mit maximal 120 Zeichen. Alle übrigen Felder
sind optional: Bewertung `null` oder 0–100, Farbe aus dem festen Farbkatalog oder als geprüftes `custom:#rrggbb` (warme Whiskyfarben inklusive Rot und Rosé; Grün und Blau unzulässig),
Geschmacksprofil `null` oder zehn Achsen im Bereich 0–10 sowie die drei
Notizfelder. Nicht freigegebene Felder und ungültige Eingaben werden abgelehnt.

Die aktuelle Bewertung ist diejenige der Verkostung mit dem jüngsten Datum;
bei Gleichstand entscheidet `createdAt` und danach die ID. **Eine letzte
Verkostung ohne Bewertung bleibt unbewertet**, auch wenn ältere Bewertungen
existieren. Die Felder `rating`, `flavorProfile`, `whiskyColor` und `tastingNotes` existieren
auf Abfüllungsebene nicht mehr. Diese Werte werden ausschließlich aus der
jüngsten `tastings[]`-Verkostung abgeleitet, niemals redundant gespeichert.
Die aktuelle Sammlung enthält kein `legacyTastings`-Archiv.

JSON- und vollständige ZIP-Sicherungen enthalten alle `tastings[]`-Datensätze;
CSV bleibt ein Abfüllungs-/Flaschenlistenexport und wird wie XLSX über `lang` lokalisiert; der fachliche Umfang bleibt unverändert.

### Verkostungsstartseite und nicht besessene Whiskys

Verkostungsübersicht: `/?view=tastings`, nach Datum sortiert. Neue Verkostung entweder einer Sammlungsabfüllung zugeordnet oder eigenständiger, nicht bestandswirksamer Eintrag.

Die zweite Variante erzeugt **keine externe Abfüllung** und erlaubt keine
Mehrfachverkostungen zu einem externen Whisky. Alle Informationen stehen in
**einem** `externalTastings[]`-Eintrag (weiterhin `schemaVersion: 14`):
Tasting-Felder (Datum, Titel, Farbe, Profil, Nase, Geschmack, Abgang, Bewertung),
`id`, `createdAt`, `updatedAt` und ein eingebettetes `bottling`-Objekt mit
`name` (Pflicht), optional `subtitle`, `distillery`, `bottler`, `ageYears`, `abv`,
`releaseYear`. Keine separate Erfassung oder Verwaltung einer externen Flasche.

| Methode | Endpunkt | Funktion |
| --- | --- | --- |
| GET | `/api/external-tastings` | Eigenständige Verkostungen auflisten |
| GET | `/api/external-tastings/:id` | Einzelne Verkostung abrufen |
| POST | `/api/external-tastings` | Eigenständige Verkostung mit eingebetteten Abfüllungsangaben erstellen |
| PATCH | `/api/external-tastings/:id` | Verkostung und/oder Abfüllungsangaben bearbeiten |
| DELETE | `/api/external-tastings/:id` | Einzelne Verkostung löschen |
| POST | `/api/external-tastings/:id/assign` | Externe Verkostung einer vorhandenen Abfüllung zuordnen (`{"bottlingId":"..."}`); Eintrag wird atomar verschoben, nicht kopiert |

`POST` erwartet beispielsweise
`{"tastedOn":"2026-11-15","bottling":{"name":"Beispielwhisky","abv":46},"rating":85}`.
Beim `PATCH` bleiben nicht genannte Felder erhalten. Für den Namen sind 1–180
Zeichen erlaubt; `distillery` und `bottler` sind optionale Freitexte (bis 140
Zeichen), `ageYears` (0–200), `abv` (0–100), `releaseYear` (1800–2200)
optionale Zahlen. Ungültige Werte werden abgewiesen. Eine eigenständige
Verkostung erscheint weder in `bottlings[]`, noch in Sammlungs- und
Bestandsanalysen, wird aber in JSON-/ZIP-Sicherungen vollständig gespeichert.
Keine Migration oder Altformat-Unterstützung für `tastingBottlings[]`.

Auf der Verkostungsübersicht und der einzelnen Verkostung einer Sammlungsabfüllung
stehen die verfügbaren Angaben **Alter, Fasstyp, Alkoholgehalt** unter dem
Abfüllungsnamen. Unbekannte Angaben werden ausgelassen. „Profil zurücksetzen“
speichert `flavorProfile: null`, wiederherstellbar über Rückgängig.

## HTTP-Antwortkomprimierung

Statische Textressourcen (HTML, CSS, JS, JSON, SVG) und ausgewählte lesende Fach-GETs für Sammlung, Lager, Karte, Destillerien, Verkostungen und CSV werden ab 1.024 unkomprimierten Byte über `Accept-Encoding` mit Brotli (`br`) oder gzip ausgeliefert. Die Gewichtung (`q`) und explizite Ausschlüsse werden berücksichtigt; ohne unterstützte Kompression bleibt die bisherige unkomprimierte Antwort verfügbar. `Vary: Accept-Encoding` trennt Cachevarianten; bestehende schwache Sammlungs- und Lagervalidatoren sowie Revisionsheader bleiben unverändert. Komprimierte Build-Assets erhalten kodierungsspezifische schwache ETags, unkomprimierte Build-Assets behalten ihren starken ETag. HTTP 304 hat weiterhin keinen Body; die Revision und `Vary` bleiben erhalten.

Bei komprimierten Antworten beschreibt `Content-Encoding` die Kodierung; eine unkomprimierte `Content-Length` wird nicht mitgesendet. CSV-Dateiname und dekodierter Inhalt bleiben unverändert. Authentifizierung, Kopplung, Backup-/Ticket-Endpunkte, Schreibantworten, Fehler, Fotos, PDF, XLSX, ZIP und Range-Anfragen bleiben unkomprimiert. Reverse-Proxys sollen die Aushandlung an WCM weitergeben und nicht zusätzlich komprimieren.

## Tasting-Flights

Tasting-Flights sind optionale, nur für die Verkostungsorganisation verwendete
Gruppen in `tastingFlights.json`. Sie verändern weder Sammlungsbestand noch
Bewertungszusammenfassungen. Die Flight-Datei nutzt Schema 1; die zusammengesetzte API-Sammlung nutzt Schema 14.

| Methode | Endpunkt | Wirkung |
| --- | --- | --- |
| GET | `/api/tasting-flights` | Alle Flights anzeigen |
| POST | `/api/tasting-flights` | Flight mit `{name,date,notes}` erstellen |
| GET | `/api/tasting-flights/:id` | Flight abrufen |
| PATCH | `/api/tasting-flights/:id` | Name, Datum und/oder gemeinsame Notiz aktualisieren |
| DELETE | `/api/tasting-flights/:id` | Nur Flight löschen, **nicht** seine einzelnen Verkostungen |
| PUT | `/api/tasting-flights/:id/tastings` | Zugehörigkeit und Reihenfolge atomar setzen: `{ "tastingIds": ["id1", "id2"] }` |
| POST | `/api/tasting-flights/:id/tastings` | Neue Verkostung samt Flight-Zuordnung **atomar** speichern |

Der letzte `POST` erwartet für eine eigene Abfüllung `bottlingId` sowie die
gewöhnlichen Verkostungsfelder; bei einer externen Abfüllung stattdessen das
gewohnte eingebettete `bottling`-Objekt. Antwort: `{record,bottlingId}`.
Ein Flight darf bis zu 100 unterschiedliche vorhandene Verkostungs-IDs enthalten;
dieselbe ID darf in **höchstens einem** Flight vorkommen. Eine zweite Zuordnung
antwortet mit HTTP 409. Ungültige, verwaiste, mehrdeutige oder doppelte IDs
werden abgewiesen, ohne die Datei teilweise zu ändern. Nach dem Verschieben
einer externen Notiz zur Sammlung bleibt ihre Flight-Referenz erhalten. Beim
Löschen einzelner Verkostungen bzw. ganzer Abfüllungen werden nur die zugehörigen
Referenzen bereinigt.

Direkte URL: `/?view=tasting-flight&flight=<id>`. Eine neue oder vorhandene
Einzelverkostung kann beim Öffnen aus einem Flight zusätzlich `flight=<id>`
in der URL mitführen. Bestehende URLs bleiben unverändert funktionsfähig.

## Lagerraum löschen

- `DELETE /api/warehouse/rooms/:id` löscht nur Räume ohne zugeordnete Flaschen; bei Belegung antwortet die API mit **409** und speichert keine Teillöschung.
- `DELETE /api/warehouse/rooms/:id?unassignBottles=true` ist der ausdrücklich bestätigte Weg für belegte Räume. Er entfernt sämtliche Zuordnungen zu den Fächern dieses Raums (auch verwaiste Zuordnungen) und löscht den Raum mitsamt Möbeln und Fächern **atomar** aus `warehouse.json`.
- Physische Flaschen und Abfüllungen in `collection.json` sowie Fotos und Anhänge werden **nicht** gelöscht. Andere Raum- und Flaschenzuordnungen bleiben erhalten. Ungültige Werte für `unassignBottles` werden mit **400** abgewiesen.

## Portabler Raumtransfer

| Methode | Pfad | Funktion |
| --- | --- | --- |
| POST | `/api/warehouse/rooms/export` | `{ "roomIds": "all" | ["room-id", ...], "includeAssignments": true | false }` → JSON-Dokument mit einem, mehreren oder allen ausgewählten Räumen und optionalen Flaschenreferenzen |
| POST | `/api/warehouse/rooms/import/preview` | `{ "document": <Raumtransfer-Datei>, "includeAssignments": true | false, "conflictPolicy": "skip" | "replace" }` → Vorschau der möglichen Auswirkungen, **ohne zu speichern** |
| POST | `/api/warehouse/rooms/import` | Dieselbe Payload wie die Vorschau; prüft erneut gegen den aktuellen Lagerstand und schreibt **atomar** oder gar nicht |

Die JSON-Datei benutzt `format: "wcm-room-transfer"` und `formatVersion: 1`; die exportierten `rooms[]` enthalten Raumgeometrie, Möbel und Fächer, `assignments[]` optional `{ "bottleId": "...", "shelfId": "...", "inventoryNumber": "..." }`. Flaschenstammdaten und Medien gehören nicht zum Raumtransfer. Im Ziel erhalten neue Räume, Möbel und Fächer neue IDs; Zuordnungen erfolgen nur für bereits existierende, über ID oder eindeutige Inventarnummer erkannte physische Flaschen. Bestehende Flaschenzuordnungen werden nicht überschrieben. Konflikte werden standardmäßig übersprungen; `replace` ersetzt nur Räume ohne zugeordnete Flaschen, andernfalls HTTP 409 ohne Teilschreibvorgang. Die Antwort enthält Zählwerte für übernommene, fehlende, mehrdeutige, belegte und kapazitätsbedingt verworfene Flaschenzuordnungen. Die Vorschau und der Import akzeptieren maximal 200 Räume sowie Dateien bis 12 MiB.

## Schreibschutz und Anfrageformat

- Jeder JSON-POST/PATCH/PUT erwartet `Content-Type: application/json`
  (optionales `; charset=utf-8` erlaubt); sonst HTTP 415.
- Schreibzugriffe auf `/api/*` mit fremdem `Origin` bzw. fremder
  `Sec-Fetch-Site` werden mit HTTP 403 abgelehnt. Die explizit zugelassene
  Chrome-Extension darf nur `/api/import-image/stage` von externem Origin aufrufen.
- Unbekannte HTTP-Hosts werden vor der Routenverarbeitung mit 421 abgewiesen.
  `ALLOWED_HOSTS` kann zusaetzliche erlaubte Namen hinzufuegen.
- `/internal/backup/*` behaelt die Token-Absicherung; ZIP-Binaeruploads bleiben
  vom JSON-Medientyp-Check unberuehrt.
- Statische HTML-Antworten besitzen CSP, `X-Frame-Options` und
  `Referrer-Policy: strict-origin-when-cross-origin`.

## Einheitliche ZIP-Backups

Bei aktiver Loginpflicht setzen die administrativen Backup-Routen und der manuelle ZIP-Export eine gültige App-Administrator-Sitzung ohne ausstehenden Passwortwechsel und den Backup-Administrator-Schlüssel voraus. Die Rolle `user` erhält HTTP 403, auch mit gültigem Schlüssel. Ohne Loginpflicht bleibt der bisherige Schlüsselzugriff erhalten. Ausnahme ist der native Download mit zuvor autorisiertem Ticket (siehe unten). Interne Worker-Routen verwenden weiterhin nur ihre separate Token-Prüfung.

`GET /api/export/zip` erzeugt ein AES-256-geschütztes ZIP und benötigt kein Backup-Profil, aber den Header `X-Backup-Admin-Token` mit dem Schlüssel aus `${WCM_DATA_DIR}/secrets/backup-admin-token`. Zuvor muss über `POST /api/backups/password` das gemeinsame Backup-Passwort konfiguriert werden. Das Passwort wird nie in einer API-Antwort ausgegeben. Die Passwort-Payload enthält `password`, `confirm` und bei einer Änderung `previous`. Alte Archive werden bei der Rotation nicht umgeschlüsselt.

### Manueller Backup-Job und nativer Download

| Methode und Pfad | Antwort / Berechtigung |
| --- | --- |
| `POST /api/export/zip/jobs` | 202 mit `{id, state}`; ein neuer expliziter Start erstellt eine aktuelle Momentaufnahme. Nur dieselbe `X-WCM-Backup-Request-Id` darf den bestehenden Auftrag wiederaufnehmen; ein wartender `ready`-Job ohne gültiges Ticket wird mit 409 abgewiesen. |
| `GET /api/export/zip/jobs/:id` | 200 mit `{id, state}` und optional `progress: {phase, processed, total}` während der Vorbereitung bzw. `interrupted: true` nach Unterbrechung; Zustände `preparing`, `ready`, `downloading`, `complete`, `cancelled`; Fehler bei fehlgeschlagener Vorbereitung. |
| `DELETE /api/export/zip/jobs/:id` | 200 nach Abbruch eines eigenen manuellen Jobs; verlangt dieselbe Administrator- und Backup-Berechtigung wie der Start. Ein bereits abgeschlossener oder unbekannter Auftrag wird gemäß Jobstatus abgewiesen. |
| `DELETE /api/backups/jobs/:id` | Abbruch eines laufenden geplanten Backup-Jobs mit Administrator- und Backup-Berechtigung. |
| `DELETE /api/insurance/export/:id` | Abbruch eines vorbereiteten Versicherungsexports mit derselben allgemeinen API-Anmeldung wie beim Start (bei Loginpflicht gültige Sitzung, ohne zusätzliche Admin-/Backup-Berechtigung). Der Export ist serverweit einmalig; jeder entsprechend angemeldete Benutzer mit der Export-ID kann ihn abbrechen. |
| `POST /api/export/zip/jobs/:id/ticket` | 200 mit `{ticket, name}` für ein Archiv im Zustand `ready`; ersetzt ein früher ausgestelltes Ticket. |
| `GET /api/export/zip/jobs/:id/download` | 200 (bzw. 206 bei gültigem Range-Header); direkter autorisierter Download. Nach vollständigem Transfer wird das Archiv entfernt. |
| `GET /api/export/zip/jobs/:id/download/:ticket` | 200 bzw. 206; verwendet das Ticket statt des Backup-Administrator-Schlüssels. |

Optional kann der Client beim Start `X-WCM-Backup-Request-Id` (32 kleine Hexadezimalzeichen) übergeben. Solange derselbe Auftrag verfügbar ist, liefert ein erneuter Start mit derselben Kennung den bestehenden Auftrag statt einen neuen zu erzeugen. Ausschließlich der Status-GET akzeptiert diese Kennung zusätzlich zur serverseitig erzeugten Job-ID und liefert die kanonische Job-ID zurück. Die Backup-Administratorberechtigung bleibt auch dafür erforderlich; die Kennung ist weder ein Admin-Schlüssel noch ein Download-Ticket.

Die ersten vier Endpunkte benötigen `X-Backup-Admin-Token` und bei Loginpflicht zusätzlich eine gültige Administratorsitzung. Der native Download benötigt bei Loginpflicht weiterhin eine gültige Administratorsitzung **des ausstellenden Kontos**. Ohne Loginpflicht ist das Ticket allein ausreichend. Bei einem Wechsel des Loginmodus passt ein zuvor im anderen Modus ausgestelltes Ticket nicht mehr zur aktuellen Berechtigung.

Tickets gelten 60 Sekunden bis zur ersten Verwendung. Nach Ende oder erster Unterbrechung dieser Übertragung beginnt ein festes Wiederaufnahmefenster von 15 Minuten. Danach sind weitere Range-Abrufe nicht mehr zulässig. Weitere Abrufe innerhalb dieses Fensters verschieben dessen Ende nicht; eine bereits laufende Übertragung wird dadurch nicht abgebrochen. Nach Einlösung sind ausschließlich Bytebereiche mit positivem Startoffset zulässig (`Range: bytes=N-` bzw. `bytes=N-M` mit N > 0). Ein neuer Vollabruf benötigt eine erneute Autorisierung. Der Server liefert bei abgelaufenem, unbekanntem, fremdem oder bereits für einen Vollabruf verwendetem Ticket 404; ungültige Bereiche oder ein unpassender `If-Range`-ETag ergeben 416. Ein bereits laufender Job bzw. eine noch nicht fertige Vorbereitung kann mit 409 abgewiesen werden.

Der Ticketpfad enthält eine vertrauliche Zugangsberechtigung. Die mitgelieferte Nginx-Konfiguration protokolliert diese Pfade nicht im Access-Log. Bei eigenen Reverse-Proxys, Fehlerprotokollen und Tracing muss verhindert werden, dass vollständige Ticket-URLs gespeichert oder weitergegeben werden.


| Methode | Pfad | Funktion |
| --- | --- | --- |
| GET | `/api/version` | Installierte App-Version (aus package.json) |
| GET | `/api/backups` | Backup-Profile, Laufwerke, Worker-Status, `passwordConfigured` und Aufträge |
| POST | `/api/backups/password` | Gemeinsames ZIP-Passwort festlegen oder mit altem Passwort ändern |
| POST | `/api/backups` | Neues ZIP-Profil (USB/NAS/Rclone) anlegen |
| PUT | `/api/backups/:id` | Profil oder Zeitplan ändern |
| DELETE | `/api/backups/:id` | Nur Profil löschen; Archive bleiben erhalten |
| POST | `/api/backups/:id/run` | Sofort-Sicherung anstoßen |
| POST | `/api/backups/:id/test` | Backup-Ziel auf Schreibzugriff prüfen |
| POST | `/api/backups/:id/snapshots` | Gespeicherte Stände laden |
| POST | `/api/backups/:id/check` | Sicherungsstände auf Integrität prüfen |
| GET | `/api/backups/:id/files/:dateiname` | Ein lokales ZIP aus markiertem Backup-Ziel herunterladen |
| POST | `/api/backups/:id/prepare` | Gespeicherten ZIP-Stand oder alten Restic-Stand zur Vorschau vorbereiten (`snapshotId`) |
| POST | `/api/backups/import-zip` | ZIP-Upload als `application/zip` zur Prüfung (streamed); Passwort URL-kodiert im Header `X-Backup-Zip-Password` |
| POST | `/api/backups/import-zip/:id/unlock` | Vorbereitete Sicherung mit `{ "password": "..." }` entschlüsseln und Vorschau erstellen |
| GET | `/api/backups/import-zip/:id` | Geprüfte Vorschau mit Sammlungszahlen; `captureProfilesDamaged: true` nur bei beschädigten Erfassungsprofilen, die den Restore nicht verhindern |
| GET | `/api/backups/import-zip/:id/download` | Vorbereitetes ZIP herunterladen (auch aus altem Restic) |
| POST | `/api/backups/import-zip/:id/apply` | Nach `{ "acknowledge": true, "password": "..." }` geprüft wiederherstellen |
| GET | `/api/backups/import-zip/:id/status` | Phase (`queued`, `extracting`, `safety-backup`, `committing`, `complete`) und `cancellable` während einer Wiederherstellung abfragen |
| DELETE | `/api/backups/import-zip/:id` | Restore vor Beginn der kritischen Datenübernahme serverseitig abbrechen; HTTP 409 nach Beginn des Commits |
| GET | `/api/backups/safety-copies` | Vollständige automatisch erzeugte Sicherheitskopien mit ID, Zeit, Bytes und Gesamtbytes auflisten |
| DELETE | `/api/backups/safety-copies/:id` | Eine Sicherheitskopie nach Bestätigung endgültig löschen; keine fremden Archive oder Pfade erlaubt |

Die Backup-Übersicht enthält auch wartende nichtdestruktive Aufträge (`state: queued`). Solange ein Auftrag für dasselbe Profil und denselben Typ (`run`, `check`, `test`, `snapshots`) noch in der Worker-Warteschlange steht, gibt ein erneuter Start dessen bestehende ID zurück. Die Restore-Endpunkte behalten ihre separaten Prüfungen und Sperren.

Erfolgreiche Worker-Aufträge können optionale `warnings` mit lokalisierten `backup.warnings.*`-Codes enthalten. `snapshotCount: null` bedeutet, dass der aktuelle Bestand nicht bestätigt werden konnte. Remote-ZIP-Stände werden nur mit gültigem Abschlussmarker (`publicationVersion: 1`) angeboten; der manuelle ZIP-Import bleibt unabhängig davon.

Das AES-256-geschützte ZIP ist mit geeignetem ZIP-Entpacker und Passwort lesbar (Sammlung, `data/warehouse.json`, Bilder und Dokumente). Archivdateien und die Rückfallkopie werden nicht in der Sammlungs-JSON gespeichert. Sammlungslisten (CSV/XLSX) dienen der Auswertung; eine Wiederherstellung erfolgt ausschließlich über die Datensicherung. Die Sammlungslisten übernehmen die aktive Sprache über `lang` (registrierte Sprache, ohne gültige Angabe Deutsch). Dateinamen, Kopfzeilen, Status, Flaschentypen und Datumsdarstellungen folgen der Sprache; Freitexte, Inventarnummern, Währungscodes und Pfade bleiben unverändert. Vollständige Kalenderdaten erscheinen in deutschen Listen als `04.03.2001`, in englischen Listen eindeutig mit englischem Monatsnamen als `04 Mar 2001` (britische Reihenfolge). Reine Jahresangaben und historische ungültige Datumswerte bleiben unverändert. CSV verwendet sprachabhängige Dezimaltrennzeichen und Ja-/Nein-Werte, XLSX echte Zahlen- und Boolean-Zellen. XLSX begrenzt Textzellen auf 32.767 UTF-16-Codeeinheiten einschließlich des lokalisierten Kürzungshinweises. CSV kürzt keine Inhalte; gespeicherte Originaldaten bleiben unverändert. Versicherungsberichte und Tasting Sheets einschließlich ihrer Dateinamen folgen ebenfalls der aktiven Sprache. Englische Tasting Sheets verwenden dasselbe eindeutige Datumsformat wie die englischen Sammlungslisten. Raumplan- und Backup-Datenformate bleiben sprachunabhängig. Neue Sicherungsprofile speichern ausschließlich ZIPs; alte Restic-Profile erzeugen keine neuen Restic-Backups mehr.

Die Vorschau prüft die Sammlung, vorhandene Lager- und Benutzerdateien sowie referenzierte Medien (Bildformat, Dokumentgröße und SHA-256). Die Bestätigung bezieht sich auf das geprüfte ZIP; bei geändertem Archiv oder fehlendem Prüfnachweis ist erneutes Entsperren erforderlich (409). Während einer bestätigten Wiederherstellung werden bestehende Anfragen abgeschlossen und neue mit 503 abgewiesen; autorisierte Status- und Abbruchsteuerung bleibt bis zur Commit-Phase erreichbar. Die Vorbereitung läuft in einem isolierten, abbrechbaren Worker. Der Commitschritt selbst ist nicht abbrechbar. Nach erfolgreicher Wiederherstellung erfolgt die sichtbare Neuanmeldung erst nach expliziter Bestätigung, während die serverseitig ungültige Session nicht weiterverwendet werden kann. Vollständig geprüfte Sicherheitskopien verbleiben auch nach einem Vorbereitungsabbruch und können nur gezielt über die Administrator-API gelöscht werden. Ein persistentes Restore-Protokoll ermöglicht beim Neustart Rollback oder Abschluss des bereits bestätigten Dateiaustauschs. Ein dauerhaft bestätigter Restore liefert `applied: true` auch bei nachgelagerten Bereinigungsfehlern. `cleanupStatus` unterscheidet `complete` (Bereinigung abgeschlossen), `pending` (Commit-Journal noch vorhanden oder nicht überprüfbar) und `syncUnconfirmed` (Journal entfernt, abschließender Verzeichnis-Sync nicht bestätigt). Ein vorhandenes Journal sperrt weitere Anfragen bis zur Wiederherstellung beim Serverneustart. Bei `pending` oder `syncUnconfirmed` Speichermedium prüfen und Server neu starten, nicht erneut anwenden. Alte ZIPs ohne Lagerdatei ergeben ein leeres Lager; ohne Benutzerdatei bleiben die aktuellen Konten und Login-Einstellungen erhalten.

## Abfüllung erstellen

```json
{
  "name": "Meine Abfüllung",
  "subtitle": "Besondere Edition",
  "whiskyType": "blended_malt",
  "distilleryIds": [],
  "compositionComplete": false,
  "abv": 46,
  "volumeMl": 700,
  "firstBottle": {
    "inventoryNumber": "000123",
    "status": "closed",
    "volumeType": "standard",
    "volumeMl": 700
  }
}
```

Antwort: `{ "bottling": { ... }, "bottle": { ... } }`. Die separate `bottle` in dieser Antwort ist eine praktische Referenz für nachfolgende Uploads; **in der gespeicherten JSON-Datei** liegt sie nur unter `bottlings[].bottles[]`.

Bei Anlage und Änderung müssen übermittelte numerische Abfüllungsangaben endlich und nicht negativ sein. Jahreszahlen und Nennfüllmenge müssen positiv sein; Alter, Alkoholgehalt und Auflagenhöhe dürfen `0` sein. Optionale Werte können mit `null` gelöscht werden. Historische negative Abfüllungsangaben bleiben lesbar und können gezielt korrigiert werden; sie werden nicht automatisch verändert. Für physische Flaschen gelten weiterhin eine positive Größe bis 100.000 ml und ein nicht negativer Kaufpreis.

## Weitere Flasche und Foto

`POST /api/bottles` erwartet `bottlingId` sowie die individuellen Flaschendaten. `bottlingId` ist ein API-Zuordnungsparameter und wird nicht in der verschachtelten Flasche gespeichert. PATCH auf eine Flasche ändert keine Abfüllungsdaten.

Der Foto-Endpunkt akzeptiert `{ "image": "data:image/jpeg;base64,..." }`. Das ist nur das Uploadformat: Auf dem Datenträger entsteht eine separate Bilddatei, im JSON stehen die Metadaten `id`, `path` und `createdAt`. Bei Referenzbildern kommt `source` mit `external` oder `whiskybase` hinzu. Bei einem Wiederholungsversuch mit derselben `creationId` für dieselbe Flasche liefert der Server das bereits gespeicherte Foto und behält dessen Bilddatei bei. Unterstützte Bildtypen: JPEG, PNG, WebP, GIF. Base64-Bilddaten werden nicht in der Sammlung gespeichert. Die Reihenfolge entspricht der Reihenfolge des `photos[]`-Arrays; bei Umordnung bleiben IDs und relative Pfade unverändert. Ein extern übergebenes Foto kann als fremdes Referenzbild gekennzeichnet sein; diese Information wird bei bestehenden Fotos beibehalten. Das temporäre Server-Staging liegt nur im Arbeitsspeicher, verfällt nach 15 Minuten und ist kein persistenter externer Link.

## Bildkorrekturen

`PUT /api/bottles/:id/photos/:photoId/adjustments` erwartet `{ "image": "data:image/webp;base64,...", "settings": { "exposure": 0.5, "contrast": 12, "highlights": -20, "shadows": 20, "temperature": 0, "tint": 0, "saturation": 0, "clarity": 10, "sharpen": 10 } }`. Die neun Zahlen werden begrenzt und geprüft (Belichtung −2..+2; Lichter/Tiefen, Kontrast, Temperatur, Tönung, Sättigung, Klarheit jeweils −100..100; Schärfe 0..100). Unbekannte Felder und ungültige Daten werden abgelehnt. Das WebP darf maximal 10 MB groß sein. Quelle, Pfad, Bild-ID und Datenträgerverzeichnisse werden ausschließlich serverseitig bestimmt. Ein abgeschlossener PUT löscht die alte Ableitung, nie das Original. `DELETE` entfernt nur die Ableitung der **aktiven** Variante. Original und Freistellung können eigene Bearbeitungssätze besitzen (`photo.adjustment` und `photo.cutout.adjustment`); bei alten Sammlungen bleibt ein einzelnes `adjustment` mit `sourcePath` zur Freistellung lesbar. Alle Derivate werden im vollständigen Backup berücksichtigt.

## Dateien & Nachweise

`POST /api/bottles/:id/files` benötigt ein JSON-Objekt mit `filename` (Originaldateiname) und `data` (Data-URL mit Base64-Kodierung, beispielsweise `data:application/pdf;base64,...`). Das Uploadformat ist **nicht** das Speicherformat. Die Datei liegt nach der Übertragung als normale Binärdatei in `documents/<bottleId>/`, in `collection.json` bleibt nur eine Referenz (`id`, `name`, `path`, `size`, `mimeType`, `sha256`, `uploadedAt`, optional `purchaseEvidence`). `PATCH /api/bottles/:id/files/:fileId` setzt mit `{"purchaseEvidence":true}` bzw. `false` ausschließlich die Benutzer-Kennzeichnung des Anhangs, ohne die Originaldatei zu verändern. Fehlende Kennzeichnung gilt als unklassifiziert. Maximal 15 MiB pro Datei, bis 26 MiB JSON-Anfragegröße. Unterstützte Dateitypen: PDF, JPG/JPEG, PNG, WebP, GIF, HEIC/HEIF, TXT, CSV, EML, DOCX, XLSX, ODT und ODS. Der Server prüft Dateiname, Erweiterung und grundlegende Dateisignaturen.

Nur Dateien, die genau dieser physischen Flasche zugeordnet sind, können über den Download-Endpunkt geladen werden. Sie werden mit `Content-Disposition: attachment` und `application/octet-stream` ausgeliefert, nicht als öffentliches statisches HTML. Nach erfolgreichem Löschen wird die Datei vom Dateisystem entfernt. Beim Löschen der gesamten Flasche bleiben die Dateien aus Gründen der Wiederherstellbarkeit wie Fotos vorerst auf dem Datenträger, aber ohne aktiven JSON-Verweis.

Optionale Wiederholungsidentität: `POST /api/bottlings`, `POST /api/bottles`, `POST /api/bottles/:id/photos`, `POST /api/bottles/:id/photos/from-stage` und `POST /api/bottles/:id/files` akzeptieren `creationId` (UUID v4, Kleinbuchstaben). Für die gemeinsame Abfüllungs-/Erstflaschenerstellung wird zusätzlich `firstBottle.creationId` gesetzt. Bei Wiederholung desselben Erstellungsauftrags wird ein bereits vorhandener Datensatz mit dieser ID im zugehörigen Kontext zurückgegeben, statt einen zweiten Datensatz anzulegen. Ohne ID bleibt die bisherige serverseitige UUID-Erzeugung erhalten. Clients müssen für jeden neuen Auftrag eine neue UUID verwenden und bei Wiederholung dieselben Nutzdaten senden. Der Datei-POST akzeptiert optional ein boolesches `purchaseEvidence` für die Kennzeichnung bei Erstellung. Mehrere Anhangs-POSTs bleiben einzelne Transaktionen.

**Gültigkeitsbereich der IDs:** Abfüllungs-IDs sind innerhalb der Abfüllungen, Flaschen-IDs innerhalb aller physischen Flaschen der Sammlung eindeutig. Foto- und Dokument-IDs sind jeweils nur innerhalb der zugehörigen physischen Flasche eindeutig. Die Objektart und bei Anhängen zusätzlich die Flaschen-ID sind Bestandteil der Identität. Dieselbe UUID kann in unterschiedlichen Gültigkeitsbereichen vorkommen; eine globale Eindeutigkeit über Objektarten hinweg ist kein API- oder Speichervertrag. Verweise, Nachschlagefunktionen und Löschoperationen müssen den jeweiligen Typ und bei Anhängen die Eigentümerflasche berücksichtigen. Wiederholungen mit einer bereits vergebenen Flaschen-ID unter einer anderen Abfüllung werden mit HTTP 409 abgewiesen. Bestehende IDs werden nicht umgeschrieben.

`volumeType` gehört zu `POST /api/bottles`, `PATCH /api/bottles/:id` und der `firstBottle`-Eigenschaft beim Erstellen einer Abfüllung. Erlaubt sind `standard` und `sample`. `volumeMl` beschreibt bei einer physischen Flasche ihre tatsächliche Größe in ml; unabhängig davon kann die Abfüllung eine Hersteller-Nennfüllmenge (`bottlings[].volumeMl`) speichern. `PATCH /api/bottlings/:id` akzeptiert keinen `volumeType` mehr.

## Fassverwaltung

Die eigenständige Ressource `GET /api/cask-participations` enthält `contracts` mit
Positionen, Lieferhistorie, Dokumentmetadaten und getrennten `editRevision`-/`deleteRevision`-Validatoren (auch je Position) sowie
die Katalogoptionen `distilleries` und `bottlings`. Die normale Sammlungsprojektion
enthält keine Fassbeteiligungen. Erst die Übernahme tatsächlich erhaltener Flaschen
legt physische Inventareinträge an. Die Lieferung benötigt ein vom Benutzer
gewähltes `date` im Format `YYYY-MM-DD`; der Übernahmedialog belegt es
mit dem lokalen heutigen Datum vor. Das Datum wird als Kalenderdatum geprüft.
Ältere API-Clients dürfen `date` weiterhin weglassen; dann verwendet der
Server wie bisher das aktuelle UTC-Kalenderdatum.


| Methode | Pfad (unter `/api/cask-participations`) | Funktion |
| --- | --- | --- |
| POST | `/` | Beteiligung anlegen |
| PATCH / DELETE | `/{id}` | Stammdaten bearbeiten / Beteiligung löschen |
| POST | `/{id}/positions` | Fass hinzufügen |
| PATCH / DELETE | `/{id}/positions/{position}` | Fass bearbeiten / löschen |
| POST | `/{id}/positions/{position}/deliveries` | Flaschen übernehmen |
| POST | `/{id}/files` | Dokument anhängen |
| GET / DELETE | `/{id}/files/{file}` | Dokument herunterladen / löschen |
| PATCH | `/{id}/files/{file}` | Bilddokument als Beteiligungsbild markieren oder Markierung entfernen (`role: "primaryImage"` bzw. `null`) |
| GET | `/{id}/files/{file}/image` | Markiertes Bild geschützt und inline anzeigen |

Änderungen an bestehenden Beteiligungen akzeptieren den optionalen Header `If-Match`
mit dem in GET gelieferten `editRevision`-Wert (auch als kommaseparierte
ETag-Liste). Metadaten einer Beteiligung, Metadaten jeder Fassposition,
Lieferungen und Dokumente sind unabhängig versioniert; andere Positionen
oder Uploads invalidieren keine Metadatenrevision. DELETE akzeptiert
`deleteRevision` der betroffenen Beteiligung bzw. Position; bei Dokumenten
wird wie bei Flaschen der `deleteRevision`-Wert der übergeordneten
Beteiligung geprüft.
Das Löschen einer Fassposition mit Lieferbelegen und das Löschen ihrer
übergeordneten Beteiligung sind zum Schutz der unveränderlichen Belege
nicht zulässig (HTTP 409, `api.errors.caskHasDeliveries`). Fehlende Header
bleiben für ältere API-Clients zulässig; ein tatsächlich abweichender Header
liefert 412. Genau ein Bilddokument einer Beteiligung kann optional als Beteiligungsbild markiert sein. JPG, PNG, WebP und GIF sind zulässig; PDF bleibt ein normaler Dateianhang. Die Auswahl wird ausschließlich als `role` am bestehenden Dokument gespeichert und erscheint auch in der Beteiligungsübersicht. Wird das Bild gelöscht, entfällt die Darstellung.
Neue Fassdokumente liegen in einem typisierten Unterordner
(`documents/cask-<id>/`); bestehende ältere Dokumentpfade bleiben lesbar.
Die UUID-Namensräume von Abfüllungen, Flaschen, Beteiligungen und Positionen
sind unabhängig. Neuanlagen und Lieferungen
unterstützen eine vom Client erzeugte UUID v4 als `creationId` für sichere
Wiederholungen. Stammdaten enthalten Name, Anbieter, Referenz, Erwerbsdatum,
Preis, Währung und Notizen. Positionen verwenden `kind: bottles | fraction | full`,
`percent`, `expected` (bei unbekannter Ausbeute null), `phase` und optionale
Fassdaten. Lieferungen akzeptieren `count` (1–1000), eine bestehende `bottlingId`
oder den Namen `name` einer neuen Abfüllung sowie optional `volumeMl` und
`price` je Flasche. Inventarnummern werden serverseitig zugewiesen. Bereits
übernommene Flaschen bleiben bei Löschung der Beteiligung erhalten. Bei der
Übernahme einer monatsgenauen Destillation (`YYYY-MM`) kann das aktuelle
Abfüllungsmodell nur das Destillationsjahr speichern; der Monat wird nicht in
`distillationDate` übertragen. Das Ursprungsdatum bleibt in der Fassposition
unverändert erhalten.

## Kompatibilität

Inventarnummern sind Strings, nicht Zahlen. Veraltetes `labelCode` wird bei neuen API-Anfragen abgewiesen. `labelType` gehört nicht zu den beschreibbaren Feldern. Alte Sammlungen werden beim Import/Start einschließlich Schema 3 durch den Migrationspfad auf Schema 14 angehoben; neue Daten verwenden ausschließlich `inventoryNumber`.

## Kartenseite und Destilleriestandorte

Die vorhandenen Endpunkte `GET /api/collection`, `POST /api/distilleries` und `PATCH /api/distilleries/:id` unterstützen bei Destillerien **optionale numerische Felder** `latitude` (-90 bis 90) und `longitude` (-180 bis 180). Beide müssen zusammen gesetzt oder mit `null` gelöscht werden. Namen und IDs bleiben unverändert; ältere Sammlungen und ZIP-Backups ohne Koordinaten bleiben kompatibel.

Die Kartenprojektion `GET /api/collection/map` enthält außerdem kompakte
Fasspositionen mit Destillenzuordnung und offener Anspruchsmenge. Marker zählen
physische Flaschen plus noch offene Ansprüche (bei unbekannter Menge 1,
bei abgeschlossenen/stornierten Positionen 0); bereits übernommene Flaschen
werden nicht erneut als offene Ansprüche gezählt.

`POST /api/map/find-distillery` mit `{ "name": "Kilchoman" }` startet **nur nach Benutzeraktion** eine externe OpenStreetMap-Nominatim-Suche und gibt bis zu fünf Kandidaten der Form `{ "name": "…", "latitude": 55.7869, "longitude": -6.4308, "country": "United Kingdom" }` zurück. Dies verändert die Sammlung **nicht**: Erst nach Auswahl und separatem Speichern im Destillerieformular werden Koordinaten und, falls geliefert, das Land übernommen. Das Land bleibt manuell bearbeitbar. Die Suche ist auf eine Anfrage pro 1,2 Sekunden begrenzt, cached Ergebnisse 24 Stunden und kann bei Nichtverfügbarkeit `503`, bei zu rascher Folge `429` liefern. OSM-Nutzungsbedingungen: https://operations.osmfoundation.org/policies/nominatim/.

## Analyse und Datumsfilter

Die Analyse hat **keine eigenen persistierenden API-Endpunkte**. Sie liest `GET /api/collection` und berechnet die 38 Kennzahlen vollständig im Browser (`public/js/domain/analytics.js`). Die globalen Analysefilter werden in die Navigations-URL übernommen; die **Datumsgrenzen** (`YYYY-MM-DD`) sind UI-Zustand für die Zeitdiagramme und werden vor der Monats-/Jahresaggregation angewandt. Es werden keine Abfüllungs- oder Flaschenfelder durch diese Auswertung geschrieben.


## Lager-API

Die Lagerdaten werden unabhängig von der Sammlung gespeichert. Alle Ressourcen liegen unter `/api/warehouse`. Raum-/Möbel-/Fach-IDs und Flaschen-IDs werden unverändert als stabile Referenzen genutzt.

| Methode | Pfad | Funktion |
|---|---|---|
| GET | `/api/warehouse` | Räume, Möbel, Fächer, gültige Zuordnungen und lesbare Flaschenliste (mit `photoPath`, Alkoholgehalt, aktueller Verkostungsbewertung und den in der Flaschenvorschau benötigten Kauf-, Status- und Kommentarfeldern; keine vollständigen Abfüllungs-, Foto-, Dokument- oder Verkostungsdatensätze) |
| GET | `/api/warehouse/rooms/:id/contours` | Abgeleitete, zwischengespeicherte Silhouettenstatistiken je zugeordneter Flaschen-ID; ohne geeignetes Bild fehlt der Eintrag |
| POST / PATCH / DELETE | `/api/warehouse/rooms` bzw. `/api/warehouse/rooms/:id` | Raum anlegen, bearbeiten, entfernen |
| PATCH | `/api/warehouse/rooms/:id/groups` | Möbelgruppe erstellen, bearbeiten, löschen oder Möbel zuweisen; atomar, `If-Match` mit `groupRevision` |
| POST | `/api/warehouse/rooms/:id/furniture` | Lagermöbel im Raum erstellen |
| PATCH / DELETE | `/api/warehouse/furniture/:id` | Lagermöbel bearbeiten/entfernen |
| PATCH | `/api/warehouse/furniture/bulk` | Ausgewählte Eigenschaften mehrerer Möbel atomar ändern (`ids`, `changes`) |
| POST | `/api/warehouse/furniture/bulk/delete` | Mehrere ausgewählte Möbel atomar löschen (`ids`); belegte Möbel verhindern die gesamte Löschung |
| POST | `/api/warehouse/furniture/:id/copy` | Möbel (optional in anderem Raum) kopieren. Body `{ "roomId": "zielraum", "name": "...", "withShelves": true }` (alles optional); neue IDs, keine Zuordnungen. Bei fehlendem Platz 409 |
| POST | `/api/warehouse/furniture/:id/photos` | Möbelbild hinzufügen (JSON `{ "image": "data:image/...;base64,..." }`), Rückgabe Foto-ID und Bildpfad |
| PUT | `/api/warehouse/furniture/:id/photos/order` | Möbelfotos umsortieren, Body `{ "photoIds": ["..."] }` |
| DELETE | `/api/warehouse/furniture/:id/photos/:photoId` | Möbelbild einschließlich Bilddatei löschen |
| POST | `/api/warehouse/furniture/:id/shelves` | Fach anlegen |
| PATCH / DELETE | `/api/warehouse/shelves/:id` | Fach bearbeiten/entfernen |
| POST | `/api/warehouse/shelves/:id/copy` | Fach (optional in anderes Möbel) kopieren. Body `{ "furnitureId": "zielmoebel", "name": "..." }` (optional), Kapazität wird übernommen, keine Zuordnungen |
| PUT | `/api/warehouse/bottles/:id` | Einzelne physische Flasche zuordnen, Body `{ "shelfId": "fach-id" }`, oder mit `null` entkoppeln; bei bestaetigter Ueberbelegung optional `increaseCapacityTo` als maximal genehmigte neue Kapazitaet |
| POST | `/api/warehouse/bottles/bulk` | Bis zu 500 verschiedene physische Flaschen gemeinsam zuordnen: `{ "ids": ["id1", "id2"], "shelfId": "fach-id" }`; `null` hebt die Zuordnung auf. Kapazitaetspruefung und Speicherung atomar; bei Platzmangel HTTP 409 ohne Teilzuordnung, es sei denn `increaseCapacityTo` ist nach Benutzerbestaetigung ausreichend |

Lagermöbel-POST/-PATCH erlauben zusätzlich `elevation` (Unterkante über Boden, 0–10 m) und `itemHeight` (Möbelhöhe, 0,1–5 m). Beide Felder sind für Bestandsdaten optional. Der Typ `haengeregal` ist zulässig; die Kopierfunktion berücksichtigt getrennte Höhenbereiche bei gleichen Grundflächen. Die Gesamtkapazität pro Raum wird clientseitig aus den vorhandenen Fachkapazitäten ermittelt, nicht als redundantes Datenfeld gespeichert.

Validierungsfehler liefern HTTP 400; unbekannte IDs 404, ein volles Fach oder eine versuchte Löschung belegter Orte 409. Eine Lageroperation verändert nie `collection.json`. CSV- und XLSX-Sammlungslisten enthalten keine Lagergeometrie oder Lagerzuordnungen; die vollständigen ZIP-Backups enthalten `data/warehouse.json`. [Details](LAGER.md).

## Gemischte Lagerfächer und Mehrfachbearbeitung

- `POST /api/bottlings` / `PATCH /api/bottlings/:id`: Ein `flavorProfile` wird auf Abfüllungsebene abgelehnt. Es gehört ausschließlich zu einer eigenen oder externen Verkostung. Dort sind zehn Achsen zulässig; die bisherigen acht Felder bleiben für ältere Clients weiterhin gültig. Die zwei neuen Achsen `smoky`, `medicinal` sind bei älteren Profilen `null` (nicht erfasst). Zwischenzeitliche elf-Achsen-Profile mit `fiery` können noch eingelesen werden; `fiery` wird beim Normalisieren verworfen.
- Möbelfotos werden in `warehouse.json` als sortiertes `photos`-Array zugeordnet. Maximal 24 Bilder pro Möbel; vollständige ZIP-Backups umfassen das Bildverzeichnis und die Zuordnungen.
- `PATCH /api/warehouse/rooms/:id/groups`: `operation` ist `create` (Name und `furnitureIds`), `edit` (zusätzlich `groupId`, vollständige neue Mitgliederliste), `assign` (`groupId` oder `null`, `furnitureIds`) oder `delete` (`groupId`). IDs müssen zum selben Raum gehören. Der von `GET /api/warehouse` gelieferte Raumvalidator `groupRevision` umfasst Gruppen und Möbelmitgliedschaften, unabhängig von den übrigen Raumdaten. Ein Möbel hat höchstens eine Gruppe. Löschen entfernt ausschließlich die Gruppe und deren Mitgliedschaften. Alte Lager- und Raumtransferdateien ohne Gruppen bleiben gültig.
- `POST /api/warehouse/furniture/:id/shelves` / `PATCH /api/warehouse/shelves/:id`: Fachname, `capacity`, optional `front` (`open`, `door`, `glass`, `drawer`, `null`) und `heightCm` (5–500 cm oder `null`). Ohne Angabe gelten Frontstandard und automatische Höhenverteilung.
- `PATCH /api/warehouse/shelves/:id/move` mit `{"direction":"up"}` bzw. `{"direction":"down"}` ändert die Reihenfolge von unten nach oben; IDs und Flaschenzuordnungen bleiben erhalten.
- `POST /api/warehouse/shelves/:id/copy` und `POST /api/warehouse/furniture/:id/copy` übernehmen auch Fachfronten und Höhen, aber **keine** Flaschenzuordnungen. Wird die Möbelhöhe überschritten, antwortet die API mit HTTP 409.
- `PATCH /api/warehouse/furniture/bulk` mit `{"ids":["..."],"changes":{"rotation":90,"elevation":1}}` ändert ausgewählte Eigenschaften bei allen Möbeln atomar. Unterstützt `rotation`, `elevation`, `itemHeight`, `width`, `depth`, `leftSidePanel`, `rightSidePanel`, `backPanel`, `doorLeaves` und `glassFrame`. Sind Maße/Positionen oder bereits definierte Fachhöhen ungültig, wird nichts gespeichert.

Möbel bieten außerdem optionale Seitenwände, Rückwand, Türflügel und Glasrahmen. Zusammenhängende `doorRanges` legen Fronten über fortlaufende Fachnummern fest (von unten nach oben, keine Überlappungen). Leere Fachkapazität (`null`) ist unbegrenzt; `0` verbietet jede Flaschenzuordnung. Fuer positive, zu kleine Kapazitaeten kann das Frontend nach einer ausdruecklichen Rueckfrage `increaseCapacityTo` (ganze Zahl bis 10000) mitsenden. Der Server erhoeht die Fachkapazitaet **nur auf den tatsaechlich benoetigten Wert** und fuehrt die Zuordnungen im selben atomaren Vorgang durch. Ist der Bedarf hoeher als der genehmigte Wert, bleibt alles unveraendert (HTTP 409). Fuer Kapazitaet 0 ist diese Freigabe gesperrt.

`warehouse.json` behält `schemaVersion: 1` und ist rückwärtskompatibel. Das Collection-JSON wird nicht durch Lagerbefehle verändert.

## Optionale Foto-Freistellung

- `PUT /api/bottles/:bottleId/photos/:photoId/cutout` – `{ "image": "data:image/png;base64,..." }` speichert eine neue transparente Ableitung. Optional erlaubt der Request zusätzlich `{ "adjustment": { "image": "data:image/webp;base64,...", "settings": { "exposure": 0.5 } } }`, um die korrigierte Vorschau **atomar zusammen mit der Freistellung** abzulegen. Die Basismaske ist uneditiert; die aktuelle Korrektur wird nur einmal auf das freigestellte Bild angewendet. Vorhandene Korrekturen des Originalbilds werden nicht gelöscht. Der Server entscheidet über Quellpfade und Dateinamen.
- `PATCH /api/bottles/:bottleId/photos/:photoId/cutout` – `{ "selected": true|false }` wechselt die Anzeige zwischen Freistellung und unverändertem Original.
- `DELETE /api/bottles/:bottleId/photos/:photoId/cutout` – entfernt ausschließlich die Ableitung; das Original bleibt erhalten.

Alle drei Endpunkte sind normale schreibende JSON-/Origin-geschützte APIs. Die bestehenden Foto-IDs und Sammlungsrouten ändern sich nicht. Das optionale Feld `photos[].cutout` wird in der Sammlung zurückgegeben und bei Backup/Restore erhalten. Einzelheiten: [PHOTO_FREISTELLUNG.md](PHOTO_FREISTELLUNG.md).

### Schema-Upgrade 5 → 6

Der historische Upgrade-Schritt von Schema 5 auf Schema 6 ergänzt das Feld `ratingComment`.
Dabei bleiben alle Verkostungen, externen Verkostungen, Flights und bereits gespeicherten `ratingComment`-Felder erhalten.
Das optionale Textfeld `ratingComment` darf bei eigenen und externen Verkostungen bis zu 10.000 Zeichen enthalten.
Beim direkten Upgrade auf das aktuelle Schema 14 wird dieser Schritt verlustfrei mit den folgenden Upgrades kombiniert.

### Schema-Upgrade 6 → 7

Schema 7 ergänzt das optionale boolesche Feld `bottles[].files[].purchaseEvidence`. Beim Start sowie bei der ZIP-Wiederherstellung wird Schema 6 verlustfrei angehoben. Nicht gekennzeichnete Anhänge bleiben unklassifiziert; bereits vorhandene explizite Kennzeichnungen bleiben erhalten. Fotos, Originaldokumente, Prüfsummen, Verkostungen und Lagerzuordnungen werden nicht verändert. Vor einer automatischen Migration beim Start wird die Originaldatei unter `backups/pre-schema12-…json` gesichert; unbekannte neuere Schemata werden abgewiesen.

### Schema-Upgrade 7 → 8

Die physische Sammlung wird auf vier Dateien aufgeteilt: `collection.json` (Schema 8), `settings.json`, `externalTastings.json` und `tastingFlights.json` (je Schema 1). Die Sammlungs-API enthält alle Felder gemeinsam; damalige Schema-8-ZIP-Backups enthalten alle vier Dateien. Fehlende oder widersprüchliche Teildateien eines Schema-8-Backups werden abgewiesen. Die Migration erhält alle IDs, Einstellungen, Verkostungen und Flight-Zuordnungen.

### Schema-Upgrade 8 → 9

`distilleries.json` (Schema 1) ergänzt die vier bisherigen Dateien; die Destillerien einschließlich IDs und individuellen Metadaten werden verlustfrei übernommen. Die Sammlungs-API liefert eine vollständige Sammlung. Schema-8-ZIPs mit vier Dateien können migriert werden. Vor einer automatischen Migration der vier Schema-8-Dateien wird eine vollständige logische Schema-8-Sammlung als JSON unter `backups/pre-schema12-…json` gesichert. Unterbrochene Schema-8-Journale werden vor dem Upgrade wiederholt.

Bei dateiübergreifenden Änderungen bestätigt ein erfolgreicher HTTP-Status den dauerhaft geschriebenen Datenbestand, auch wenn das Entfernen des Journals noch aussteht. Weitere Zugriffe prüfen die Recovery. HTTP 503 mit `api.errors.collectionCommitPending` bezeichnet eine dauerhaft vorgemerkte Änderung mit ausstehender Veröffentlichung; `api.errors.collectionCommitUnconfirmed` bezeichnet eine sichtbare Änderung, deren Dauerhaftigkeit nicht bestätigt werden konnte. In beiden Fällen die Änderung nicht blind wiederholen. Wenn eine frühere Änderung den nächsten Zugriff blockiert, meldet HTTP 503 `api.errors.collectionRecoveryRequired`; die neue Anfrage hat dann keine Änderung durchgeführt.

### Schema-Upgrade 9 → 10

Das optionale Feld `subtitle` (maximal 180 Zeichen) ergänzt Abfüllungen und `externalTastings[].bottling`. Die Felder `name` und `brand` bleiben unverändert. API-Antworten und State-Deltas liefern für eigene und externe Abfüllungen das schreibgeschützte Metadatum `fullName` (`name` mit optionaler Zusatzbezeichnung, getrennt durch ` · `). Die UI verwendet dieses Feld direkt; es wird nicht in JSON-Dateien oder Backups gespeichert. `POST` und `PATCH` akzeptieren die Zusatzbezeichnung als Text; ein leerer String löscht sie, bei Abfüllungen auch `null`. Nicht übermittelte Felder bleiben beim Bearbeiten erhalten. Dieser Schritt führte Collection-Schema 10 und `externalTastings.json` Schema 2 ein. Im aktuellen Collection-Schema 14 bleibt das Sidecar-Schema 2 erhalten. Alle anderen Teildateien behalten Schema 1. Ältere Datenstände und ZIP-Backups werden migriert; alte Journale werden im ursprünglichen Format wiederhergestellt, bevor das Upgrade beginnt. Beim Start wird der vollständige alte Bestand unter `backups/pre-schema12-…json` gesichert. Die Suche berücksichtigt die Zusatzbezeichnung, CSV exportiert sie separat, der Versicherungsreport enthält sie im Flaschennamen.

### Anbieterunabhängiger externer Import

Der URL-Fragment-Import `#wcm-import=` akzeptiert URL-kodiertes JSON mit `version: 2`, `source: "external"` und `fields.name`. `fields.whiskybaseId` und `fields.whiskybaseUrl` sind unabhängige optionale Abfüllungsattribute; eine vorhandene URL darf ohne ID übertragen werden. Sind beide angegeben, müssen ihre Referenzen übereinstimmen. WCM ruft diese URL nicht ab. Auch beim Anlegen und Ändern von Abfüllungen werden neue bzw. geänderte Referenzen geprüft: numerische ID (1 bis 12 Ziffern), HTTPS-URL einer Abfüllung auf `whiskybase.com` oder `www.whiskybase.com`, ohne Zugangsdaten oder abweichenden Port, und übereinstimmende IDs. Leere Werte sind zulässig; ungültige Referenzen führen zu HTTP 400 (`api.errors.invalidWhiskybaseReference`). ZIP-Wiederherstellungen erhalten auch historische Referenzwerte unverändert, damit ältere Sicherungen verlustfrei wiederherstellbar bleiben. Die übrige Schema- und Konsistenzvalidierung bleibt verpflichtend. Ungültige oder widersprüchliche URLs werden weder verlinkt noch in CSV ausgegeben; unveränderte Altwerte verhindern keine sonstigen Bearbeitungen. Neue oder geänderte Referenzen bei einzelnen Abfüllungen müssen weiterhin die strengeren Regeln erfüllen. Weitere unterstützte Felder werden zur Übernahme angeboten. `distilleryName`, `imageToken` und eine rein informative `referenceId` sind optional.

Über `/api/import-image/stage` übertragene Bilder werden erst nach ausdrücklicher Zuordnung gespeichert und als Referenzfoto gekennzeichnet. Die optionale Quellenangabe `source: "whiskybase"` beim Staging bleibt erhalten (WB-Kennzeichnung); fehlende oder andere Quellen werden als `source: "external"` gespeichert (REF-Kennzeichnung). Eine Whiskybase-URL an der Abfüllung allein belegt nicht die Herkunft des Bildes. Beide Quellen zählen nicht als eigenes Versicherungsfoto. Backups mit neuen externen Referenzbildern benötigen einen Stand, der diese Quellenkennzeichnung unterstützt.

Abfüllungen unterstützen fünf unabhängige optionale Eigenschaften: Farbstoff, Kühlfiltrierung, Fassstärke, Einzelfassabfüllung und Standardsortiment. Die generische Importvorschau und die Sammlungsfilter unterstützen alle fünf. Im JSON-Schema 14 stehen `coloured`, `chillFiltered`, `caskStrength`, `singleCask` und `coreRange` jeweils für `true` (zutreffend), `false` (nicht zutreffend) oder `null` bzw. fehlend (unbekannt). Fehlende Importwerte überschreiben keine bekannten Angaben. CSV exportiert diese Eigenschaften als lokalisierte Ja-/Nein-Werte (`Ja`/`Nein` oder `Yes`/`No`) oder leere Zelle; XLSX verwendet boolesche Werte oder leere Zellen. Die interne JSON-Speicherung und ZIP-Sicherungen erhalten die Werte in Schema 14.

### Schema-Upgrade 10 → 11: Ergänzende Abfüllungs- und Flaschenmetadaten

Collection-Schema 11 ergänzte die optionalen Abfüllungsfelder `label`, `bottledFor`, `market` (Strings bis 180 Zeichen oder `null`) und `coreRange` (Boolean oder `null`). `bottles[].bottleNumber` ist eine individuelle, nicht global eindeutige Flaschennummer (String bis 180 Zeichen oder `null`), unabhängig von der Inventarnummer. Fehlende Werte bleiben beim Upgrade unbekannt. Die Sidecar-Schemas und der externe Importvertrag Version 2 bleiben unverändert. Der externe Import akzeptiert die vier Abfüllungsfelder, niemals die individuelle Flaschennummer.

### Collection-Schema 12: Mehrere Destillationsangaben

`distillationYears: number[]` enthält alle bekannten Jahre (auch aus exakten Daten abgeleitete), `distillationDates: string[]` alle bekannten ISO-Kalenderdaten. Beide Listen sind optional, sortiert und dedupliziert (maximal 100 Einträge je Liste). Leere Listen löschen die jeweiligen Angaben; Jahre vorhandener exakter Daten werden erneut abgeleitet. Die bisherigen Einzelfelder bleiben als kompatible Einzelwertprojektion erhalten, bei mehreren Werten `null`. Ein skalarer Schreibzugriff darf eine bestehende Mehrfachliste nicht ersetzen. Migration von Schema 11 sichert den Altbestand unter `backups/pre-schema12-…json`. Der externe Importvertrag Version 2 akzeptiert beide optionalen Listen und ältere skalare Angaben. Fehlende Angaben überschreiben keine vorhandenen Werte. Abfülldatum und Abfülljahr bleiben unverändert. Jahresfilter treffen auf mindestens ein bekanntes Jahr zu; die Analyse zählt jede Kombination einmal.

### Collection-Schema 13: Fassanteile

`caskParticipations` ist eine optionale Liste im logischen Sammlungsformat. Jeder
Eintrag enthält Stammdaten der Beteiligung, `positions[]` mit unabhängigen
Flaschenansprüchen (`kind: "bottles"`), prozentualen Anteilen (`"fraction"`) oder
ganzen Fässern (`"full"`), sowie `files[]` für Vertragsdokumente.
`positions[].deliveries[]` referenziert tatsächlich übernommene Flaschen.
Die Fassverwaltung bearbeitet diese Daten über `/api/cask-participations`; die
physische Sammlung enthält erst nach einer Übernahme neue Flaschen.

Bestehende Schema-12-Sammlungen und Backups werden beim Start bzw. Restore
verlustfrei auf Schema 13 und anschließend Schema 14 angehoben, **ohne vorhandene `caskParticipations` zu
ersetzen oder eine bisher fehlende Liste anzulegen**. Auch offene Journale von
Schema 12 werden zunächst im ursprünglichen Format wiederhergestellt. Vor
der automatischen Migration wird ein vollständiger Bestand unter
`backups/pre-schema13-…json` gesichert. `warehouse.json` und die vier
Collection-Sidecars behalten ihre jeweiligen eigenen Schemaversionen.

### Collection-Schema 14: Eigene Kategorien

Das optionale Feld `settings.customCategories` speichert eigene Kategorien als Liste
von Objekten mit stabiler `custom_`-UUID und Namen. Beim Upgrade aus Schema 13
werden vorhandene Abfüllungen, Einstellungen und Fassanteile unverändert
übernommen; fehlende Kategorienlisten bleiben optional. Der Import älterer
Backups migriert auf Schema 14. Bestehende Standardkategorien und die
internen `whiskyType`-IDs bleiben unverändert.

### Zusätzliche Abfüllungskategorien

`PUT /api/settings/categories` ersetzt die Liste der individuell angelegten Kategorien
in den Sammlungseinstellungen. Anfrage: `{ "categories": [{ "id": "custom_17219328-2e95-47fb-9142-9088ed91cc6a", "name": "Vodka" }] }`.
Die IDs bleiben beim Umbenennen stabil. Standardkategorien können nicht verändert werden.
Eine nicht eindeutige eigene Kategoriebezeichnung (einschließlich einer vorhandenen Standardkategorie, ohne Beachtung der Groß-/Kleinschreibung) wird mit 409 `api.errors.categoryNameTaken` abgewiesen; ungültige IDs, Namen und Strukturen behalten 400 `api.errors.invalidCollectionSettings`.
Eine von Abfüllungen, gespeicherten Ansichten oder Erfassungsprofilen eines beliebigen Kontos verwendete Kategorie kann nicht gelöscht werden (409 `api.errors.categoryStillUsed`). Dies gilt auch für beschädigte Profil-Einträge, deren ursprüngliche Referenz noch erkennbar ist. Ist die Profildatei unlesbar, wird die Löschung mit 503 `api.errors.captureProfilesStorageInvalid` abgewiesen. Eine erfolgreiche Entfernung setzt voraus, dass die Referenz zuvor explizit korrigiert oder entfernt wurde. Das bestehende
`If-Match`-Verfahren für Sammlungseinstellungen schützt vor konkurrierenden Änderungen.
Eigene Kategorien sind in `settings.json` enthalten und werden mit vollständigen Backups
wiederhergestellt. Das bestehende Abfüllungsfeld `whiskyType` bleibt unverändert.

## Bestandsprüfung

`POST /api/inventory-check` mit `{"deep":false}` liefert eine Auftrags-ID. `GET /api/inventory-check/:id` meldet die Anzahl geprüfter Verweise und nach Abschluss `result` mit Zeitpunkt, Prüfmodus, Größen in Byte, freiem Platz und Befunden mit relativen Pfaden. `DELETE /api/inventory-check/:id` beendet den Auftrag. Bei Loginpflicht ist das startende Administratorkonto erforderlich. Pro Instanz läuft eine Prüfung. Änderungen an Sammlung oder Lager verwerfen das Ergebnis (409). Eine zweite gleichzeitig gestartete Prüfung liefert 409. Der letzte Bericht bleibt höchstens zehn Minuten nach Abschluss abrufbar. Ein neuer Auftrag ersetzt den abgeschlossenen Auftrag sofort. Bei einer unbekannten oder abgelaufenen Auftrags-ID sowie beim Abruf durch ein anderes Administratorkonto antwortet der Server mit 404.

Für geeignete unzugeordnete Bilder enthält der Befund eine temporäre `imageId`. `DELETE /api/inventory-check/:id/images/:imageId` entfernt genau das bestätigte Bild aus dem aktuellen abgeschlossenen Auftrag des prüfenden Administrators (bei abgeschalteter Anmeldung im Gastbetrieb). Der Server verwendet ausschließlich die gespeicherte Zuordnung der Kennungen. Er akzeptiert keinen vom Client gewählten Dateipfad. Die Antwort enthält `unused` und `free` in Byte. Ein unbekannter oder abgelaufener Auftrag ergibt 404, eine ungültige Zuordnung, eine geänderte Datei oder ein veralteter Prüfstand 409.

Die Mehrfachauswahl verwendet pro Bild einen eigenen DELETE-Aufruf. Jeder Aufruf prüft die Berechtigung und den Dateistand erneut. Beim ersten Fehler sendet die Oberfläche keine weiteren Löschanfragen für diese Auswahl. Frühere erfolgreiche Löschungen bleiben wirksam.

Bei der Nachbearbeitung senden die PUT-Anfragen für Freistellungen und Bildkorrekturen optional `expectedPhoto` mit dem zuvor gelesenen Fotoobjekt. Eine seitdem geänderte Bildversion führt innerhalb der Schreibwarteschlange zu 412. Bereits vorhandene Aufrufer ohne diese Bedingung behalten ihr Verhalten.
