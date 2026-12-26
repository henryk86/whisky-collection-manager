# Release-Workflow: geschuetztes main, develop und automatische Versionen

## Commits und Entwicklung

- Normale Änderungen nach `develop`; Conventional Commits (`npm run hooks:install`, CI).
- Push: Commit-Nachrichten immer prüfen; vollständige Suite nur bei fehlendem/unklarem Release-PR oder abweichendem Head. Ein offener konfliktfrei mergebarer `develop -> main`-PR mit identischem Head und identischem Git-Dateibaum übernimmt die vollständige Prüfung; andernfalls läuft die direkte Suite.
- Version ausschließlich beim Release: `fix` = Patch, `feat` = Minor, `!` / `BREAKING CHANGE` = Major; reine Wartungsreleases Patch. `docs` für reine Dokumentation.
- Keine manuellen Versionsänderungen, Changelog-/`Unreleased`-Einträge, generierten Teststatus- oder Quellmanifest-Änderungen. Metadatenreparatur nur ausdrücklich beauftragt und nachweislich korrekt. Normale README-/Dokumentationsinhalte bleiben bearbeitbar.
- Release nur nach manuell freigegebenem PR `develop -> main` (**Create a merge commit**); keine automatischen Dependabot-Merges.
- **Release-Soak-Gate:** Im PR `develop -> main` ist der 100-Zyklen-Dauerlauf `npm run test:soak` Teil des bestehenden Pflichtstatus `test` in `check.yml`. Fehlgeschlagene, abgebrochene oder übersprungene Soak-Jobs blockieren den Release-PR. Für normale Feature-PRs und verifizierte reine Versions-PRs bleibt der Soak-Job übersprungen; `quality.yml` führt ihn weiterhin wöchentlich und manuell aus. In der GitHub-Branch-Protection von `main` muss der bereits vorhandene Status `test` verpflichtend sein.

## Docker-Testkanal `develop`
- Erfolgreiche Develop-Push-Prüfungen oder erfolgreiche PR-Prüfungen (einschließlich Accessibility) des identischen Git-Dateibaums starten `develop-docker.yml`. Der Workflow baut das reguläre Image (`docker/app.Dockerfile`, AMD64/ARM64). Nach Image-Prüfung beider Plattformen wird `ghcr.io/henryk86/whisky-collection-manager:develop` aktualisiert; kein Release, keine Offline-Archive, keine Versionsanhebung. `latest` und nummerierte Tags bleiben unverändert.
- Bei fehlenden, fehlgeschlagenen oder veralteten Prüfungen bleibt der bisherige Tag unverändert. PR-Freigaben, Bildvergleich, wöchentliche Soak-/Mutationstests und der verkürzte reine Release-Metadatenabgleich sind keine Vorschau-Build-Auslöser. Der Git-Commit und der geprüfte Image-Digest stehen im Workflow-Report. Der Testkanal ist keine Release-Freigabe.
- Der Gate-Workflow läuft aus dem Default-Branch `main` und liest ausschließlich kleine JSON-Prüfnachweise der aktuellen Revision. Nach erstmaliger Übernahme nach `main` kann er manuell gestartet werden; fehlen die Nachweise (auch bei ungültigen Nachweisen oder nach Teil-Reruns), die vollständigen Prüfworkflows erneut ausführen. Die gemeinsame Nachweiserzeugung prüft den tatsächlichen Checkout gegen die Workflow-SHA und bricht bei Git-Fehlern ab. Ungültige Nachweise werden im Gate mit einer Warnung abgelehnt; ohne vollständigen gültigen Prüfsatz bleibt der bisherige Preview-Tag erhalten.
- Für eine separate Testinstanz eine `.env.develop` mit eigenem `WCM_DATA_DIR`, freiem `HTTPS_PUBLIC_PORT` und `IMAGE_TAG=develop` vorbereiten (einschließlich der normalen Zertifikate und Backup-Zugangsdaten). Einen eigenen Compose-Projektnamen verwenden:

```bash
docker compose --env-file .env.develop -p wcm-develop pull app
docker compose --env-file .env.develop -p wcm-develop up -d app
```

Für stabile Images `IMAGE_TAG=latest` oder einen Release-Tag verwenden. Nach Entwicklermigrationen nicht ohne kompatibles Backup auf ältere Software zurückwechseln.

## Geschuetztes main und Versions-PR

