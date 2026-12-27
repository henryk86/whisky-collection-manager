# Whisky Collection Manager v1.36.2

<p align="center">
  <img src="public/assets/wcm-logo-github.svg" width="200" alt="Whisky Collection Manager logo">
</p>

<p align="center"><strong>Deine Sammlung. Deine Nachweise. Deine Daten.</strong></p>

<p align="center">
  <a href="README.md">Deutsch</a> · <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="https://github.com/henryk86/whisky-collection-manager/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/henryk86/whisky-collection-manager?display_name=release&label=Release"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/henryk86/whisky-collection-manager"></a>
</p>

![Whisky Collection Manager: Sammlung am Laptop, Verkostung am Smartphone und 3D-Raumansicht am Tablet](docs/images/readme-hero.png)

Whisky Collection Manager (WCM) ist eine selbst gehostete Webanwendung zur lokalen Verwaltung einer Whisky-Sammlung. Sie verbindet **Bestandsverwaltung, Fassanteile, geräteübergreifende Schnellerfassung, Verkostungsnotizen, Tasting-Flights, Lagerplanung, Versicherungsdokumentation und verschlüsselte Backups** in einer Anwendung.

Alle Daten werden lokal in versionierten JSON-Dateien gespeichert. WCM eignet sich besonders für Sammler, die ihren Bestand **übersichtlich verwalten und nachvollziehbar dokumentieren**, Verkostungsnotizen festhalten, Tasting-Flights planen und ihre Lagerorte organisieren möchten. Bei Bedarf lässt sich der Bestand durch Fotos, Rechnungen und Bestandsberichte gegenüber der eigenen Versicherung belegen. Verschlüsselte Backups schützen die Sammlungsdaten.

## Warum WCM?

- **Bestandsverwaltung:** Abfüllungen und einzelne Flaschen, Inventarnummern, Kaufdaten, Suche, kombinierbare Filter (einschließlich Fassgruppen), konfigurierbare Tabellenspalten und frei definierbare Tags.
- **Schnellerfassung:** Flaschen am Laptop anlegen und eigene Fotos am gekoppelten Smartphone direkt der richtigen Flasche zuordnen.
- **Verkostungsnotizen:** Freie und abfüllungsbezogene Verkostungen, Bewertungen, Geschmacksprofile und Notizen.
- **Tasting-Flights:** Intelligente Flight-Planung mit mehreren Planungsstrategien und optimierter Verkostungsreihenfolge.
- **Physische Lagerverwaltung:** Räume, Möbel, Fächer, 2D- und 3D-Ansichten sowie Flaschensuche nach Lagerort.
- **Versicherungsdokumentation:** Inventarnummern, Flaschenfotos, Kaufdaten, Kaufnachweis-Markierungen sowie PDF- und ZIP-Exporte für die eigene Dokumentation.
- **Self-hosted und datenhoheitlich:** Keine Cloudpflicht, keine Datenbank, verschlüsselte Backups und Offline-Releases.
- **Open Source:** Der Quellcode steht unter der [MIT-Lizenz](LICENSE). Du kannst WCM nach deinen eigenen Vorstellungen anpassen und weiterentwickeln – selbst oder mit KI-Unterstützung, im Rahmen der Lizenzbedingungen.

## Funktionsüberblick

