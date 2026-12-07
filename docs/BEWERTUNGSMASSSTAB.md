# Bewertungsmaßstab für den WhiskyCollectionManager

Verbindlicher Maßstab für Reviews, insbesondere KI-gestützte; keine Bewertungshistorie.

## Bewertungsgegenstand und Ziel

- Einsatz: selbst gehostete private Sammlung, wenige vertraute Nutzer. Maßstab: [Fachanforderungen](ANFORDERUNGEN.md), [Architektur](ARCHITEKTUR.md), Bedien-, Sicherheits- und Betriebsverträge. Keine Abzüge für fehlende Mandantenfähigkeit, horizontale Skalierung oder SaaS-Infrastruktur.
- Vor Review: Commit/Archiv, Version, Umfang und verfügbare Evidenz feststellen. Hauptrepository und separate Erweiterungen getrennt bewerten; Importvertrag gehört zum Hauptprojekt, reale Integration nur bei tatsächlichem Test nachgewiesen.

## Feste Kriterien und Gewichte

| Kriterium | Gewicht | Maßstab im vorgesehenen Einsatz |
|---|---:|---|
| Funktionsumfang | 10 % | Vollständigkeit und Nutzen der vorgesehenen Sammlungs-, Verkostungs-, Lager-, Analyse- und Datenaustauschfunktionen; keine Belohnung für bloße Feature-Anzahl |
| Fachliches Datenmodell | 8 % | Saubere Trennung der Datenebenen, eindeutige Semantik, Vermeidung redundanter Daten, konsistente Fachregeln |
| Backend-Architektur | 8 % | Zuständigkeiten von Routen, Services, Domain und Speicherung, klarer API-Vertrag, kontrollierte Seiteneffekte |
| Frontend-Architektur | 8 % | Trennung von View, ViewModel, Controller und Ressourcenzustand, konsistente Wiederverwendung vorhandener Komponenten, korrekte Lebenszyklen |
| Datenintegrität und Persistenz | 14 % | Dauerhafte Speicherung, Wiederherstellung, Migration, Konfliktschutz, Backup/Restore, korrekte Teilupdates und Schutz vor Datenverlust |
| Automatisierte Qualitätssicherung | 12 % | Wirksame Verhaltens- und Regressionstests, relevante Negativfälle, Browser- und Plattformabdeckung, Pflichtchecks und reproduzierbare Nachweise |
| Design und Bedienbarkeit | 10 % | Einhaltung des vorhandenen Designs, verständliche Bedienung, Konsistenz über Ansichten, beide Themes/Sprachen, mobile Nutzung und Barrierefreiheit |
| Performance | 8 % | Tatsächlich benötigte Ressourcen, Lade- und Cacheverträge, Fotoverarbeitung, repräsentative Bestandsgrößen und Zielhardware |
| Sicherheit | 8 % | Zugriffsschutz und sichere Standardkonfiguration im vorgesehenen Betrieb, Vertrauensgrenzen, robuste Validierung und Schutz sensibler Daten |
| Wartbarkeit | 6 % | Verständliche Module und Fachverträge, aussagekräftige Typisierung, beherrschbare Kopplung, Aufwand für sichere Änderungen |
| Dokumentation | 4 % | Korrektheit, Verständlichkeit, Aktualität und Übereinstimmung von Sprachfassungen, Fach- und API-Dokumentation |
| Release und Deployment | 4 % | Reproduzierbare Installation und Artefakte, Plattformen, Aktualisierung, Release-Automatisierung und abgesicherte Freigaben |

Gewichte: fest, Summe 100 %. Codeumfang, Test-/Feature-Anzahl und Architekturwahl (z. B. JSON statt Datenbank) sind keine Qualitätsnachweise.

## Einheitliche Skala

Die Teilnoten sind ganzzahlige qualitative Bewertungen von 0 bis 10. Die folgenden Anker sind verbindlich; Zwischenwerte müssen nachvollziehbar eingeordnet werden.

| Note | Bedeutung |
|---:|---|
| 0 | Der relevante Vertrag ist nachweislich nicht erfüllt bzw. die notwendige Funktion fehlt vollständig. |
| 2 | Erhebliche nachgewiesene Mängel machen den vorgesehenen Einsatz in diesem Bereich unzuverlässig. |
| 4 | Grundfunktion vorhanden, aber wesentliche konkrete Schwächen oder unzureichende Absicherung. |
| 6 | Für typische Fälle geeignet; relevante bekannte Einschränkungen oder erhebliche Nachweislücken. |
| 8 | Verträge weitgehend erfüllt und durch aussagekräftige Prüfungen gestützt; begrenzte verbleibende Risiken. |
| 10 | Sehr hohe Erfüllung der vorgesehenen Verträge, umfassend und repräsentativ nachgewiesen; keine wesentlichen offenen Mängel im bewerteten Bereich. Kein Versprechen absoluter Fehlerfreiheit. |

