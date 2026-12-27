# Whisky Collection Manager v1.36.2

<p align="center">
  <img src="public/assets/wcm-logo-github.svg" width="200" alt="Whisky Collection Manager logo">
</p>

<p align="center"><strong>Your whisky. Your records. Your data.</strong></p>

<p align="center">
  <a href="README.md">Deutsch</a> · <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="https://github.com/henryk86/whisky-collection-manager/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/henryk86/whisky-collection-manager?display_name=release&label=Release"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/henryk86/whisky-collection-manager"></a>
</p>

![Whisky Collection Manager: collection on a laptop, tasting on a smartphone and 3D room view on a tablet](docs/images/readme-hero-en.png)

Whisky Collection Manager (WCM) is a self-hosted web application for managing a whisky collection locally. It combines **inventory management, cask shares, cross-device quick capture, tasting notes, tasting flights, storage planning, insurance documentation and encrypted backups** in a single application.

All data is stored locally in versioned JSON files. WCM is especially useful for collectors who want to **organise and document their collection in a traceable way**, record tasting notes, plan tasting flights and manage storage locations. Photos, purchase records and inventory reports are available for their own insurance documentation when needed. Encrypted backups protect collection data.

## Why WCM?

- **Inventory management:** bottlings and individual bottles, inventory numbers, purchase data, search, combinable filters (including cask groups), configurable table columns and custom tags.
- **Quick capture:** create bottles on a laptop and take photos of the correct physical bottle directly on the paired smartphone.
- **Tasting notes:** independent and bottling-linked tastings, ratings, flavour profiles and notes.
- **Tasting flights:** intelligent flight planning with multiple planning strategies and optimised tasting order.
- **Physical storage management:** rooms, furniture, shelves, 2D/3D views and bottle lookup by storage location.
- **Insurance documentation:** inventory numbers, bottle photos, purchase data, purchase evidence markers and PDF/ZIP exports for your own records.
- **Self-hosted and privacy-friendly:** no cloud requirement, no database, encrypted backups and offline releases.
- **Open source:** The source code is available under the [MIT license](LICENSE). Adapt and extend WCM to suit your own needs, either yourself or with AI assistance, subject to the license terms.

## Feature overview

