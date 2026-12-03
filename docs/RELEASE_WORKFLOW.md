# Release-Workflow: geschuetztes main, develop und automatische Versionen

## Commits und Entwicklung

- Alle normalen Aenderungen gehen direkt oder per PR nach `develop`. Der repo-lokale
  `commit-msg`-Hook (`npm run hooks:install`) und der CI-Check pruefen Conventional Commits.
- Direkte Pushes nach `develop` pruefen immer die neu eingebrachten Commits. Die
  vollstaendige Testsuite laeuft bei Pushes ohne passenden Release-PR; existiert
  ein offener, konfliktfrei zusammenfuehrbarer PR `develop -> main` mit exakt
  demselben Head-Commit, prueft stattdessen der PR-Workflow den Merge-Kandidaten.
  Bei unklarer PR-Lage laeuft auch die Push-Suite.
- Auf `develop` wird **keine** Versionsnummer angehoben. `fix` bewirkt Patch,
  `feat` Minor, `!`/`BREAKING CHANGE` Major, wartungsreine Releases Patch.
  Kleine Korrekturen und bestehende Funktionalität betreffende Fehlerbehebungen
  verwenden `fix`; eigenständige funktionale Erweiterungen, beispielsweise neue
  Fachseiten, verwenden `feat`. Reine Dokumentationsänderungen verwenden `docs`.
- `CHANGELOG.md` wird ausschließlich im Releaseprozess aus den Commits erzeugt.
  Keine manuell ergänzten `Unreleased`-Abschnitte oder Einträge im Entwicklungs-Patch.
  Auch die Versionsfelder in Paketdateien, die Versionsüberschriften der READMEs,
  der release-generierte Teststatus und das unveränderliche Release-Quellmanifest
  werden bei normaler Entwicklungsarbeit nicht verändert. Eine ausdrücklich
  beauftragte Reparatur fehlerhafter Metadaten stellt den nachweislich korrekten
  Zustand wieder her, statt ein neues Release vorzubereiten. Dokumentationsinhalte
  außerhalb der release-generierten Felder bleiben regulär bearbeitbar.
- Ein Release beginnt **nur** nach einem manuell freigegebenen GitHub-PR
  `develop -> main` mit **Create a merge commit**. Dependabot-PRs werden
  niemals automatisch von diesem Workflow gemergt.

## Geschuetztes main und Versions-PR

1. Der GitHub-Release-Workflow validiert den gemergten `develop -> main`-PR,
   baut und prueft Anwendung, Browser-Suite, ZIP, Offline-Paket und Docker-Images.
2. Er erzeugt einen **eigenen getaggten Snapshot** `vMAJOR.MINOR.PATCH`.
   Darin stimmen `package.json`, Lockfile, README, Changelog und aktuellen Teststatus
   und Quellmanifest mit der Version ueberein. Die Tag- und Image-Versionen sind gleich.
3. **Erst nach erfolgreichen Artefaktchecks** erstellt der Workflow von dem
   unveraenderlichen Tag den Branch `release/version-vX.Y.Z` und einen PR nach `main`.
   Exakt dieser automatische **Versions-PR darf von GitHub gemergt werden**; der
   Benutzer-PR `develop -> main` bleibt weiterhin manuell. Das Repository muss
   fuer `main` **Require a pull request before merging** beibehalten.
4. Die Action verwendet `gh pr merge --merge` oder GitHubs normales Auto-Merge
   (`--auto --merge`), **niemals** einen Admin-Bypass oder einen Direktpush nach
   `main`. Ein erforderlicher PR-Check darf nicht uebersprungen werden. GitHub
   darf den Versions-PR nur nach Erfuellung seiner Regeln mergen.
5. Erst wenn der Versions-PR wirklich gemergt ist, synchronisiert die Action
   **ausschliesslich `develop`**. Wenn dort weitere Commits vorliegen, bleiben
   sie erhalten; bei konkurrierenden Versionsdatei-Aenderungen oder einem
   drohenden Merge-Konflikt stoppt der Workflow und verlangt Klaerung.
