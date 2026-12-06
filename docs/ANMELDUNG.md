# Anmeldung und Nutzerverwaltung

## Aktivierung und erster Zugang

Die Loginpflicht ist standardmäßig **aus**. Auch ohne Login kann die Sammlung wie bisher genutzt werden. Die Nutzerverwaltung ist unabhängig davon geschützt.

Beim ersten Start legt der Server `admin` mit einem **einmaligen, zufällig generierten Startpasswort** an und protokolliert es genau einmal. Das Passwort steht in der Serverausgabe oder unter Docker in `docker compose logs app`. Beim ersten Login muss `admin` ein neues Passwort mit mindestens 12 Zeichen wählen. Das Startpasswort wird nur als Hash im Kontenspeicher abgelegt; die Anwendung gibt es nicht erneut aus. Server- und Docker-Logs können die ursprüngliche Ausgabe dauerhaft enthalten; Logs daher vertraulich behandeln und das Passwort umgehend ändern.

Im Seitenmenü **Anmelden** wählen. Nach dem Passwortwechsel über **Einstellungen → Nutzerverwaltung** die Loginpflicht nach Bedarf einschalten oder ausschalten. Auch wenn sie ausgeschaltet ist, können nur authentifizierte Administratoren die Benutzerverwaltung betreten und die Sicherheitskonfiguration ändern. Eine Bestätigung erscheint als Anwendungsdialog.

## Konten und Berechtigungen

Der Administrator kann weitere Benutzer mit Namen (3–32 Zeichen: `a-z`, `0-9`, `.`, `_`, `-`) und einem temporären Passwort von mindestens 12 Zeichen anlegen. Neue Benutzer haben die Rolle `user`, dürfen alle bisherigen Sammlungsfunktionen verwenden und müssen ihr Passwort beim ersten Login ändern. Sie können weder Benutzer verwalten noch die Loginpflicht ändern oder bei aktiver Loginpflicht administrative Backup-Funktionen nutzen. Weitere Administratoren können über **Einstellungen → Nutzerverwaltung → Zum Administrator machen** ernannt werden. Administratoren können dort auch wieder zu normalen Nutzern herabgestuft werden. Jede Rollenänderung erfordert eine Bestätigung und widerruft sämtliche Sitzungen des betroffenen Kontos, damit vorhandene Sitzungstokens keine neuen Rechte erhalten. Die eigene Herabstufung ist nur zulässig, wenn ein anderer Administrator mit abgeschlossenem Passwortwechsel vorhanden ist; dabei wird man abgemeldet. Mindestens ein solcher Administrator bleibt erhalten. Der verpflichtende erste Passwortwechsel bleibt auch bei einer Beförderung bestehen. Feinere Berechtigungsrollen werden nicht unterstützt.

Der Administrator kann Passwörter anderer Benutzer zurücksetzen oder normale Nutzerkonten löschen (Administratorenkonten müssen zunächst herabgestuft werden); die betroffenen aktiven Sitzungen werden sofort ungültig. Jeder angemeldete Benutzer kann im Seitenmenü sein eigenes Passwort ändern und sich abmelden.

## Speicherung, Sicherung und Sicherheit

Die Konten und die Einstellung zur Loginpflicht liegen in `data/user.json` unter `WHISKY_DATA_DIR`, im Docker-Container unter `/srv/whisky/data/user.json` (auf dem Host unter `${WCM_DATA_DIR}/storage/data/user.json`). Die Datei wird atomar mit Dateirechten 0600 geschrieben und liegt nicht unter dem Webverzeichnis. Passwörter werden nicht verschlüsselt gespeichert, sondern als individuelle, gesalzene **scrypt-Hashes** (`N=131072`, `r=8`, `p=1`, 64-Byte-Ableitung). Damit sind sie nicht zurückentschlüsselbar.

Sitzungen verwenden zufällige 256-Bit-Tokens in **HttpOnly**, **SameSite=Strict**-Cookies, unter HTTPS zusätzlich **Secure**. Sitzungen laufen nach 12 Stunden absolut oder 2 Stunden Inaktivität ab und gehen beim Server-Neustart verloren. Automatische GET-Statusabfragen der Schnellerfassung prüfen die Anmeldung, verlängern die Inaktivitätsfrist aber nicht. Reguläre Benutzeraktionen bleiben davon unberührt.