Fehlende Evidenz: **nicht bewertet**, keine erfundene Note. Relevante Nachweislücken begrenzen hohe Noten, sind aber keine nachgewiesenen Defekte.

Gesamtnote: Summe aus Teilnote × Gewicht / 100, auf eine Nachkommastelle gerundet. Nur bei Bewertung aller Kriterien; sonst gewichteten Prüfumfang und bewertete Kriterien nennen.

## Evidenz und Befunde

Jede Teilnote benötigt eine kurze Begründung und die relevanten Nachweise. Folgende Arten sind auseinanderzuhalten:

- **Quellbefund:** Konkrete Implementierung oder dokumentierter Vertrag, belegt durch Datei/Funktion und nachvollziehbare Auswirkung. Ein vorhandener Test oder Workflow belegt zunächst nur dessen Existenz.
- **Ausgeführte Prüfung:** Befehl, Quellstand, Umgebung und Ergebnis. Ein zuvor grüner CI-Lauf gilt nur für die dort geprüfte Revision. Ein gezielter Unit-Test ist kein vollständiger Browser- oder Hardwaretest.
- **Beobachteter Defekt:** Reproduzierbares Fehlverhalten oder eindeutig nachgewiesener Vertragsbruch, einschließlich Auswirkung und betroffener Bedingungen.
- **Offenes Risiko/Nachweislücke:** Plausible Schwäche oder fehlender Test, deren tatsächliche Auswirkung noch nicht gesichert ist. Unsicherheit ausdrücklich benennen.

Jede Teilnote braucht Begründung und Quellenbezug. Fehlende Praxis-/Ausführungsnachweise kennzeichnen. Keine veralteten Testzahlen, Schätzwerte als Messung, Testcode-Anteil als Coverage oder Typprüfung als vollständige Typsicherheit ausgeben. [Testgrenzen](TESTSTRATEGIE.md), [offene Prüfungen](TECHNISCHE_SCHULDEN.md).

Freigabeblocker (Datenverlust, unzulässiger Zugriff, defekter Restore, fehlgeschlagener Pflichtcheck) unabhängig von Gesamtnote ausweisen. Risiken nach Auswirkung und Wahrscheinlichkeit priorisieren.

## Vergleich mit früheren Ständen

1. Vergleichsstand und aktuelle Revision benennen. Prüfen, ob beide mit demselben Kriterienkatalog, Gewichten, Einsatzbereich und einem ausreichend vergleichbaren Nachweisumfang untersucht wurden.
2. Änderungen anhand des Diffs und der jeweiligen Prüfergebnisse zuordnen. Je Kriterium bisherigen und aktuellen Befund, Teilnote und Änderung begründen; unveränderte Einschränkungen nicht als neu entstandene Regression darstellen.
3. Unterscheiden zwischen tatsächlicher Verbesserung/Verschlechterung und neu gewonnenen Erkenntnissen über einen bereits vorhandenen Zustand. Eine neue Erkenntnis darf eine frühere Note korrigieren, ist aber keine nachträglich erfundene technische Regression.
4. Kein globaler Punktabzug für die Zahl vorheriger Korrekturschleifen. Der Entwicklungsprozess kann gesondert kritisiert werden; die Produktnote basiert auf dem finalen Quellstand. Dieselbe konkrete Schwäche nicht pauschal in mehreren Kriterien mehrfach abwerten.
5. Frühere Bewertungen ohne vergleichbaren Maßstab als nicht vergleichbar kennzeichnen; falls der damalige Quellstand verfügbar ist, ihn nach diesem Maßstab neu bewerten. Keine frühere Teilnote rekonstruieren, nur um einen gewünschten Trend zu erzeugen. Eine begründete Verschlechterung nicht aus Rücksicht auf frühere hohe Bewertungen verschweigen.

## Mindestinhalt eines Reviews

Basis, Version, Umfang, Prüfgrenzen; gewichtete Teilnoten mit konkreter Begründung und ggf. Vergleichsnote; bestätigte Stärken, Defekte, Risiken, priorisierte Maßnahmen (Vertrag, Nutzen, Behebungsnachweis). Nicht ausgeführte Prüfungen und Annahmen offenlegen. Kein Änderungsauftrag für Code, Design oder Release-Metadaten.