| Area | Highlights |
| --- | --- |
| Collection and bottles | Card and table views for bottlings, standard and sample bottles, inventory numbers, individual bottle numbers, label, bottled for, market, purchase and storage data, search, filters, custom bottling and bottle tags, inventory scanner |
| Quick capture | QR pairing of laptop and smartphone, automatic bottle queue, inventory number and shelf suggestions, photo capture without label scanning, photo editing and global device status |
| Bottling characteristics | Built-in whisky categories and user-defined categories in Settings; edit and filter colouring, chill filtration, cask strength, single cask and core range status, including unknown values; multiple distillation years and exact dates without invented day values |
| Tastings | Independent or bottling-linked; ratings with comments, flavour profile plus nose/palate/finish notes |
| Tasting flights | Multiple planning strategies, shared flight notes, availability filters and optimised tasting order, printable PDF tasting sheets (3–6 samples) with optional tasting note pages and QR links to the flight or existing individual tastings |
| Cask shares | Participations with multiple cask positions, bottle entitlements or whole casks, provider and purchase details, expected bottling dates and documents; record partial deliveries as physical bottles |
| Storage | Rooms, furniture and shelves, bottle moves, bottle finder and 2D/3D room plans |
| Photos and evidence | Bottle photo editing and ordering, optional local AI cutouts; documents per physical bottle with preview and download |
| Insurance documentation | Evidence completeness per physical bottle, purchase evidence markers, PDF reports and ZIP package with originals |
| Analytics and map | Collection and value analytics, paginated missing-insurance-evidence list and an OpenStreetMap distillery map |
| [Data quality](docs/ANALYSE.md#arbeitslisten-für-datenqualität) | Edit missing details or mark them as intentionally unknown |
| Settings → Maintenance | [Check inventory and disk space](docs/DOCKER_BACKUP.md#laufenden-bestand-prüfen), preview and delete unreferenced images individually or in batches, and [review photo processing](docs/PHOTO_FREISTELLUNG.md) |
| Data transfer | Localised CSV and Excel list exports, insurance report, generic external import with editable preview |
| Backup | Encrypted backups with scheduled profiles, different targets and restore support |
| UI and access | Responsive, German/English, light/dark/auto mode and optional authentication with user management |

## Screenshots

Bottling details in the collection screenshots were transcribed from the photographed bottle labels. Inventory numbers and bottle statuses are illustrative data.

| Collection – light | Collection – dark |
| --- | --- |
| ![Collection overview in the light theme](docs/images/collection-desktop-light-en.png) | ![Collection overview in the dark theme](docs/images/collection-desktop-dark-en.png) |

<details>
<summary>Mobile collection view</summary>

![Collection overview on a smartphone in dark mode](docs/images/collection-mobile-dark-en.png)

</details>

<details>
<summary>Table view and bottling details</summary>

![Collection table with the characteristics column](docs/images/collection-table-en.png)

![Port Charlotte 10 Years Old bottling details with original photo and label information](docs/images/bottling-detail-en.png)

</details>

**Tasting and flight planning**

![Tasting editor with colour selection, completed flavor radar, tasting notes and rating](docs/images/tasting-notes-en.png)

<details>
<summary>Show tasting-flight planning</summary>

![Planning a tasting flight in the dialog](docs/images/tasting-flight-planning-en.png)

</details>

**Whisky room – 3D view**

![3D room view of the whisky room with 50 bottle slots](docs/images/warehouse-plan-3d-en.png)

<details>
<summary>Show the 2D room plan and shelf view</summary>

| Room plan (2D) | Shelves |
| --- | --- |
| ![Reduced 2D room plan of the whisky room](docs/images/warehouse-plan-2d-en.png) | ![Storage shelves in dark mode](docs/images/warehouse-wall-en.png) |

</details>

**Analytics**

![Analytics for the whisky collection](docs/images/analytics-overview-en.png)

**Insurance documentation**

| Evidence review | Insurance report |
| --- | --- |
| ![Insurance documentation with missing evidence overview](docs/images/insurance-documentation-en.png) | ![Searchable insurance PDF report preview](docs/images/insurance-report-summary-en.png) |

**Distillery map**

![OpenStreetMap view of distillery locations](docs/images/map-distilleries-en.png)

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

## Installation and operation

### Quick start options

| Scenario | Best for | Entry point |
| --- | --- | --- |
| **Local on Windows/macOS/Linux** | Running on your own machine | `npm start` |
| **Docker** | Always-on server or NAS | `docker compose up -d` |
| **Raspberry Pi** | Low-power home server | `sh deploy/setup-pi.sh` |
| **Offline release** | Installation without ongoing package downloads | [Offline releases](docs/OFFLINE_RELEASES.md) |

### Run locally

**Requirements:** Node.js 26 or newer; OpenSSL or `mkcert` for the initial HTTPS certificate generation.

```bash
npm start
```

The launcher installs npm dependencies when needed, prepares local AI files and creates a missing `.env` file plus default HTTPS certificates. The first start may therefore require internet access. By default the application is reachable at **`https://localhost:3543`**. See the [native `.env` syntax](docs/ENTWICKLUNG.md#lokale-umgebungskonfiguration) (German documentation).

Details: [Local development and HTTPS](docs/ENTWICKLUNG.md) · [Offline installation](docs/OFFLINE_RELEASES.md).

### Docker and Raspberry Pi

**Requirements:** Docker Engine with the Compose plugin, Git and OpenSSL. Raspberry Pi OS (64 bit) is recommended for Raspberry Pi deployments.

```bash
git clone --branch main https://github.com/henryk86/whisky-collection-manager.git
cd whisky-collection-manager
cp deploy/.env.example .env
# Configure your own CERT_IP_ADDRESSES / CERT_DNS_NAMES in .env.
sh deploy/setup-pi.sh
docker compose pull
docker compose up -d --remove-orphans
```

Afterwards the application is reachable at **`https://<IP-or-host>:3543`** as long as the address is part of the certificate. The external HTTPS port can be changed via `HTTPS_PUBLIC_PORT`. Publicly trusted certificates via Certbot with DNS-01 are also supported: [Set up Let's Encrypt](docs/LETS_ENCRYPT.md).

More guides: [Docker, updates and backups](docs/DOCKER_BACKUP.md) · [Offline releases](docs/OFFLINE_RELEASES.md).

### Cross-device quick capture

Open WCM on the laptop using an HTTPS address that the smartphone can also reach on the private network. Select **Quick capture** from the menu, start a laptop session and scan the pairing QR code with the smartphone. If login protection is enabled, sign in with the same account on both devices. New bottles automatically appear in the mobile photo queue; the header shows pairing, availability and pending bottles on other pages as well.

Details: [Quick capture setup and use (German)](docs/SCHNELLERFASSUNG.md).

### Authentication and security

**Login is disabled by default.** An administrator can enable mandatory login under **Settings → User management**. WCM is intended for operation inside a trusted private network or behind a VPN. Direct public exposure to the internet is not recommended, even with HTTPS and login enabled.

On first start the `admin` user is created with an **individual initial password**, printed once in the server logs (`docker compose logs app`). The first login requires a password change. Accounts are stored in `data/user.json`; passwords are stored as salted scrypt hashes only.

More information: [Authentication and user management](docs/ANMELDUNG.md) · [Security policy](SECURITY.md).

## Development and releases

Changes are collected on `develop`. The version number is set automatically only during the manually approved release merge to `main`; `main` is the protected default branch. Conventional commit messages are intended for local commits.

```bash
npm run hooks:install  # Validate commit messages locally (once per clone)
npm run check          # Syntax, modules, translations and documentation links
npm test               # Unit and integration tests without the browser
npx playwright-core install --with-deps chromium
npm run test:browser   # Browser tests with Playwright/Chromium
```

See [development](docs/ENTWICKLUNG.md) and [test strategy](docs/TESTSTRATEGIE.md) for the development and CI workflow.

The release process and version synchronisation are documented in the [release workflow](docs/RELEASE_WORKFLOW.md); test results are summarised in [test status](docs/TESTSTATUS.md), changes in the [changelog](CHANGELOG.md).

## More documentation

- **Features:** [Requirements](docs/ANFORDERUNGEN.md), [Quick capture (German)](docs/SCHNELLERFASSUNG.md), [Storage](docs/LAGER.md), [Flavour profile](docs/GESCHMACKSPROFIL.md), [Photo editor](docs/PHOTO_FREISTELLUNG.md), [Analytics](docs/ANALYSE.md), [Map](docs/KARTE.md).
- **Technical:** [Architecture](docs/ARCHITEKTUR.md), [API](docs/API.md), [Development](docs/ENTWICKLUNG.md), [Test strategy](docs/TESTSTRATEGIE.md), [technical debt](docs/TECHNISCHE_SCHULDEN.md).
- **Technical papers:** [Algorithmic and mathematical foundations (German)](docs/papers/README.md).
- **Repository presentation:** [GitHub repository profile](docs/GITHUB_REPOSITORY_PROFILE.md).

License: [MIT](LICENSE). Additional licence terms may apply to bundled third-party libraries or media.
