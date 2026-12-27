# Anmeldung und Nutzerverwaltung

## Aktivierung und erster Zugang

Loginpflicht standardmäßig **aus**; Nutzerverwaltung immer geschützt. Ohne Loginpflicht kann jedes Gerät, das WCM über das Netz erreicht, die Sammlung lesen und ändern. Bei Neuinstallationen weisen die Serverausgabe und ein einmaliger Hinweis pro Installation bis zur Bestätigung oder zum Abschluss des ersten Administrator-Passwortwechsels darauf hin. Der Hinweis bietet die direkte Aktivierung der Loginpflicht nach Eingabe des einmaligen Administrator-Startpassworts oder das bewusste Fortfahren ohne Loginpflicht an. Die Aktivierung wird serverseitig gespeichert; anschließend bleibt der erste Passwortwechsel zwingend. Das Fortfahren schließt den Ersteinrichtungshinweis serverweit in `user.json` ab, ohne die Loginpflicht oder Zugangsdaten zu ändern. Weitere Geräte erhalten keinen erneuten Hinweis. Jedes Gerät mit Zugriff auf die noch ungeschützte Installation kann diese Bestätigung vornehmen. Bestehende Installationen erhalten keinen neuen Hinweis. Die Nutzerverwaltung weist ebenfalls darauf hin; das Ausschalten erfordert eine Bestätigung mit diesem Hinweis. Administrative Backups bleiben zusätzlich geschützt.

Wird die Ersteinrichtung in einem anderen Browser abgeschlossen, lädt ein noch offener Aktivierungsdialog bei einem Zustandskonflikt den aktuellen Anmeldestatus und zeigt die passende Ansicht. Ein solcher Konflikt zählt nicht als Passwort-Fehlversuch; das eingegebene Passwort wird nicht erneut übermittelt.

1. Startpasswort für `admin` aus einmaliger Serverausgabe lesen (`docker compose logs app`, Zeile mit `one-time initial password`). Zufällig generiert, nur als Hash gespeichert, keine erneute Ausgabe.
2. **Anmelden**; beim Erstlogin ein neues, nicht triviales Passwort mit mindestens 12 Zeichen setzen. Logs vertraulich behandeln (können das Startpasswort dauerhaft enthalten).
3. Falls nicht bereits beim Ersteinrichtungshinweis aktiviert: **Einstellungen → Nutzerverwaltung**: Loginpflicht durch authentifizierten Administrator ein-/ausschalten; Bestätigung im Anwendungsdialog.

## Konten und Berechtigungen

| Aktion | Regel |
|---|---|
| Nutzer anlegen | Administrator; Name 3–32 Zeichen (`a-z`, `0-9`, `.`, `_`, `-`), temporäres Passwort mind. 12 Zeichen, Rolle `user`, Erstlogin-Passwortwechsel |
| Normale Nutzer | Gemeinsame Sammlung bearbeiten; keine Nutzer-/Loginverwaltung, bei Loginpflicht keine administrativen Backup-Funktionen |
| Einstellungen → Wartung | Alle Nutzer können die Bildbearbeitung prüfen. Bei Loginpflicht sind Bestandsprüfung, Prüfbericht und Löschen unzugeordneter Bilder dem prüfenden Administratorkonto vorbehalten. Ohne Loginpflicht sind diese Funktionen auch im Gastbetrieb verfügbar. |
| Rolle ändern | Administrator, Bestätigung, Widerruf aller Zielsitzungen; Erstlogin-Passwortwechsel bleibt Pflicht. Mindestens ein Administrator mit abgeschlossenem Passwortwechsel bleibt; eigene Herabstufung meldet ab. |
| Passwort zurücksetzen / Nutzer löschen | Administrator; betroffene Sitzungen sofort widerrufen. Administratorkonten vor dem Löschen herabstufen. |
| Eigenes Passwort / Abmelden | Jeder angemeldete Nutzer über das Seitenmenü |

Rollenwechsel: **Einstellungen → Nutzerverwaltung → Zum Administrator machen** bzw. Herabstufen. Keine feineren Rollen.

