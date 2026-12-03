# Bewertungsmaßstab für den WhiskyCollectionManager

Dieser Leitfaden definiert eine reproduzierbare qualitative Projektbewertung. Er enthält weder eine Bewertung des aktuellen Releases noch eine Bewertungshistorie. Einzelne Reviews und ihre Nachweise werden außerhalb der laufenden Fachdokumentation festgehalten. Der Leitfaden gilt insbesondere für KI-gestützte Reviews.

## Bewertungsgegenstand und Ziel

WCM ist eine lokal bzw. selbst gehostete Sammlungsverwaltung für private Whisky-Sammlungen und wenige vertraute Nutzer. Maßgeblich sind der tatsächlich vorgesehene Einsatz, die [Fachanforderungen](ANFORDERUNGEN.md), die [Architektur](ARCHITEKTUR.md) und die dokumentierten Bedien-, Sicherheits- und Betriebsverträge. Nicht gefordert sind ein öffentlicher Mehrmandantendienst, horizontale Skalierung oder die Infrastruktur eines kommerziellen SaaS-Produkts. Das Fehlen solcher Fähigkeiten ist deshalb kein Abzug. Eine Schwäche innerhalb des vorgesehenen Einsatzes bleibt unabhängig davon relevant.

Vor einer Bewertung den genauen Quellstand (Commit bzw. bereitgestelltes Archiv), die Version, den Umfang des Reviews und die verfügbare Evidenz feststellen. Hauptrepository und separat gepflegte Erweiterungen getrennt bewerten; eine Gesamtbewertung des Hauptprojekts nicht stillschweigend mit Bewertungen der Erweiterungen vermischen. Der Importvertrag des Hauptprojekts gehört zu dessen Bewertung. Eine reale Integration mit den Erweiterungen ist nur dann nachgewiesen, wenn sie tatsächlich geprüft wurde.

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

Die Gewichte ergeben 100 %. Sie werden nicht pro Review oder nach einer gewünschten Gesamtnote verändert. Dateizahl, Codezeilen, Testzahl, Architekturentscheidungen oder Zahl der Funktionen sind beschreibende Kennzahlen und für sich allein keine Qualitätsnote. Beispielsweise ist JSON-Persistenz im vorgesehenen Einsatz weder automatisch minderwertig noch automatisch zuverlässig; entscheidend sind ihre nachgewiesenen Eigenschaften.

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

Ohne hinreichend aussagekräftige Evidenz steht **nicht bewertet**, nicht 0 oder eine erfundene Durchschnittsnote. Fehlende Nachweise können eine hohe Bewertung begrenzen, wenn sie für den vorgesehenen Einsatz wesentlich sind. Sie dürfen jedoch nicht als nachgewiesene Defekte ausgegeben werden. Ein nicht lokal ausführbarer Test allein belegt keine Verschlechterung des Produktes.

Die Gesamtnote ist die gewichtete Summe der Teilnoten (jeweils Note mal Gewicht geteilt durch 100), gerundet auf eine Nachkommastelle. Eine reguläre Gesamtnote setzt eine begründete Bewertung aller Kriterien voraus. Bei unvollständigem Review stattdessen den gewichteten Prüfumfang und die bewerteten Kriterien nennen; keine scheinpräzise Gesamtnote aus unbekannten Bereichen berechnen.

## Evidenz und Befunde

Jede Teilnote benötigt eine kurze Begründung und die relevanten Nachweise. Folgende Arten sind auseinanderzuhalten:

- **Quellbefund:** Konkrete Implementierung oder dokumentierter Vertrag, belegt durch Datei/Funktion und nachvollziehbare Auswirkung. Ein vorhandener Test oder Workflow belegt zunächst nur dessen Existenz.
- **Ausgeführte Prüfung:** Befehl, Quellstand, Umgebung und Ergebnis. Ein zuvor grüner CI-Lauf gilt nur für die dort geprüfte Revision. Ein gezielter Unit-Test ist kein vollständiger Browser- oder Hardwaretest.
- **Beobachteter Defekt:** Reproduzierbares Fehlverhalten oder eindeutig nachgewiesener Vertragsbruch, einschließlich Auswirkung und betroffener Bedingungen.
- **Offenes Risiko/Nachweislücke:** Plausible Schwäche oder fehlender Test, deren tatsächliche Auswirkung noch nicht gesichert ist. Unsicherheit ausdrücklich benennen.