6. Danach werden `latest` und das GitHub-Release aus dem Draft freigegeben.
   Der naechste Versionssprung findet erst beim naechsten *menschlichen*
   Release-Merge statt. Ein Versions-PR-Merge wird vom Release-Gate erkannt
   und darf **keinen** weiteren Release starten.

Fachdokumente beschreiben ausschließlich das aktuelle Verhalten; Versionshistorie steht nur in `CHANGELOG.md`. Die aktuelle Version erscheint nach dem Release auf `main`
und `develop`, im Tag, ZIP, Docker-Image und im App-Footer.

## Einmalige GitHub-Einstellungen

1. **Settings -> Branches -> Branch protection rules -> main**:
   `Require a pull request before merging` **aktiv lassen**. Fuer diesen
   automatischen Version-PR muss `Create a merge commit` erlaubt sein.
   Kein Force-Push und keine Loeschung von `main` erlauben.
2. **Settings -> General -> Pull Requests**: `Allow auto-merge` aktivieren.
   Ein erforderlicher menschlicher Review fuer *jeden* `main`-PR ist mit einem
   vollstaendig automatisch gemergten Bot-PR nicht vereinbar; Statuschecks
   koennen dagegen bestehen bleiben.
3. **Settings -> Actions -> General -> Workflow permissions**:
   `Allow GitHub Actions to create and approve pull requests` aktivieren.
   Der Workflow fordert `contents: write` und `pull-requests: write` nur
   fuer die Version-PR-Aktion an.
4. **Wenn `main` erforderliche Statuschecks hat:** PRs, die mit dem normalen
   `GITHUB_TOKEN` erstellt werden, loesen nicht immer die gewuenschten
   `pull_request`-Workflows aus. Fuer die automatisch gepruefte Version-PR
   ist deshalb das Repository-Secret **`WCM_RELEASE_PR_TOKEN`** vorgesehen:
   ein auf **dieses eine Repository** begrenzter Fine-Grained PAT mit
   Contents: Read/Write und Pull requests: Read/Write. Die Action verwendet
   es nur beim Erstellen/Mergen des Version-PRs. Ohne passenden Token oder
   mit ausstehenden Pflichtchecks stoppt der Release mit einer Meldung;
   es wird weder `--admin` noch ein Bypass eingesetzt. Das Token allein
   hebt keine vorgeschriebenen menschlichen Reviews auf. Regulare
   Entwicklungs- und Dependabot-PRs werden vom Bot nie gemergt.
5. **Settings -> General -> Default branch -> main**: `main` als oeffentlichen
   Standardbranch **beibehalten**. GitHub zeigt dann die stabile Anwendung auf
   der Repository-Startseite an. Die `.github/dependabot.yml` muss auf `main`
   vorhanden sein und setzt `target-branch: develop` fuer regulaere npm- und
   Actions-Updates. **Wichtig: Dependabot-Sicherheitsupdates richten sich
   trotzdem nach dem Default-Branch (`main`)** und lassen sich nicht ueber
   `target-branch` auf `develop` umstellen. Diese PRs **nicht** direkt in
   `main` mergen, sondern die Sicherheitskorrektur zuerst manuell nach
   `develop` uebernehmen und ueber `develop -> main` freigeben.
   Eine automatische Weiterleitung von Sicherheits-PRs ist nicht implementiert;
   bestehende PRs werden nicht automatisch verschoben.

## Wiederaufnahme eines zuvor gescheiterten Releases

Falls der alte Workflow bereits Tag, Draft, ZIP und Docker-Images erstellt hat,
aber erst beim verbotenen Direktpush auf `main` mit `GH006` scheiterte, **kein
neues Release dafuer berechnen**. Sobald dieser Workflow auf dem
Default-Branch `main` vorhanden ist, die Action **Recover previously built draft release**
manuell starten; erforderlich sind der vorhandene Tag und die 40-stellige SHA
seines urspruenglichen genehmigten `develop -> main`-Merges. Die Action prueft
PR-Ursprung, Tag, den vorhandenen Draft und dessen Artefakte und fuehrt dann
nur noch Versions-PR, `develop`-Abgleich und Veroeffentlichung durch. Falls
`main` seit dem urspruenglichen Merge bereits andere Commits erhalten hat,
stoppt die Wiederaufnahme bewusst statt fremde Aenderungen zu ueberschreiben.