## Speicherung, Sicherung und Sicherheit

- Konten/Loginpflicht: `data/user.json` unter `WHISKY_DATA_DIR`; Docker `/srv/whisky/data/user.json`, Host `${WCM_DATA_DIR}/storage/data/user.json`.
- Atomare Speicherung, Rechte 0600, außerhalb des Webverzeichnisses.
- Individuell gesalzene scrypt-Hashes (`N=131072`, `r=8`, `p=1`, 64 Byte), keine rückentschlüsselbaren Passwörter.
- Neue und geänderte Passwörter (auch temporäre) benötigen mindestens 12 Zeichen, höchstens 256 UTF-8-Bytes und dürfen keine Steuerzeichen enthalten. Offensichtlich schwache Werte wie kurze wiederholte Zeichenmuster, einfache Zahlenfolgen und verbreitete Wörter wie `password` oder `passwort` mit trivialen Zusätzen werden lokal abgelehnt. Keine erzwungenen Sonderzeichen oder Großbuchstaben, keine externe Passwortabfrage. Diese kleine Prüfung ist keine umfassende Liste kompromittierter Passwörter. Bereits gespeicherte Passwörter werden nicht geändert oder bei der Anmeldung zusätzlich geprüft.

Sitzungen: zufällige 256-Bit-Tokens; Cookies HttpOnly, SameSite=Strict, unter HTTPS Secure. Ablauf nach 12 h absolut oder 2 h Inaktivität; Server-Neustart verwirft Sitzungen. Automatische Schnellerfassungs-GETs verlängern die Inaktivitätsfrist nicht.

[Schnellerfassung](SCHNELLERFASSUNG.md): zusätzlich Kopplungscode und Geräte-Token, gleiches Konto auf beiden Geräten (alternativ Gast ohne Loginpflicht). Kein Ersatz für Login oder Foto-/Bestandsberechtigungen. Kopplung bleibt separat gespeichert und nach erneutem Login im selben Browser bis zu ihrem Ablauf nutzbar.

**Anmeldebegrenzung**

| Grenze | Wert |
|---|---|
| Fehlversuche je Konto und direkter Peer-IP | 5 |
| Fehlversuche insgesamt je Peer-IP | 20 |
| Sperre | 60 s; danach zunächst ein paralleler Versuch |
| Verfall der Historie | 5 min ohne weitere Fehlversuche |
| Gleichzeitig laufende Passwortprüfungen | 4 je Prozess |
| Zählereinträge | 4096 je Prozess |

Laufende Prüfungen reservieren einen Versuch; ausgeschöpfte Kapazität liefert HTTP 429 mit `Retry-After` in Sekunden. Bei einer Sperre entspricht der Wert der verbleibenden Sperrzeit (aufgerundet), bei laufenden Prüfungen ohne bekannte Endzeit wird eine erneute Anfrage frühestens nach einer Sekunde empfohlen. Bei ausgeschöpften Zählereinträgen ohne laufende Prüfung gilt der nächste mögliche Verfall eines Eintrags. Die Empfehlung ist keine Garantie für einen freien Platz. Erfolg setzt nur den Kontozähler zurück; Prozessneustart alle Zähler. Die globalen Grenzen schützen den Arbeitsspeicher, können aber bei vielen Quelladressen vorübergehend alle neuen Anmeldungen blockieren. Bestehende Sitzungen bleiben gültig. Bei Sperre Fehlversuche beenden und Frist abwarten, nicht den Schutz deaktivieren.

Nach einer externen Änderung oder Wiederherstellung von `user.json` werden vorhandene Sitzungen bereits beim nächsten Zugriff ungültig. Laufende Passwortprüfungen dürfen danach keine Sitzung aus veralteten Zugangsdaten erstellen. Schreibanfragen mit JSON-Body werden nach dem Einlesen erneut auf ihre Berechtigung geprüft.