| Schritt | Bedingung / Aktion |
|---|---|
| 1. Release-Prüfung | Gemergten PR verifizieren; Anwendung, Browser-Suite, ZIP, Offline-Paket, Docker-Images bauen und prüfen |
| 2. Snapshot | Unveränderlicher Tag `vMAJOR.MINOR.PATCH`; Paketdateien, READMEs, Changelog, Teststatus und Quellmanifest konsistent; Tag- und Image-Version identisch |
| 3. Versions-PR | Erst nach erfolgreichen Artefaktchecks `release/version-vX.Y.Z` aus getaggtem Snapshot nach `main` |
| 4. Merge | `gh pr merge --merge` / `--auto --merge`; alle Pflichtchecks, kein Direktpush oder `--admin`-Bypass; nur dieser automatische Versions-PR |
| 5. Develop-Abgleich | Erst nach erfolgreichem Versions-PR; neue Develop-Commits erhalten, bei konkurrierenden Metadatenänderungen/Merge-Konflikt stoppen |
| 6. Veröffentlichung | `latest` und GitHub-Draft freigeben; Versions-PR löst keinen neuen Release aus |

Version konsistent auf `main`, `develop`, Tag, ZIP, Docker-Image und App-Footer. Historie ausschließlich in `CHANGELOG.md`.

**Verkürzte CI beim Versionsabgleich:**

- Nur verifizierter Versions-PR desselben Repositorys: Release-Bot/Owner, exakter Tag, Eltern und Merge-Tree, ausschließlich Release-Metadaten; npm-Konfiguration und Abhängigkeiten unverändert.
- Release-Metadatenprüfung bleibt Pflicht; Unit-/Browser-/Windows-/Accessibility-Suite und Screenshots entfallen. `test` und `Visual Comparison` bleiben erforderlich; `Visual Approval` verifiziert die Ausnahme erneut von `main` aus. Bericht: null Aufnahmen.
- Direkter Develop-Abgleich vom genehmigten Develop-Parent auf den identischen Main-Versionsmerge: ebenfalls verkürzt. Abweichender Develop-Stand: reguläre Prüfung; ungültiger Versions-PR: keine Freigabe.

## Einmalige GitHub-Einstellungen

| Einstellung | Vorgabe |
|---|---|
| Branch protection: `main` | Require a pull request before merging, Merge-Commits zulassen; kein Force-Push/Löschen |
| Settings → General → Pull Requests | Allow auto-merge; kein zwingender menschlicher Review jedes Bot-PRs (Statuschecks bleiben möglich) |
| Settings → Actions → General | Allow GitHub Actions to create and approve pull requests; Schreibrechte nur im dafür vorgesehenen Release-Job |
| Secret `WCM_RELEASE_PR_TOKEN` | Fine-Grained PAT für dieses Repository, Contents und Pull requests Read/Write; nur Erstellung/Merge des Versions-PRs. PRs mit `GITHUB_TOKEN` lösen nicht immer die Pflichtworkflows aus; fehlende Berechtigung/Pflichtchecks stoppen Release, kein Bypass |
| Default branch | `main` beibehalten; stabile öffentliche Startseite |
| Dependabot | `.github/dependabot.yml` auf `main`; normale npm-/Actions-Updates auf `develop`. Sicherheits-PRs richten sich nach Default-Branch: Änderungen manuell nach `develop` übernehmen und regulär freigeben; keine automatische Weiterleitung oder Verschiebung bestehender PRs |

## Wiederaufnahme eines zuvor gescheiterten Releases

Für bereits gebauten Tag/Draft/Artefakte (z. B. `GH006` beim Direktpush) **kein neues Release berechnen**.

1. Auf Default-Branch `main` die Action **Recover previously built draft release** starten.
2. Vorhandenen Tag und 40-stellige SHA des ursprünglichen genehmigten `develop -> main`-Merges angeben.
3. PR-Ursprung, Tag, Draft und Artefakte werden geprüft; nur Versions-PR, Develop-Abgleich und Veröffentlichung nachholen.

Bereits gemergter Versions-PR wird nicht erneut erstellt. Unerwartet verschobene Branches stoppen die Synchronisierung. Vor dem nächsten Release abschließen; Tag/Draft nicht löschen, Version nicht zurücksetzen.

## Verifikation

```bash
npm run check
npm test
npm run hooks:install
node scripts/release-automation.js validate --range BASE..HEAD
node scripts/release-automation.js plan --json  # nur beim Release-Merge
```

---

## GHCR-Image vor Veroeffentlichung pruefen

- Build: `package.json`/`package-lock.json` vor `npm ci`, Node-Einstiegsdatei im Image prüfen.
- Nach GHCR-Push beide Plattformen (`linux/amd64`, `linux/arm64`) ziehen; Node muss `/app/package.json` mit passender Version laden, `docker/entrypoint.js` prüfen. Erst dann `latest` zulässig.
- `ERR_INVALID_PACKAGE_CONFIG`: tatsächliche Datei aus betroffenem Image mit `docker run --entrypoint cat` oder `docker cp` lesen; Logs allein unterscheiden Registry-Image, lokalen Cache und Compose-Override nicht.
- Kein Ersatz für HTTPS-/Backup-Lauf auf dem Pi.
- Separat gepflegte Browser-Erweiterung nicht Teil des öffentlichen Release-ZIPs; Release-Check lehnt `extension/` ab.

