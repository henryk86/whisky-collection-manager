# Geräteübergreifende Schnellerfassung

Die Schnellerfassung verbindet die normale Flaschenerfassung am Laptop mit der Fotoaufnahme am Smartphone. Beide Geräte arbeiten mit derselben WCM-Instanz; eine Cloud oder zusätzliche App ist nicht erforderlich. Jede neue physische Flasche wird nach erfolgreicher Speicherung für die Fotoaufnahme bereitgestellt. Die Reihenfolge und die konkrete Flaschen-ID bleiben erhalten, auch bei mehreren Flaschen derselben Abfüllung.

## Voraussetzungen

- Laptop und Smartphone erreichen dieselbe WCM-Instanz im vertrauenswürdigen privaten Netz oder über VPN. Für Kamera und QR-Scanner HTTPS mit einem auf beiden Geräten vertrauenswürdigen Zertifikat verwenden; siehe [Installation und HTTPS](DOCKER_BACKUP.md) und [Let's Encrypt](LETS_ENCRYPT.md).
- Bereits am Laptop die gemeinsame Netzwerkadresse öffnen, z. B. `https://home-pi.local:3543`. `localhost` verweist auf das jeweils eigene Gerät und ist für einen Kopplungslink zu einem anderen Gerät ungeeignet. Hostname, Port und Protokoll müssen beim Scannen in der App mit deren Adresse übereinstimmen.
- Bei aktiver Loginpflicht mit demselben WCM-Konto auf beiden Geräten anmelden und einen eventuell erforderlichen Passwortwechsel abschließen. Alternativ können beide Geräte bei deaktivierter Loginpflicht als Gast arbeiten. Der Kopplungs-QR-Code ersetzt keine Anmeldung.
- Hell-/Dunkelmodus gelten auch in der Schnellerfassung, werden aber pro Browser separat gespeichert. Die Kopplung synchronisiert keine Theme-Einstellungen. Der QR-Code bleibt in beiden Themes bewusst schwarz auf Weiß.

## Geräte koppeln

1. Am Laptop im Seitenmenü **Schnellerfassung** öffnen und **Laptop-Sitzung starten** wählen.
2. Den angezeigten QR-Code mit der Smartphone-Kamera scannen und den Link öffnen. Alternativ auf dem Smartphone WCM bereits öffnen, **Schnellerfassung → Kopplungs-QR-Code scannen** wählen und die Kamera auf den Code richten. Bei Bedarf Kamerazugriff erlauben. Falls die Kamera nicht verfügbar ist, den Kopplungslink kopieren oder unter **Kopplungscode manuell eingeben** den am Laptop angezeigten Code verwenden.
3. Die Einrichtung schlägt anhand der erkannten Gerätefamilie die Laptop- oder Smartphone-Rolle vor. Bei falscher Erkennung vor der Kopplung über **Zur Smartphone-Erfassung wechseln** bzw. **Zur Laptop-Erfassung wechseln** die Rolle wechseln.
4. Optional vor der Kopplung einen Gerätenamen vergeben. Der Name lässt sich später am Smartphone unter **Gerätename ändern** speichern. Ohne Namen wird die erkannte Gerätefamilie angezeigt (z. B. iPhone, iPad oder Android). Es wird keine Hardware-Kennung ermittelt; der Laptop erscheint am Smartphone als „Laptop“.

Pro Sitzung ist ein Smartphone gekoppelt. Eine erneute Kopplung mit demselben Code ersetzt die vorherige Smartphone-Berechtigung. Den Kopplungslink und Code deshalb vertraulich behandeln. Bei deaktivierter Loginpflicht reicht die Kenntnis des Kopplungscodes aus, um die Smartphone-Rolle zu übernehmen; eine bestehende Smartphone-Berechtigung wird dabei widerrufen. Im Gastbetrieb gibt es keine zusätzliche Kontoprüfung.

## Flaschen erfassen und fotografieren

1. Am Laptop **Zur Sammlung** wählen. Wie gewohnt eine Abfüllung mit erster Flasche oder eine weitere physische Flasche anlegen. Inventarnummer und zuletzt bestätigtes Lagerfach werden im passenden Erfassungsablauf vorgeschlagen; die Daten bleiben editierbar. Der Vorschlag allein belegt noch keinen Lagerplatz.
2. Nach bestätigter Speicherung erscheint die Flasche automatisch in der Warteschlange. Eine bereits vorhandene Flasche kann über **Für Fotos bereitstellen** in ihren Flaschendetails hinzugefügt werden. Dieselbe Flasche wird innerhalb einer Sitzung nicht doppelt eingereiht, auch nach ihrem Abschluss.
3. Am Smartphone wird die erste offene physische Flasche mit Name, Zusatzbezeichnung, Inventarnummer und Lagerort angezeigt. Ein Etiketten- oder Inventarnummernscan ist nicht erforderlich. Eigene Fotos über die Kamera oder Dateiauswahl hinzufügen. Gespeicherte Fotos können direkt in der Schnellerfassung wie in den Flaschendetails bearbeitet (Freistellung und Bildanpassungen) oder nach Bestätigung gelöscht werden. Während des Uploads und der automatischen Bearbeitung des jeweiligen Fotos bleiben diese Aktionen gesperrt. Mehrere Fotos können direkt auf dem Bild, mit den Pfeiltasten oder dem Ziehgriff umsortiert werden. Die Reihenfolge wird direkt gespeichert; das erste Foto ist das Hauptfoto.
4. Die Fortschrittsanzeige unterscheidet bereits gespeicherte Originale, ausstehende Uploads, Bildbearbeitung und Fehler. **Abschließen & nächste Flasche** ist möglich, wenn keine Original-Uploads oder ungeklärten Uploadfehler ausstehen. Ohne eigenes gespeichertes Foto wird eine zusätzliche Bestätigung verlangt. Die nächste Flasche wird automatisch angezeigt.

Die Laptopansicht verwendet für offene und abgeschlossene Fotoaufträge dieselbe Listenzeile mit Flaschenname, optionaler Inventarnummer und einer ausdrücklich beschrifteten Aktion **Flaschendetails öffnen**. Die Aktion führt zur zugehörigen Abfüllungsdetailseite, hebt die konkrete physische Flasche hervor und scrollt zu ihr. Abgeschlossene Flaschen stehen in einer aufklappbaren Liste, die auch bei laufender Kopplung geöffnet bleiben kann.

Optionale Freistellung und Bildkorrektur verwenden die vorhandenen Sammlungseinstellungen und können nach dem Abschluss noch im geöffneten Smartphone-Browser weiterlaufen. Die Originale sind bereits gespeichert. Details zu Auflösung, Upload-Limit und Bearbeitungsvarianten: [Fotos freistellen und bearbeiten](PHOTO_FREISTELLUNG.md).

## Gerätestatus auf allen Seiten

Bei einer bestätigten aktiven Sitzung zeigt der Header das Gegenüber und die Zahl offener Flaschen an. In der Desktopansicht (über 960 px) ist dies ein eigener Button; in der mobilen Ansicht (bis 960 px) eine 44 px hohe Statuszeile. Beide öffnen die Schnellerfassung. Die Anzeige benötigt keine dauerhaft geöffnete Erfassungsseite.

| Indikator | Bedeutung |
|---|---|
| Grün | Das Gegenüber ist gekoppelt und wurde kürzlich erreicht. |
| Gelb | Das Gegenüber ist weiterhin gekoppelt, aber zurzeit nicht erreichbar, oder die eigene Statusabfrage ist fehlgeschlagen. |
| Grau | Die Laptop-Sitzung wartet auf eine Smartphone-Kopplung. |
| Keine Anzeige | Keine bestätigte aktive Sitzung, beispielsweise nach Sitzungsende oder Widerruf. |

Polling: nur sichtbarer Tab, 2 s nach vorheriger Anfrage; nach 15 s ohne Gegenaktivität gelb. Eigene Anfrage nach 5 s abbrechen und wiederholen; vorübergehender Fehler erhält letzte Warteschlange. Gesperrter Bildschirm/Hintergrund kann gelb bedeuten, nicht Entkopplung; beim Sichtbarwerden neu abfragen.

## Unterbrechen, trennen und beenden

- **Smartphone trennen:** Auf dem Smartphone **Smartphone trennen** wählen oder am Laptop beim gekoppelten Gerät **Trennen**. Die Laptop-Sitzung, der Kopplungscode und die Warteschlange bleiben erhalten. Bereits gespeicherte Flaschen und Fotos bleiben unverändert; eine andere Kopplung kann die offenen Flaschen übernehmen.
- **Sitzung beenden:** Am Laptop **Sitzung beenden** wählen und bestätigen. Die Warteschlange und Smartphone-Kopplung werden beendet, nicht die angelegten Flaschen oder Fotos.
- **Browser/Server neu starten:** Die serverseitige Warteschlange und Kopplung bleiben bis zum Ablauf der Sitzung erhalten. Innerhalb von sieben Tagen nach Sitzungsbeginn kann derselbe Browser mit seiner gespeicherten Kopplung und gegebenenfalls erneuter Anmeldung fortsetzen. Nach einem Server-Neustart ist die Erreichbarkeit zunächst unbekannt. Jedes angemeldete Konto kann bis zu vier aktive Schnellerfassungssitzungen starten. Im Gastbetrieb teilen sich alle nicht angemeldeten Geräte 32 Sitzungen. Pro Sitzung sind maximal 512 eingereihte oder abgeschlossene Flaschen möglich. Bereits vorhandene Sitzungen oberhalb des neuen Kontingents bleiben bis zur Beendigung oder zum Ablauf erhalten; neue Sitzungen sind erst unterhalb des Limits möglich.

- **Sitzungen verwalten:** Der Dialog auf der Schnellerfassungsseite zeigt Besitzer, aktuelle Sitzung dieses Browsers, Erreichbarkeit, Kopplung, Ablauf und Warteschlangenstatus. Eigene Sitzungen können auch ohne ursprünglichen Geräte-Token beendet werden. Angemeldete Administratoren können alle Sitzungen (auch Gast-Sitzungen) verwalten. Nicht angemeldete Geräte können nur den gemeinsamen Gastbestand verwalten. Jede Beendigung benötigt eine Bestätigung; die Warteschlange und Kopplung gehen verloren, nicht die gespeicherten Flaschen und Fotos. Andere Geräte können noch unbestätigte lokale Fotos haben. Sitzungen gelöschter Konten werden beim nächsten Zugriff auf den Schnellerfassungsspeicher automatisch entfernt.

Browser nicht schließen/neu laden, bevor Original-Uploads bestätigt sind: ausstehende lokale Fotos sind nicht persistent. Automatische Statusabfragen verlängern weder 2 h Login-Inaktivitätsfrist noch 12 h absolute Sitzungsdauer.

## Fehlerbehebung

| Problem | Vorgehen |
|---|---|
| QR-Link öffnet WCM nicht | Am Laptop eine erreichbare Netzwerkadresse statt `localhost` verwenden; Netz/VPN, Host-Firewall, Zertifikat und Host-Allowlist prüfen. Bei aktivierter lokaler Debug-Toolbar ist der Entwicklungsserver nur über Loopback erreichbar. |
| QR-Code wird abgelehnt | Dieselbe WCM-Adresse in beiden Browsern verwenden, mit demselben Konto anmelden und den aktuellen Code nutzen. Alternativ den Kopplungscode manuell eingeben. |
| Gerät wird gelb angezeigt | WCM auf dem anderen Gerät sichtbar öffnen, Netzwerkverbindung und Anmeldung prüfen. Gelb bedeutet nicht automatisch Entkopplung. |
| Flasche fehlt in der Warteschlange | Prüfen, ob die Flasche tatsächlich gespeichert wurde. Bei fehlgeschlagener Übergabe **Für Fotos bereitstellen** in den Flaschendetails verwenden; nicht erneut dieselbe physische Flasche anlegen. Gelöschte Flaschen werden nicht mehr angezeigt. |
| Foto-Upload fehlgeschlagen | **Uploads erneut versuchen** verwendet dieselbe Foto-ID. Bleibt die Serverantwort aus, erkennt WCM ein bereits gespeichertes Foto beim Wiederholen. Eine erneute Dateiauswahl erzeugt eine neue ID. **Nicht bestätigte Uploads verwerfen** entfernt nur lokale ausstehende Dateien, keine gespeicherten Fotos. |
| Freistellung oder Korrektur fehlgeschlagen | Das Original bleibt erhalten. Die Bearbeitung kann direkt am gespeicherten Foto in der Schnellerfassung oder in den Flaschendetails wiederholt werden. |
| Kopplung ist abgelaufen oder entzogen | Bei Bedarf erneut anmelden und neu koppeln. Eine abgelaufene Laptop-Sitzung neu starten; bereits gespeicherte Flaschen können in der neuen Sitzung gezielt bereitgestellt werden. |

Weitere technische Verträge: [Architektur](ARCHITEKTUR.md#geräteübergreifende-schnellerfassung), [API](API.md#geräteübergreifende-schnellerfassung), [Anmeldung](ANMELDUNG.md) und [Backup und Restore](DOCKER_BACKUP.md).

## Erfassungsprofile

Die bisherige Schnellerfassung ist das geschützte Profil **Fotoerfassung mit Smartphone**. Es verwendet
weiterhin dieselbe Geräteverbindung, dieselbe Statusanzeige, dieselbe
Foto-Warteschlange und denselben Abschlussablauf. Weitere, frei benannte
Profile werden über **Erfassungsprofile** im gemeinsamen WCM-Dialog erstellt,
bearbeitet, dupliziert und gelöscht. Die Auswahl des aktiven Profils erfolgt
in der oberen Steuerleiste; die zuletzt aktiv verwendete Auswahl wird pro
Browser und Konto gespeichert und nach einem Neuladen wiederhergestellt, sofern
das Profil noch existiert. Andernfalls gilt wieder das Standardprofil. Die
Auswahl verändert weder die Kopplung noch die Foto-Warteschlange. Sie steuern ausschließlich die zusätzliche Dateneingabe
am Laptop.

Ein Profil definiert den Flaschentyp (Sample oder Standard), auswählbare Felder
aus dem Feldkatalog der bestehenden Abfüllungs- und Flaschenverwaltung,
Reihenfolge, Pflichtfelder, Standardwerte und die Übernahme des letzten
Eingabewerts. Im Profil-Editor schützt derselbe WCM-Bearbeitungsschutz wie in den anderen
Formularen vor versehentlichem Verlust. Schließen per X, Escape, Hintergrund oder
Navigation fragt bei Änderungen nach Speichern, Verwerfen oder Weiterbearbeiten.
Das gilt auch nach dem Hinzufügen, Entfernen oder Verschieben von Feldern. Ein
Speicherfehler lässt den Entwurf erhalten. Verändert ein zweites Gerät Profile,
werden nicht überlappende Änderungen nach Profil-ID und Feldoption übernommen;
bei überlappenden Änderungen oder einer Löschung zeigt ein Konfliktdialog die
betroffenen Werte des eigenen Entwurfs und des Serverstands. Erst eine bewusste
Auswahl darf den fremden Stand überschreiben oder übernehmen; nach Abbrechen
bleibt der Entwurf bearbeitbar, ohne die Seite neu laden zu müssen.
Im Profil-Editor sind nur bereits ausgewählte Felder sichtbar;
weitere können mit **Feld hinzufügen** ergänzt oder einzeln entfernt werden. Die Datenfelder stammen ausschließlich aus dem vorhandenen
Abfüllungs- und Flaschenmodell. Die Abfüllungssuche zeigt bei einem oder zwei eingegebenen Zeichen den Hinweis **Mindestens 3 Zeichen eingeben** und bietet keine Treffer an. Bei leerem Suchfeld bleibt der Hinweis verborgen. Ab drei Zeichen zeigt sie die Anzahl passender Abfüllungen und bietet alle Treffer in der bestehenden Auswahl an, auch bei mehr als 30 Ergebnissen. Bei neuen Abfüllungen ist ein Titel erforderlich;
bei vorhandenen Abfüllungen wird nur eine zusätzliche physische Flasche
angelegt. Das Volumen eines Samples ist das physische Flaschenvolumen in ml,
nicht das Nennvolumen der zugrunde liegenden Abfüllung.
Optional kann ein Profil auch den vorhandenen **Lagerort** erfassen. Die Auswahl zeigt Raum, Möbel und Fach aus der Lagerverwaltung; belegte Fächer ohne freie Kapazität werden nicht als neue Ziele angeboten. Die Fachzuordnung wird nach dem Anlegen der physischen Flasche über die bestehende Lager-API gespeichert. Sie ist kein Feld der Abfüllung und erfordert keine Smartphone-Kopplung.

**Feste Vorgaben und Feldgrenzen:** Profilvorgaben werden unabhängig vom sichtbaren Eingabefeld beim Speichern und erneut bei der Erfassung gegen die gemeinsamen Feldregeln geprüft. Die Abfüllungs- und Flaschen-API verwendet dieselben Regeln für neu geschriebene Werte: Alkoholgehalt 0–100 % (zwei Dezimalstellen), Jahreszahlen 1–9999 (ganzzahlig), Flaschenvolumen einschließlich Samples ab 0,000001 bis 100.000 ml (auch 0,5 ml), Abfüllungs-Nennvolumen im selben Bereich, Kaufpreis ab 0 mit zwei Dezimalstellen und tatsächlich existierende ISO-Kalendertage. Status und Eigenschaftsvorgaben müssen gültige Auswahlschlüssel enthalten. Ungültige gespeicherte Profile bleiben gemäß dem Reparaturvertrag erhalten, werden aber nicht zur Erfassung angeboten. Bestehende Sammlungswerte werden beim Lesen oder bei einer Änderung anderer Metadaten nicht nachträglich gegen verschärfte Schreibregeln geprüft. Kategorie-, Destillerie- und Lagerfach-Vorgaben müssen beim Speichern gegen die aktuellen Kataloge auflösbar sein, auch wenn sie nicht fest eingestellt sind. Ist eine alte Vorgabe inzwischen verwaist, wird das Profil mitsamt ursprünglicher ID im Manager angezeigt, das betroffene Auswahlfeld ist als ungültig markiert und die Erfassung damit gesperrt. Die Zuordnung wird nicht automatisch ersetzt: Im Profil-Editor kann der Benutzer die fehlende Auswahl ausdrücklich korrigieren oder den Feldstandard entfernen. Belegte, aber weiterhin existierende Fächer bleiben gültige Referenzen; die tatsächliche Zuweisung folgt der vorhandenen Kapazitätsprüfung.

Der Schnellerfassungsarbeitsplatz zeigt links die Eingabe aus dem aktiven Profil
und rechts die vorhandene QR-Kopplung sowie offene Fotoaufträge. Die
Sitzungsverwaltung verwendet weiterhin den bisherigen WCM-Dialog und die
Smartphone-Erfassung die bestehende Rollenumschaltung.

Die Webcam-Steuerung liegt direkt unten im vollständigen Kamerabild:
Vor dem Start ist nur die Startaktion verfügbar, bei aktiver Kamera
Aufnahme und Beenden. Webcam und Dateiauswahl verwenden dieselbe Entwurfs-Fotoliste wie der Flascheneditor: Fotos erscheinen unmittelbar als bearbeitbare Kacheln, werden mit den hinterlegten Freistellungs- und Korrektureinstellungen vorbereitet und beim Speichern mit Original sowie Bearbeitungsvarianten übernommen. Profile können festlegen, ob neu gespeicherte
Flaschen bei laufender Producer-Kopplung außerdem in die vorhandene
Smartphone-Warteschlange aufgenommen werden. Ohne aktive Kopplung erfolgt
keine Übergabe. Die Schnellerfassung selbst und ihre Statusanzeige bleiben
vom Profilwechsel unabhängig.

Erfassungsprofile werden pro Benutzer dauerhaft in
`data/capture-profiles.json` gespeichert. Diese unabhängige Datei wird bei
einer vollständigen Datensicherung und Wiederherstellung mit dem übrigen
`data`-Verzeichnis übernommen. Die Datei hat eine eigene Schema-Version 1:
`{ "schemaVersion": 1, "profilesByUser": { "<Konto-ID>": [...] } }`.
Ältere Dateien mit direkt zugeordneten Konten werden verlustfrei gelesen und
beim nächsten bestätigten Speichern in das neue Format überführt. Eine
beschädigte einzelne Profildefinition wird nicht verwendet; die übrigen
Profile und die Standarderfassung bleiben nutzbar. Im Profilmanager wird der
betroffene Eintrag als reparaturbedürftig angezeigt. Die ursprüngliche
JSON-Definition kann im geschützten Reparaturdialog ausdrücklich korrigiert
werden; gespeicherte unbekannte Werte werden niemals stillschweigend entfernt.
Bei einer syntaktisch unlesbaren Sidecar-Datei bleibt die Standarderfassung
nutzbar, Profiländerungen sind gesperrt und die Originaldatei muss nach
Sicherung außerhalb der Oberfläche repariert werden. Beschädigte Profile
verhindern keine Wiederherstellung: Die Vorschau weist darauf hin, die Datei
wird unverändert übernommen und kann danach wie oben beschrieben repariert
werden. Die gesamte Datei ist auf 4 MiB begrenzt; ein größerer Stand wird vor
dem Schreiben abgelehnt (`api.errors.captureProfilesTooLarge`). Beim Löschen eines
Kontos werden dessen Profile entfernt, nicht die Profile anderer Konten.
Kategorien können nur entfernt werden, wenn weder Abfüllungen, gespeicherte Ansichten
noch Profile irgendeines Kontos auf ihre ID verweisen. Profil- und Kategorienänderungen
nutzen dieselbe exklusive Collection-Warteschlange, damit gleichzeitig eintreffende
Schreibvorgänge keinen neuen verwaisten Kategorieverweis erzeugen.
Die Datei ändert das Collection-JSON-Schema nicht.

**Speichern und Suche:** Beim erstmaligen Verwenden eines individuellen Profils wird die Sammlung für die Abfüllungssuche geladen. Nach jeder bestätigten Flaschenerfassung wird der Katalog über die vorhandenen, revisionsgesicherten Mutationsergebnisse aktualisiert; eine vollständige Sammlung wird nicht für jede weitere Flasche erneut abgerufen. Bei zwischenzeitlichen Änderungen auf einem anderen Gerät oder fehlendem passenden Validator erfolgt stattdessen eine reguläre erneute Servervalidierung. Neu erfasste Abfüllungen sind sofort in der vorhandenen Suche verfügbar. Die Standard-Schnellerfassung lädt dadurch weiterhin nicht ungefragt die Sammlung und startet keine Kopplungssitzung. Der gemeinsame Bearbeitungsschutz, die getrennte Lagerzuweisung und die lokalen Fotoentwürfe bleiben bestehen.

Bei fehlgeschlagener Automatik bleibt das eigene Original gespeichert. **Einstellungen → Allgemein → Bildbearbeitung prüfen** bietet die [Nachbearbeitung](PHOTO_FREISTELLUNG.md) an. Die konkrete Fehlermarkierung gilt für das Konto im Aufnahmebrowser.

### Gemeinsame Abfüllungssuche

Der Dialog „Neue Flasche erfassen“ und individuelle Erfassungsprofile verwenden dieselbe Suche. Trefferzahl und Hinweise stehen direkt unter dem Suchfeld. Die Auswahl zeigt ab drei Zeichen alle passenden Abfüllungen mit den verfügbaren Angaben zu Alkoholgehalt, Abfüller und Flaschenanzahl. Eine bewusst gewählte Zuordnung bleibt bei einer verfeinerten Suche erhalten, solange die ID weiterhin zu den Treffern gehört.

Im Dialog muss für die Zuordnung eine Abfüllung ausgewählt werden. „Neue Abfüllung anlegen“ öffnet dort separat die Neuanlage. Im Erfassungsprofil ist die Neuanlage die erste Option der Auswahlliste.