**Reverse Proxy (OPS-1):** WCM sieht dessen direkte Peer-IP, nicht die ursprüngliche Client-Adresse. Alle Geräte am selben Proxy teilen dessen adressbezogene Anmeldelimits. Fehlversuche eines einzelnen Geräts können daher auch Neuanmeldungen anderer Geräte blockieren; wiederholte Fehlversuche können die Sperre aufrechterhalten. Bestehende gültige Sitzungen bleiben davon unberührt. Ein direkter Zugriff mit einer anderen, nicht gesperrten Peer-IP kann weiterhin möglich sein, sofern die globalen Kapazitätsgrenzen nicht ausgeschöpft sind. WCM vertraut bewusst keinen weitergereichten Client-IP-Headern.

**Betriebsgrenze:** Vertrauenswürdiges LAN/VPN, Login und HTTPS bei gemeinsam genutzten Netzen. Weder der direkte App-Port noch der Proxy-Port darf unbeschränkt aus dem Internet erreichbar sein. Keine Router-Portfreigaben oder unbeschränkte IPv4-/IPv6-Erreichbarkeit; Zertifikat/Host-Allowlist ersetzen keine Netzwerk-Zugriffskontrolle. Alle normalen Nutzer bearbeiten dieselbe Sammlung.

Verschlüsselte ZIP-Sicherungen enthalten `data/user.json` (inkl. Hashes); Restore kann frühere Nutzer/Passwörter reaktivieren. Fehlt die Datei im Altbackup, bleiben aktuelle Konten/Loginpflicht erhalten. Administrative Backups: Backup-Administrator-Schlüssel plus App-Administrator mit abgeschlossenem Passwortwechsel bei Loginpflicht, sonst nur Schlüssel. Worker: separater Token.

**Externer Bildimport:** Gleichursprünglicher Upload über bestehenden oder geöffneten WCM-Tab und dessen Sitzung. Bei Loginpflicht dort anmelden und Erstlogin-Passwortwechsel abschließen; sonst Upload gesperrt. Keine Ablage von Zugangsdaten/Cookie in der externen Anwendung. Für tab-basierten Upload ist `EXTENSION_IDS` nicht nötig.

## Administrator-Passwort vergessen

Voraussetzung: Schreibzugriff auf das Datenverzeichnis. Der Reset betrifft genau ein Administratorkonto, erzeugt ein nur im Terminal sichtbares Passwort und erzwingt Passwortwechsel. Existiert nur ein Administrator, ist kein Benutzername nötig. Bei mehreren Administratoren listet der Aufruf ohne Parameter die Konten auf und bricht ohne Änderung ab; das Ziel muss dann mit `--user <username>` angegeben werden. Nicht vorhandene Konten, normale Benutzer und ungültige Aufrufparameter werden ohne Änderung abgewiesen. Andere Konten, Sammlung und Login-Schalter bleiben unverändert.

Vor dem Zurücksetzen die Anwendung vollständig stoppen, damit kein laufender Schreibvorgang oder Restore den Kontenbestand gleichzeitig verändert. Ein unterbrochener Restore muss zuerst durch einen normalen Anwendungsstart abgeschlossen werden.

Lokal im Projektverzeichnis (bei gestopptem Server):

```bash
npm run auth:reset-admin
# Gezielt ein Administratorkonto zuruecksetzen:
npm run auth:reset-admin -- --user collector
```

Im Docker-Setup im Verzeichnis der `docker-compose.yml`:

```bash
docker compose stop app
docker compose run --rm --no-deps app node scripts/reset-admin-password.js
# Bei mehreren Administratoren stattdessen gezielt auswaehlen:
# docker compose run --rm --no-deps app node scripts/reset-admin-password.js --user collector
docker compose start app
```

Der Reset erzwingt den Passwortwechsel des ausgewählten Kontos und widerruft dessen Sitzungen; nach einem Serverneustart sind ohnehin alle bisherigen In-Memory-Sitzungen ungültig. `user.json` weder löschen noch manuell ändern: beschädigte Datei blockiert Start, fehlende Datei im laufenden Betrieb sperrt Zugriffe; Neustart ohne Datei startet Ersteinrichtung ohne Loginpflicht. Reset-Skript verwenden.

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