Die [Schnellerfassung](SCHNELLERFASSUNG.md) verwendet zusätzlich zur normalen Anmeldung einen temporären Kopplungscode und getrennte Geräte-Tokens. Bei aktiver Loginpflicht müssen beide Browser mit demselben WCM-Konto angemeldet sein; bei deaktivierter Loginpflicht ist auch eine gemeinsame Gast-Kopplung möglich. Der Kopplungscode und das Geräte-Token ersetzen weder das Login noch die normale Zugriffsprüfung für Fotos oder Bestandsänderungen. Die Kopplung wird serverseitig getrennt von der Login-Sitzung gespeichert und kann nach einer erneuten Anmeldung im gleichen Browser innerhalb ihrer Gültigkeit fortgesetzt werden.

Für Loginversuche gelten fünf Fehlversuche je Konto und direkter Peer-IP sowie zwanzig Fehlversuche insgesamt je Peer-IP. Bereits laufende Passwortprüfungen reservieren einen Versuch, sodass parallele Anfragen die Grenzen nicht umgehen können. Nach Erreichen eines Limits gilt eine Sperre von 60 Sekunden. Danach wird zunächst nur ein neuer Versuch gleichzeitig zugelassen; nach fünf Minuten ohne weitere Fehlversuche verfällt die Historie. Ein erfolgreicher Login setzt nur den Kontozähler zurück. Es sind höchstens vier gleichzeitig zugelassene Login-Passwortprüfungen und 4.096 Zählereinträge pro Serverprozess möglich; bei ausgeschöpfter Kapazität antwortet der Server ebenfalls mit HTTP 429. Die Zähler liegen im Arbeitsspeicher und werden beim Prozessneustart zurückgesetzt. Hinter einem Reverse Proxy teilen sich Clients den Zähler seiner direkten IP; weitergereichte IP-Header werden nicht vertraut. Dadurch können wiederholte Fehlversuche eines einzelnen Clients zeitweise die Anmeldung aller über denselben Proxy angebundenen Nutzer sperren. Bereits angemeldete Sitzungen bleiben davon unberührt. Bei einer Sperre die fehlerhaften Anmeldeversuche beenden und die Sperrfrist abwarten; der Anmeldeschutz sollte nicht als Gegenmaßnahme deaktiviert werden. Bei direktem HTTPS-Zugriff gelten die Zähler pro direkter Peer-IP.

Nach einer externen Änderung oder Wiederherstellung von `user.json` werden vorhandene Sitzungen bereits beim nächsten Zugriff ungültig. Laufende Passwortprüfungen dürfen danach keine Sitzung aus veralteten Zugangsdaten erstellen. Schreibanfragen mit JSON-Body werden nach dem Einlesen erneut auf ihre Berechtigung geprüft.

Die Authentifizierung ersetzt nicht HTTPS. WCM ist für ein vertrauenswürdiges privates LAN oder VPN vorgesehen, nicht für den direkten öffentlichen Internetzugriff. Die Loginpflicht ist bei gemeinsam genutzten Netzen zu aktivieren. Eine Host-Allowlist oder ein gültiges Zertifikat ersetzt keine Netzwerk-Zugriffskontrolle. Router-Portfreigaben und unbeschränkte IPv4-/IPv6-Erreichbarkeit vermeiden. Auch angemeldete normale Nutzer dürfen die gemeinsame Sammlung verändern; getrennte Mandanten oder feinere Rollen sind nicht vorgesehen.

Die bestehende AES-verschlüsselte ZIP-Sicherung enthält auch `data/user.json` mit den Passwort-Hashes. Bei einer Wiederherstellung können die damaligen Nutzer und Passwörter wieder aktiv werden. Fehlt `user.json` in einem älteren ZIP, bleiben die aktuellen Konten und Login-Einstellungen erhalten. Backups daher nur verschlüsselt aufbewahren. Bei aktiver Loginpflicht benötigen sämtliche administrativen Backup-Operationen zusätzlich zum Backup-Administrator-Schlüssel eine angemeldete App-Administratorrolle mit abgeschlossenem Passwortwechsel. Bei deaktivierter Loginpflicht genügt wie bisher der Backup-Schlüssel. Der bestehende Backup-Worker nutzt weiterhin seinen separaten Worker-Token.