Die Versions-PR-Erzeugung ist idempotent; ein bereits gemergter Versions-PR
wird bei einer Wiederholung nicht erneut erstellt. Der normale Release-Merge
muss jedoch **vor** einem neuen Release abgeschlossen sein: Falls `main`
oder `develop` inzwischen unerwartet abweichen, verweigert das Skript die
Synchronisierung. Tag und Draft nicht von Hand loeschen oder Versionen
zuruecksetzen; den fehlgeschlagenen Job kontrolliert wiederaufnehmen.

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

Der Docker-Build validiert die `package.json` und
`package-lock.json` vor `npm ci` sowie die Node-Einstiegsdatei im fertigen Image.
Nach dem Push der versionierten GHCR-Images zieht der Release-Workflow beide
Plattformvarianten (`linux/amd64`, `linux/arm64`) und laedt die
`/app/package.json` jeweils in Node. Nur wenn die Versionsnummer stimmt und
`docker/entrypoint.js` geprueft werden kann, darf der `publish`-Job
den Tag `latest` aktualisieren. Damit wird ein Fehler wie
`ERR_INVALID_PACKAGE_CONFIG` vor der produktiven Aktualisierung entdeckt.

Dieser Check weist nach, dass die Paketdatei in den veroeffentlichten Images
lesbar ist. Er ist kein Ersatz fuer den HTTPS- und Backup-Lauf auf dem Pi.
Bei einem bereits fehlerhaften Image koennen die Logs allein nicht klaeren,
ob das GitHub-Image, der lokale Cache oder ein Compose-Override verantwortlich
ist. Die Datei muss aus dem betreffenden Image mit `docker run --entrypoint cat`
oder `docker cp` gelesen werden.

**Browser-Erweiterung:** Sie liegt in einem gesonderten privaten Projekt und ist nicht mehr Bestandteil des öffentlichen Release-ZIPs. Der Release-Check prüft deshalb nur `package.json` und `package-lock.json` und lehnt versehentlich beigefügte `extension/`-Dateien ab.

## Offline-Artefakte

Bei jedem Release wird zusätzlich ein vollständiges Offline-Installations-ZIP (npm-Cache, ONNX/WASM, Modell und Lizenzen) gebaut, in einem frischen Verzeichnis mit `npm_config_offline=true` installiert und anhand SHA-256 versiegelt. Außerdem werden die publizierten Images als separate ARM64-/AMD64-Docker-TARs gesichert und ohne Netzwerkverbindung getestet. Das `latest`-Tag wird erst nach erfolgreichem Abschluss aller Release-Jobs befördert.

Für Archivierung und Wiederherstellung siehe [Offline-Releases](OFFLINE_RELEASES.md). Ein normales `git archive` enthält weiterhin **keine** großen KI-Dateien oder npm-Cache; diese sind ausschließlich im Offline-Artefakt enthalten.

## Docker-Image-Größen und Build-Nachvollziehbarkeit