Eine Teilnote ohne Quellenbezug und Begründung ist unzulässig. Bei Bewertungen aufgrund der Quellprüfung allein kenntlich machen, welche Ausführungs- oder Praxisnachweise fehlen. Keine veralteten Testzahlen oder geschätzten Ladezeiten als Messung ausgeben. Ein hoher Testcode-Anteil ist keine Aussage über Coverage; eine erfolgreiche Typprüfung ist nicht mit vollständiger Typsicherheit gleichzusetzen. Die bestehenden Grenzen von Tests sind in der [Teststrategie](TESTSTRATEGIE.md) und [offenen technischen Prüfungen](TECHNISCHE_SCHULDEN.md) dokumentiert.

Bewertung und Freigabe sind getrennte Entscheidungen. Ein ungelöster, für den vorgesehenen Betrieb kritischer Fehler (z. B. Datenverlust, unzulässiger Zugriff, nicht funktionsfähige Wiederherstellung oder fehlgeschlagener erforderlicher Release-Check) muss unabhängig von einer hohen Gesamtnote als konkreter Freigabeblocker ausgewiesen werden. Festgestellte Risiken nach Auswirkung und Wahrscheinlichkeit einordnen, nicht nur nach der Punktzahl.

## Vergleich mit früheren Ständen

1. Vergleichsstand und aktuelle Revision benennen. Prüfen, ob beide mit demselben Kriterienkatalog, Gewichten, Einsatzbereich und einem ausreichend vergleichbaren Nachweisumfang untersucht wurden.
2. Änderungen anhand des Diffs und der jeweiligen Prüfergebnisse zuordnen. Je Kriterium bisherigen und aktuellen Befund, Teilnote und Änderung begründen; unveränderte Einschränkungen nicht als neu entstandene Regression darstellen.
3. Unterscheiden zwischen tatsächlicher Verbesserung/Verschlechterung und neu gewonnenen Erkenntnissen über einen bereits vorhandenen Zustand. Eine neue Erkenntnis darf eine frühere Note korrigieren, ist aber keine nachträglich erfundene technische Regression.
4. Kein globaler Punktabzug für die Zahl vorheriger Korrekturschleifen. Der Entwicklungsprozess kann gesondert kritisiert werden; die Produktnote basiert auf dem finalen Quellstand. Dieselbe konkrete Schwäche nicht pauschal in mehreren Kriterien mehrfach abwerten.
5. Frühere Bewertungen ohne vergleichbaren Maßstab als nicht vergleichbar kennzeichnen; falls der damalige Quellstand verfügbar ist, ihn nach diesem Maßstab neu bewerten. Keine frühere Teilnote rekonstruieren, nur um einen gewünschten Trend zu erzeugen. Eine begründete Verschlechterung nicht aus Rücksicht auf frühere hohe Bewertungen verschweigen.

## Mindestinhalt eines Reviews

Ein Review nennt zuerst Basis, Version, Bewertungsumfang und Prüfgrenzen. Es enthält die Kriterien mit Gewichten, Teilnoten, konkreten Begründungen und gegebenenfalls vergleichbaren vorherigen Noten; anschließend die wichtigsten bestätigten Stärken, Defekte, offenen Risiken und priorisierten Maßnahmen. Für wichtige Maßnahmen sind betroffener Vertrag, Nutzen und geeigneter Nachweis der Behebung zu nennen. Nicht ausgeführte Prüfungen und Annahmen bleiben sichtbar. Ein reines Review ist kein Auftrag, Code, Design, Teststatus oder Release-Metadaten zu ändern.
