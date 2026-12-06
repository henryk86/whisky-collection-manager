# Geräteübergreifende Schnellerfassung

Die Schnellerfassung verbindet die normale Flaschenerfassung am Laptop mit der Fotoaufnahme am Smartphone. Beide Geräte arbeiten mit derselben WCM-Instanz; eine Cloud oder zusätzliche App ist nicht erforderlich. Jede neue physische Flasche wird nach erfolgreicher Speicherung für die Fotoaufnahme bereitgestellt. Die Reihenfolge und die konkrete Flaschen-ID bleiben erhalten, auch bei mehreren Flaschen derselben Abfüllung.

## Voraussetzungen

- Laptop und Smartphone erreichen dieselbe WCM-Instanz im vertrauenswürdigen privaten Netz oder über VPN. Für Kamera und QR-Scanner HTTPS mit einem auf beiden Geräten vertrauenswürdigen Zertifikat verwenden; siehe [Installation und HTTPS](DOCKER_BACKUP.md) und [Let's Encrypt](LETS_ENCRYPT.md).
- Bereits am Laptop die gemeinsame Netzwerkadresse öffnen, z. B. `https://home-pi.local:3543`. `localhost` verweist auf das jeweils eigene Gerät und ist für einen Kopplungslink zu einem anderen Gerät ungeeignet. Hostname, Port und Protokoll müssen beim Scannen in der App mit deren Adresse übereinstimmen.
- Bei aktiver Loginpflicht mit demselben WCM-Konto auf beiden Geräten anmelden und einen eventuell erforderlichen Passwortwechsel abschließen. Alternativ können beide Geräte bei deaktivierter Loginpflicht als Gast arbeiten. Der Kopplungs-QR-Code ersetzt keine Anmeldung.

## Geräte koppeln

1. Am Laptop im Seitenmenü **Schnellerfassung** öffnen und **Laptop-Sitzung starten** wählen.
2. Den angezeigten QR-Code mit der Smartphone-Kamera scannen und den Link öffnen. Alternativ auf dem Smartphone WCM bereits öffnen, **Schnellerfassung → Kopplungs-QR-Code scannen** wählen und die Kamera auf den Code richten. Bei Bedarf Kamerazugriff erlauben. Falls die Kamera nicht verfügbar ist, den Kopplungslink kopieren oder unter **Kopplungscode manuell eingeben** den am Laptop angezeigten Code verwenden.
3. Die Einrichtung schlägt anhand der erkannten Gerätefamilie die Laptop- oder Smartphone-Rolle vor. Bei falscher Erkennung vor der Kopplung über **Zur Smartphone-Erfassung wechseln** bzw. **Zur Laptop-Erfassung wechseln** die Rolle wechseln.
4. Optional vor der Kopplung einen Gerätenamen vergeben. Der Name lässt sich später am Smartphone unter **Gerätename ändern** speichern. Ohne Namen wird die erkannte Gerätefamilie angezeigt (z. B. iPhone, iPad oder Android). Es wird keine Hardware-Kennung ermittelt; der Laptop erscheint am Smartphone als „Laptop“.

Pro Sitzung ist ein Smartphone gekoppelt. Eine erneute Kopplung mit demselben Code ersetzt die vorherige Smartphone-Berechtigung. Den Kopplungslink und Code deshalb vertraulich behandeln.

## Flaschen erfassen und fotografieren

1. Am Laptop **Zur Sammlung** wählen. Wie gewohnt eine Abfüllung mit erster Flasche oder eine weitere physische Flasche anlegen. Inventarnummer und zuletzt bestätigtes Lagerfach werden im passenden Erfassungsablauf vorgeschlagen; die Daten bleiben editierbar. Der Vorschlag allein belegt noch keinen Lagerplatz.
2. Nach bestätigter Speicherung erscheint die Flasche automatisch in der Warteschlange. Eine bereits vorhandene Flasche kann über **Für Fotos bereitstellen** in ihren Flaschendetails hinzugefügt werden. Dieselbe Flasche wird innerhalb einer Sitzung nicht doppelt eingereiht, auch nach ihrem Abschluss.
3. Am Smartphone wird die erste offene physische Flasche mit Name, Zusatzbezeichnung, Inventarnummer und Lagerort angezeigt. Ein Etiketten- oder Inventarnummernscan ist nicht erforderlich. Eigene Fotos über die Kamera oder Dateiauswahl hinzufügen.
4. Die Fortschrittsanzeige unterscheidet bereits gespeicherte Originale, ausstehende Uploads, Bildbearbeitung und Fehler. **Abschließen & nächste Flasche** ist möglich, wenn keine Original-Uploads oder ungeklärten Uploadfehler ausstehen. Ohne eigenes gespeichertes Foto wird eine zusätzliche Bestätigung verlangt. Die nächste Flasche wird automatisch angezeigt.

Optionale Freistellung und Bildkorrektur verwenden die vorhandenen Sammlungseinstellungen und können nach dem Abschluss noch im geöffneten Smartphone-Browser weiterlaufen. Die Originale sind bereits gespeichert. Details zu Auflösung, Upload-Limit und Bearbeitungsvarianten: [Fotos freistellen und bearbeiten](PHOTO_FREISTELLUNG.md).

## Gerätestatus auf allen Seiten

Bei einer bestätigten aktiven Sitzung zeigt der Header das Gegenüber und die Zahl offener Flaschen an. In der Desktopansicht (über 960 px) ist dies ein eigener Button; in der mobilen Ansicht (bis 960 px) eine 44 px hohe Statuszeile. Beide öffnen die Schnellerfassung. Die Anzeige benötigt keine dauerhaft geöffnete Erfassungsseite.

| Indikator | Bedeutung |
|---|---|
| Grün | Das Gegenüber ist gekoppelt und wurde kürzlich erreicht. |
| Gelb | Das Gegenüber ist weiterhin gekoppelt, aber zurzeit nicht erreichbar, oder die eigene Statusabfrage ist fehlgeschlagen. |
| Grau | Die Laptop-Sitzung wartet auf eine Smartphone-Kopplung. |
| Keine Anzeige | Keine bestätigte aktive Sitzung, beispielsweise nach Sitzungsende oder Widerruf. |

Die Statusabfragen laufen nur im sichtbaren Browser-Tab, regulär mit zwei Sekunden Abstand nach Abschluss der vorherigen Anfrage. Nach 15 Sekunden ohne beobachtete Aktivität gilt das andere Gerät als nicht erreichbar. Eine eigene hängende Statusabfrage wird nach fünf Sekunden abgebrochen und automatisch wiederholt. Ein vorübergehender Fehler erhält die zuletzt bekannte Warteschlange. Bei gesperrtem Bildschirm oder einem Browser im Hintergrund kann das Gegenüber deshalb gelb angezeigt werden, obwohl es weiterhin gekoppelt ist. Nach Rückkehr in den sichtbaren Tab wird der Status neu abgefragt.

## Unterbrechen, trennen und beenden

- **Smartphone trennen:** Auf dem Smartphone **Smartphone trennen** wählen oder am Laptop beim gekoppelten Gerät **Trennen**. Die Laptop-Sitzung, der Kopplungscode und die Warteschlange bleiben erhalten. Bereits gespeicherte Flaschen und Fotos bleiben unverändert; eine andere Kopplung kann die offenen Flaschen übernehmen.
- **Sitzung beenden:** Am Laptop **Sitzung beenden** wählen und bestätigen. Die Warteschlange und Smartphone-Kopplung werden beendet, nicht die angelegten Flaschen oder Fotos.
- **Browser/Server neu starten:** Die serverseitige Warteschlange und Kopplung bleiben bis zum Ablauf der Sitzung erhalten. Innerhalb von sieben Tagen nach Sitzungsbeginn kann derselbe Browser mit seiner gespeicherten Kopplung und gegebenenfalls erneuter Anmeldung fortsetzen. Nach einem Server-Neustart ist die Erreichbarkeit zunächst unbekannt. Die Instanz unterstützt maximal 32 aktive Schnellerfassungssitzungen und maximal 512 eingereihte oder abgeschlossene Flaschen pro Sitzung.

Noch nicht bestätigte lokale Fotodateien werden nicht als Teil der Warteschlange auf dem Server gespeichert. Den Browser daher nicht schließen oder neu laden, bevor die Original-Uploads bestätigt sind. Die automatische Login-Inaktivitätsfrist von zwei Stunden und die absolute Sitzungsdauer von zwölf Stunden werden durch die Statusabfragen nicht verlängert.

## Fehlerbehebung

| Problem | Vorgehen |
|---|---|
| QR-Link öffnet WCM nicht | Am Laptop eine erreichbare Netzwerkadresse statt `localhost` verwenden; Netz/VPN, Host-Firewall, Zertifikat und Host-Allowlist prüfen. Bei aktivierter lokaler Debug-Toolbar ist der Entwicklungsserver nur über Loopback erreichbar. |
| QR-Code wird abgelehnt | Dieselbe WCM-Adresse in beiden Browsern verwenden, mit demselben Konto anmelden und den aktuellen Code nutzen. Alternativ den Kopplungscode manuell eingeben. |
| Gerät wird gelb angezeigt | WCM auf dem anderen Gerät sichtbar öffnen, Netzwerkverbindung und Anmeldung prüfen. Gelb bedeutet nicht automatisch Entkopplung. |
| Flasche fehlt in der Warteschlange | Prüfen, ob die Flasche tatsächlich gespeichert wurde. Bei fehlgeschlagener Übergabe **Für Fotos bereitstellen** in den Flaschendetails verwenden; nicht erneut dieselbe physische Flasche anlegen. Gelöschte Flaschen werden nicht mehr angezeigt. |
| Foto-Upload fehlgeschlagen | Vor **Uploads erneut versuchen** zuerst die Flaschendetails prüfen: Ein Upload kann bei unterbrochener Antwort bereits gespeichert worden sein. **Nicht bestätigte Uploads verwerfen** entfernt nur lokale ausstehende Dateien, keine gespeicherten Fotos. |
| Freistellung oder Korrektur fehlgeschlagen | Das Original bleibt erhalten. Bei Bedarf die Flaschendetails öffnen und die Bearbeitung dort wiederholen. |
| Kopplung ist abgelaufen oder entzogen | Bei Bedarf erneut anmelden und neu koppeln. Eine abgelaufene Laptop-Sitzung neu starten; bereits gespeicherte Flaschen können in der neuen Sitzung gezielt bereitgestellt werden. |

Weitere technische Verträge: [Architektur](ARCHITEKTUR.md#geräteübergreifende-schnellerfassung), [API](API.md#geräteübergreifende-schnellerfassung), [Anmeldung](ANMELDUNG.md) und [Backup und Restore](DOCKER_BACKUP.md).