## Offline-Artefakte

| Artefakt | Prüfung |
|---|---|
| Offline-Installations-ZIP | npm-Cache, ONNX/WASM, Modell, Lizenzen; frische Installation mit `npm_config_offline=true`, SHA-256 |
| ARM64-/AMD64-Docker-TAR | Je Plattform veröffentlichtes Image exportieren, ohne Netzwerk testen |
| `latest` | Erst nach erfolgreichem Abschluss aller Release-Jobs |

Normales `git archive` enthält keine großen KI-Dateien/npm-Caches. [Archivierung und Wiederherstellung](OFFLINE_RELEASES.md).

## Docker-Image-Größen und Build-Nachvollziehbarkeit

`docker`-Job: exakter Build-Index-Digest gegen letztes veröffentlichtes GitHub-Release (kein Draft/`latest`). Report je AMD64/ARM64 in Job-Summary und Log: Bytes, absolute/prozentuale Differenz, Layer-/Architektur-/Index-Digests, nach Möglichkeit History, Node-Version, Provenance-Basis-Digests. Fehlende Metadaten = unbekannt.

- Warnung bei Zu-/Abnahme ≥ 10 MB oder ≥ 10 % pro Architektur, kein hartes Größenlimit. Nicht erreichbarer Vorgänger/fehlgeschlagener Größenreport blockiert nicht; Laufzeit-/Offline-Prüfungen bleiben Pflicht.
- Downloadschätzung: komprimierte Bytes neuer Layer-Digests je Architektur (dedupliziert), vorausgesetzt Vorgänger-Layer vorhanden. Kein gemessener Netzwerktransfer; fehlende/zusätzliche lokale Layer verändern ihn. `docker pull`-Fortschritt oft pro Layer.
- Laufzeitjob protokolliert Node/npm, Produktions-/Debian-Pakete und ausgewählte Dateisystemgrößen (KiB, verschachtelte Pfade nicht summieren).

| Größenangabe | Bedeutung |
|---|---|
| Registry | Komprimierte Layer-Deskriptoren einer Architektur; Index/Config/Attestierungen separat; gemeinsame Blobs nicht mehrfach gespeichert; `unknown/unknown` ist kein Runtime-Image |
| Lokales Image | Docker-Image-Größe ≠ zusätzlicher physischer Speicher; `du` misst Dateisystembelegung, nicht komprimierte/verdeckte Layer |
| Offline-TAR.GZ | `docker-offline`: exportiertes, erneut komprimiertes Image inkl. Archivmetadaten, Bytes |
| Offline-Installations-ZIP | Separates Artefakt inkl. plattformübergreifendem npm-Tarball-Cache |

Historische Vergleiche können mit einem aktuellen Docker Buildx ohne Pull der
Runtime-Layer lokal nachvollzogen werden:

```bash
node scripts/docker-image-report.js ghcr.io/henryk86/whisky-collection-manager:v1.20.2 ghcr.io/henryk86/whisky-collection-manager:v1.20.1
```

Für die Analyse einzelner Images zusätzlich die gewünschte Architektur ziehen
und `docker image history --no-trunc IMAGE`, `docker image inspect --platform
linux/arm64 IMAGE` und bei Bedarf `docker run --rm --network none --platform
linux/arm64 --entrypoint /bin/sh IMAGE` verwenden. `IMAGE` bezeichnet dabei den
konkreten Plattform-Manifest-Digest oder Release-Tag. Alte Images nicht zur
Installation verwenden, nur isoliert zur Diagnose. Bei Bedarf die tatsächlichen
Layerarchive über `docker image save --platform` untersuchen: Das Löschen von
Dateien in späteren Layern entfernt deren Bytes in früheren Layern nicht.

**Build-Vertrag:** Debian Bookworm Slim; plattformgerechte optionale Sharp-/libvips-Pakete. Backup-Werkzeuge, KI-Modelle, Lizenzen und native Laufzeitabhängigkeiten nicht aus Größengründen entfernen. `npm ci --omit=dev --ignore-scripts`: temporären Cache im selben Layer löschen. Dokumentation/Release-Ausgaben außerhalb Build-Kontext (Kontextgröße ≠ Image-Größe).

**Reproduzierbarkeit:** Lockfile, KI-Asset-Versionen, Provenance; Node-Basis-Major wird aktuell gezogen (`pull: true`), Debian-Pakete aktuell installiert. Zeitstempel, Toolchain und nicht vollständig hashgebundene WASM-Assets können abweichen. Keine Garantie bitidentischer Rebuilds; veröffentlichte Digests und geprüfte Offline-Archive sind die Referenz.