| Bereich | Highlights |
| --- | --- |
| Sammlung und Flaschen | Kachel- und Tabellenansicht für Abfüllungen, Standard- und Sample-Flaschen, Inventarnummern, individuelle Flaschennummern, Label, Abgefüllt für, Zielmarkt, Kauf- und Lagerdaten, Suche, Filter, frei definierbare Abfüllungs- und Flaschentags, Inventarscanner |
| Schnellerfassung | QR-Kopplung von Laptop und Smartphone, automatische Flaschenwarteschlange, Inventarnummern- und Lagerfachvorschläge, Fotoerfassung ohne Etikettenscan, Bildbearbeitung und globaler Gerätestatus |
| Abfüllungseigenschaften | Standard-Whiskykategorien und eigene Kategorien in den Einstellungen; Farbstoff, Kühlfiltrierung, Fassstärke, Einzelfassabfüllung und Standardsortiment erfassen und filtern, auch mit unbekanntem Zustand; mehrere Destillationsjahre und exakte Destillationsdaten ohne erfundene Tagesangaben |
| Verkostungen | Unabhängig oder einer Abfüllung zugeordnet; Bewertungen mit Kommentar, Geschmacksprofil sowie Notizen zu Nase, Geschmack und Abgang |
| Tasting-Flights | Mehrere Planungsstrategien, gemeinsame Flight-Notiz, Verfügbarkeitsfilter und optimierte Verkostungsreihenfolge, druckbare Tasting-Unterlagen als PDF (3–6 Proben) mit optionalen Verkostungsnotizseiten und QR-Links zum Flight bzw. zu vorhandenen Einzelverkostungen |
| Fassanteile | Beteiligungen mit mehreren Fasspositionen, Flaschenansprüche oder ganze Fässer, Anbieter- und Kaufdaten, erwartete Abfülltermine und Dokumente; Teillieferungen als physische Flaschen übernehmen |
| Lager | Räume, Möbel und Fächer, Umlagerungen, Flaschensuche und Raumpläne in 2D und 3D |
| Fotos und Nachweise | Flaschenfotos bearbeiten und sortieren, optionale lokale KI-Freistellung; Dokumente je physischer Flasche mit Vorschau und Download |
| Versicherungsdokumentation | Nachweisvollständigkeit pro physischer Flasche, Kaufnachweis-Markierungen, PDF-Berichte und ZIP-Paket mit Originalen |
| Analysen und Karte | Sammlungs- und Wertauswertungen, Versicherungsanalyse mit seitenweiser Fehlstellenliste sowie eine Destilleriekarte mit OpenStreetMap |
| [Datenqualität](docs/ANALYSE.md#arbeitslisten-für-datenqualität) | Fehlende Angaben gezielt bearbeiten oder als bewusst unbekannt markieren |
| Einstellungen → Wartung | [Bestand und Speicherplatz prüfen](docs/DOCKER_BACKUP.md#laufenden-bestand-prüfen), unzugeordnete Bilder ansehen und einzeln oder gesammelt löschen, [eigene Fotos nachbearbeiten](docs/PHOTO_FREISTELLUNG.md) |
| Datenaustausch | Lokalisierte CSV- und Excel-Listenexporte, Versicherungsreport, generischer externer Import mit bearbeitbarer Vorschau |
| Datensicherung | Verschlüsselte Backups mit geplanten Sicherungen, verschiedenen Speicherzielen und Wiederherstellung |
| Oberfläche und Zugriff | Responsive, Deutsch/Englisch, Light/Dark/Auto-Modus und optionale Anmeldung mit Nutzerverwaltung |

## Oberfläche

Die Abfüllungsangaben in den Sammlungs-Screenshots wurden anhand der abgebildeten Flaschenetiketten erfasst. Inventarnummern und Bestandsstatus sind Beispieldaten.

| Sammlung – hell | Sammlung – dunkel |
| --- | --- |
| ![Sammlungsübersicht im hellen Design](docs/images/collection-desktop-light.png) | ![Sammlungsübersicht im dunklen Design](docs/images/collection-desktop-dark.png) |

<details>
<summary>Mobile Sammlungsansicht</summary>

![Sammlungsübersicht auf einem Smartphone im Dunkelmodus](docs/images/collection-mobile-dark.png)

</details>

<details>
<summary>Tabellenansicht und Abfüllungsdetails</summary>

![Sammlungstabelle mit Merkmalsspalte](docs/images/collection-table.png)

![Abfüllungsdetails der Port Charlotte 10 Years Old mit Originalfoto und Angaben vom Etikett](docs/images/bottling-detail.png)

</details>

**Verkostung und Flight-Planung**

![Verkostung im Bearbeitungsmodus mit Farbwahl, ausgefülltem Geschmacksradar, Notizen und Bewertung](docs/images/tasting-notes.png)

<details>
<summary>Tasting-Flight-Planung anzeigen</summary>

![Planung eines Tasting-Flights im Dialog](docs/images/tasting-flight-planning.png)

</details>

**Whiskyzimmer – 3D-Raumansicht**

![3D-Modellansicht des Whiskyzimmers mit 50 Flaschenplätzen](docs/images/warehouse-plan-3d.png)

<details>
<summary>2D-Raumplan und Regalansicht anzeigen</summary>

| Raumplan (2D) | Regale und Fächer |
| --- | --- |
| ![Whiskyzimmer mit reduziertem 2D-Raumplan](docs/images/warehouse-plan-2d.png) | ![Lagerregale und Fächer im Dunkelmodus](docs/images/warehouse-wall.png) |

</details>

**Analysen**

![Auswertungen der Whisky-Sammlung](docs/images/analytics-overview.png)

**Versicherungsdokumentation**

| Nachweisprüfung | Versicherungsreport |
| --- | --- |
| ![Versicherungsdokumentation mit Übersicht fehlender Nachweise](docs/images/insurance-documentation.png) | ![Durchsuchbarer Versicherungsreport als PDF-Vorschau](docs/images/insurance-report-summary.png) |

**Destillerie-Karte**

![OpenStreetMap-Kartenausschnitt der Destilleriestandorte](docs/images/map-distilleries.png)

Kartendaten © [OpenStreetMap-Mitwirkende](https://www.openstreetmap.org/copyright).

## Installation und Betrieb

### Schnellstart-Optionen

| Szenario | Geeignet für | Einstieg |
| --- | --- | --- |
| **Lokal auf Windows/macOS/Linux** | Einzelplatzbetrieb auf dem eigenen Rechner | `npm start` |
| **Docker** | Dauerbetrieb auf Server oder NAS | `docker compose up -d` |
| **Raspberry Pi** | Energieeffizienter Heimserver | `sh deploy/setup-pi.sh` |
| **Offline-Release** | Installation ohne laufenden Paketdownload | [Offline-Releases](docs/OFFLINE_RELEASES.md) |

### Lokal starten

**Voraussetzung:** Node.js 26 oder neuer; für die erstmalige HTTPS-Zertifikatserstellung OpenSSL oder `mkcert`.

```bash
npm start
```

Der Starthelfer installiert bei Bedarf npm-Abhängigkeiten, bereitet die lokalen KI-Dateien vor und erstellt eine fehlende `.env` sowie Standard-HTTPS-Zertifikate. Beim ersten Start kann dafür Internetzugang erforderlich sein. Die Anwendung ist standardmäßig über **`https://localhost:3543`** erreichbar. Hinweise zur [nativen `.env`-Syntax](docs/ENTWICKLUNG.md#lokale-umgebungskonfiguration) beachten.

Details: [Lokale Entwicklung und HTTPS](docs/ENTWICKLUNG.md) · [Offline-Installation](docs/OFFLINE_RELEASES.md).

### Docker und Raspberry Pi

**Voraussetzungen:** Docker Engine mit Compose-Plugin, Git und OpenSSL. Auf dem Raspberry Pi wird Raspberry Pi OS (64 Bit) empfohlen.

```bash
git clone --branch main https://github.com/henryk86/whisky-collection-manager.git
cd whisky-collection-manager
cp deploy/.env.example .env
# In .env die eigenen CERT_IP_ADDRESSES / CERT_DNS_NAMES eintragen.
sh deploy/setup-pi.sh
docker compose pull
docker compose up -d --remove-orphans
```

Anschließend ist die Anwendung unter **`https://<IP-or-host>:3543`** erreichbar, sofern die Adresse im Zertifikat eingetragen ist. Der externe HTTPS-Port lässt sich über `HTTPS_PUBLIC_PORT` ändern. Optional sind öffentlich vertrauenswürdige Zertifikate über Certbot mit DNS-01 möglich: [Let's Encrypt einrichten](docs/LETS_ENCRYPT.md).

Weitere Anleitungen: [Docker, Updates und Datensicherung](docs/DOCKER_BACKUP.md) · [Offline-Releases](docs/OFFLINE_RELEASES.md).

### Geräteübergreifende Schnellerfassung

Öffne WCM auf dem Laptop unter einer HTTPS-Adresse, die auch das Smartphone im privaten Netz erreichen kann. Starte im Menü **Schnellerfassung** eine Laptop-Sitzung und scanne den Kopplungs-QR-Code mit dem Smartphone. Bei aktiver Loginpflicht melde dich auf beiden Geräten mit demselben Konto an. Neue Flaschen erscheinen automatisch in der mobilen Fotowarteschlange; der Header zeigt die Kopplung, Erreichbarkeit und offenen Flaschen auch auf anderen Seiten.

Details: [Schnellerfassung einrichten und nutzen](docs/SCHNELLERFASSUNG.md).

### Anmeldung und Sicherheit

Die **Loginpflicht ist standardmäßig deaktiviert**. Unter **Einstellungen → Nutzerverwaltung** kann sie durch einen Administrator aktiviert werden. WCM ist für den Betrieb im vertrauenswürdigen privaten Netzwerk oder über VPN vorgesehen. Eine direkte Veröffentlichung im Internet wird auch mit aktivierter Anmeldung und HTTPS nicht empfohlen.

Beim ersten Start wird `admin` mit einem **individuellen Startpasswort** angelegt; es steht einmalig in den Serverlogs (`docker compose logs app`). Bei der ersten Anmeldung ist ein Passwortwechsel Pflicht. Die Konten liegen in `data/user.json`, Passwörter nur als gesalzene scrypt-Hashes.

Mehr dazu: [Anmeldung und Nutzerverwaltung](docs/ANMELDUNG.md) · [Security policy](SECURITY.md).

## Entwicklung und Releases

Änderungen werden auf `develop` gesammelt. Die Versionsnummer wird erst beim manuell freigegebenen Release-Merge nach `main` automatisch festgelegt; `main` ist der geschützte Standardbranch. Für lokale Commits sind Conventional-Commit-Nachrichten vorgesehen.

```bash
npm run hooks:install  # Commit-Nachrichten lokal prüfen (einmal pro Klon)
npm run check          # Syntax, Module, Übersetzungen und Dokumentationslinks
npm test               # Unit- und Integrationstests ohne Browser
npx playwright-core install --with-deps chromium
npm run test:browser   # Browser-Tests mit Playwright/Chromium
```

Informationen zum Entwicklungs- und CI-Ablauf stehen unter [Entwicklung](docs/ENTWICKLUNG.md) und [Teststrategie](docs/TESTSTRATEGIE.md).

Der Release-Prozess und die Versionssynchronisierung sind in [Release-Workflow](docs/RELEASE_WORKFLOW.md) dokumentiert; Testergebnisse stehen in [Teststatus](docs/TESTSTATUS.md), Änderungen im [Changelog](CHANGELOG.md).

## Weitere Dokumentation

- **Funktionen:** [Anforderungen](docs/ANFORDERUNGEN.md), [Schnellerfassung](docs/SCHNELLERFASSUNG.md), [Lager](docs/LAGER.md), [Geschmacksprofil](docs/GESCHMACKSPROFIL.md), [Fotoeditor](docs/PHOTO_FREISTELLUNG.md), [Analysen](docs/ANALYSE.md), [Karte](docs/KARTE.md).
- **Technik:** [Architektur](docs/ARCHITEKTUR.md), [API](docs/API.md), [Entwicklung](docs/ENTWICKLUNG.md), [Teststrategie](docs/TESTSTRATEGIE.md), [technische Schulden](docs/TECHNISCHE_SCHULDEN.md).
- **Technical Papers:** [Algorithmische und mathematische Grundlagen](docs/papers/README.md).
- **Repository-Präsentation:** [GitHub repository profile](docs/GITHUB_REPOSITORY_PROFILE.md).

Lizenz: [MIT](LICENSE). Für mitgelieferte Fremdbibliotheken und Medien können weitere Lizenzbedingungen gelten.