**Externe Browser-Erweiterung:** Mit der separaten Browser-Erweiterung funktioniert die Bildübernahme auch bei aktivierter Loginpflicht. Die Extension nutzt einen bestehenden oder neu geöffneten Collection-Manager-Tab für einen gleichursprünglichen Upload mit dessen Sitzung; Zugangsdaten und Sitzungscookie werden nicht in der Extension abgelegt. Der Benutzer muss im Manager angemeldet sein und den ersten Passwortwechsel abgeschlossen haben. Andernfalls den Manager-Tab öffnen, anmelden und den Import erneut auslösen. Bildübertragungen ohne gültige Sitzung sind bei aktivierter Loginpflicht gesperrt. `EXTENSION_IDS` ist für den neuen Tab-basierten Upload nicht nötig.

## Administrator-Passwort vergessen

Für die Wiederherstellung ist Schreibzugriff auf das lokale Datenverzeichnis erforderlich. Das erzeugte Passwort erscheint nur im Terminal; der nächste Login erzwingt wieder einen Passwortwechsel. Bei mehreren Administratoren setzt das Skript das Passwort des ersten Administratorkontos in der Kontendatei zurück. Andere Nutzer, Sammlungsdaten und der Login-Schalter bleiben erhalten.

Vor dem Zurücksetzen die Anwendung vollständig stoppen, damit kein laufender Schreibvorgang oder Restore den Kontenbestand gleichzeitig verändert. Ein unterbrochener Restore muss zuerst durch einen normalen Anwendungsstart abgeschlossen werden.

Lokal im Projektverzeichnis (bei gestopptem Server):

```bash
npm run auth:reset-admin
```

Im Docker-Setup im Verzeichnis der `docker-compose.yml`:

```bash
docker compose stop app
docker compose run --rm --no-deps app node scripts/reset-admin-password.js
docker compose start app
```

Nach dem Zurücksetzen werden vorhandene Admin-Sitzungen beim nächsten Zugriff ungültig. `user.json` darf **nicht** gelöscht oder manuell umgeschrieben werden, um die Anmeldung zu umgehen. Eine beschädigte Datei verhindert den Serverstart; wenn sie im laufenden Betrieb fehlt, werden Zugriffe aus Sicherheitsgründen verweigert. Beim Neustart ohne Datei würde eine neue Ersteinrichtung beginnen und die Loginpflicht wäre zunächst deaktiviert. Deshalb `user.json` nicht löschen, sondern das Wiederherstellungsskript verwenden.

## Ressourcenbedarf der Passwortprüfung messen

Auf dem vorgesehenen Server kann die unveränderte scrypt-Konfiguration mit synthetischen Zugangsdaten gemessen werden. Das Werkzeug liest keine Konten und schreibt keine Daten. Es liefert die Gesamtlaufzeit, die Latenz je Ableitung sowie die abgetastete Prozess-RSS (Ausgangswert, Spitzenwert und Differenz) als JSON. Je gleichzeitiger Ableitung können etwa 128 MiB zusätzlich benötigt werden. Zunächst mit einer Ableitung beginnen; vier parallele Ableitungen nur bei ausreichendem freiem Speicher und außerhalb kritischer Betriebszeiten messen.

```bash
node scripts/benchmark-auth.js 1
node scripts/benchmark-auth.js 4
```

Für einen isolierten Messlauf im Docker-Setup:

```bash
docker compose run --rm --no-deps app node scripts/benchmark-auth.js 1
docker compose run --rm --no-deps app node scripts/benchmark-auth.js 4
```

Die Messung verwendet dieselben KDF-Parameter wie die Anwendung, bildet aber weder HTTP-Latenz noch die zusätzliche Last durch Bildverarbeitung oder Backups ab. Für die Abnahme auf dem Raspberry Pi zusätzlich reale Anmeldungen während normaler Nutzung, während Fotoverarbeitung und während eines Backups messen. Kryptografische Parameter erst nach belastbaren Messungen bewerten; bei Speicherengpässen ist die Parallelität der Passwortoperationen der erste Ansatzpunkt.