Der `docker`-Job protokolliert nach dem Push die Größe der komprimierten
Registry-Layer für AMD64 und ARM64 getrennt. Er liest den exakten Index-Digest
aus dem Build-Schritt und vergleicht ihn mit dem letzten veröffentlichten
GitHub-Release (nicht mit einem Draft oder einem unkontrolliert wechselnden
`latest`-Tag). Der Report steht in der GitHub-Actions-Job-Zusammenfassung und im
Log. Er enthält die Bytewerte, absolute und prozentuale Differenzen,
Architektur-, Layer- und Index-Digests, nach Möglichkeit die Docker-History,
Node-Version sowie die tatsächlich in der Provenance erfassten Node-Basis-Digests.
Der Report summiert zudem die komprimierten Bytes neuer Layer-Digests je
Architektur, ohne doppelte Digests. Dieser Wert schätzt das Update-Downloadvolumen
bei vorhandenen Layern des Vorgänger-Releases, nicht den tatsächlich gemessenen
Netzwerktransfer: Weitere lokale Layer können es verringern, fehlende Layer
erhöhen. Ein gleich großes Image kann deshalb einen fast vollständigen Pull
erfordern. Einzelne Fortschrittsanzeigen beim `docker pull` beziehen sich auf
Layer, nicht notwendigerweise auf das vollständige Image.
Index, Config und Attestierungs-Manifeste werden getrennt von den Runtime-Layern
angegeben; fehlende Metadaten werden als unbekannt ausgewiesen. Eine Größenänderung (Zunahme oder Abnahme) von
mindestens 10 MB oder 10 % je Architektur ist ein Hinweis zur Prüfung, kein
hartes Größenlimit. Nicht erreichbare historische Manifeste verhindern die
Veröffentlichung nicht; auch ein fehlgeschlagener Größenreport ersetzt oder
überspringt keine verpflichtende Laufzeit- oder Offline-Prüfung.

Die bereits für die Laufzeitprüfung gezogenen Images liefern zusätzlich Node-
und npm-Versionen, die tatsächlich installierten Produktions- und Debian-Pakete
sowie ausgewählte Dateisystemgrößen (KiB; verschachtelte Pfade nicht addieren).
`docker-offline` protokolliert die Größe der erzeugten TAR.GZ-Dateien in Bytes.
Diese drei Größenarten sind nicht austauschbar:

- Registry: Summe der Layer-Deskriptoren einer Architektur; komprimierte Bytes,
  ohne Index, Config oder Attestierungen. Lokal vorhandene Layer können Downloads
  verkleinern; bei mehreren Architekturen werden gemeinsame Blobs nicht mehrfach
  gespeichert. Eine Attestierung mit `unknown/unknown` ist kein drittes Runtime-Image.
- Lokales Image: von Docker gemeldete Image-Größe; nicht automatisch der zusätzliche
  physische Speicherplatz des Image-Stores. `du` misst Dateisystembelegung und
  bildet weder komprimierte Layer noch durch spätere Layer verdeckte Dateien ab.
- Offline-TAR.GZ: exportiertes und erneut komprimiertes Image inklusive
  Archiv-/Manifestmetadaten. Das Offline-Installations-ZIP ist ein anderes
  Artefakt und enthält bewusst auch den plattformübergreifenden npm-Tarball-Cache.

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

Der Produktions-Build bleibt auf Debian Bookworm Slim und verwendet die
plattformgerechten optionalen Sharp-/libvips-Pakete. Keine Entfernung der
Backup-Werkzeuge, der KI-Modelle, Lizenzinformationen oder von nativen Laufzeit-
Abhängigkeiten allein aus Größengründen. `npm ci --omit=dev --ignore-scripts`
verwendet einen temporären Cache, der im selben Layer vollständig entfernt wird.
Dokumentation und Release-Ausgaben sind zusätzlich aus dem Build-Kontext
ausgeschlossen; dies spart Kontextdaten, nicht automatisch Image-Bytes.

Die Versionsbindung des Lockfiles und der KI-Asset-Versionen sowie die
Provenance verbessern die Nachvollziehbarkeit. Der Release-Build zieht jedoch
bewusst die aktuelle Node-Basis des unterstützten Major-Tags (`pull: true`) und
installiert aktuelle Debian-Pakete. Auch Zeitstempel, Toolchain und nicht vollständig
per Hash gebundene WASM-Assets können sich ändern. Bitidentische Rebuilds alter
Tags sind daher nicht garantiert. Die tatsächlich publizierten Digests und
geprüften Offline-Archive sind die Referenz für eine identische Installation.
