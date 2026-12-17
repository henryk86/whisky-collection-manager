# Designsystem verwenden

## Änderungsstelle finden

| Änderung | Zuständig |
|---|---|
| Überschrift, Zurück-Navigation, Hilfeicon, Abschnittsaktionen | `public/js/ui/headers.js` + `public/styles/headers.css` |
| Standardbuttons, Fokus-, Lade- und Disabled-Zustände | `public/js/ui/buttons.js` + `public/styles/controls.css` |
| Eingaben, Labels, Validierungstext | `public/js/ui/fields.js` + `public/styles/controls.css` |
| Modalinhalt, Größen, Footer, Fokus/Scroll | `public/js/ui/modal-layout.js`, `modal.js`, `public/styles/modals.css` |
| Aufgaben-Toasts und schützende Fortschrittsmodals | `public/js/ui/notifications.js` (`startBackgroundOperation`, `startOperationStatus`), `public/templates/components/notifications.html` |
| Panel, Detailwerte, Empty State, Loading State, Trennlinie, Aktionen, Dateien | `public/js/ui/content.js` + `public/styles/content.css` |
| Farben, Größen, allgemeines Seitenlayout | `public/styles/tokens.css`, `layout.css` |
| Lager 2D/3D, Radar, Glencairn, Flight, Karte, Bildeditor | zugehörige Fachmodule und Fachstyles |

## Beispiele

```js
import { pageHeader, headingTitle, backNavigation, sectionHeader } from '../ui/headers.js';
import { panel, detailField } from '../ui/content.js';

const header = pageHeader({ title: t('navigation.analytics') });
// Benutzernamen und Abfüllungsnamen niemals mit automatisch angehängtem Punkt:
const bottlingHeader = pageHeader({ title: bottling.name, subtitle: bottling.subtitle, period: false });
const cardTitle = headingTitle({ title: bottling.name, subtitle: bottling.subtitle });
const details = panel({ content: detailField({ label: t('bottle.age'), value: ageText }) });
```

Optionale Zusatzbezeichnungen stehen innerhalb derselben Überschrift. Detailseiten und Sammlungskacheln verwenden dieselbe Untertitelkomponente. Detailseiten verwenden 65 % der Titelgröße; Sammlungskacheln setzen über `--ds-heading-subtitle-size` 15 px, mobil 13 px (`--ds-type-ui-md`). Der Untertitel bleibt auf Kacheln kleiner als der Haupttitel, aber größer als die Flaschendaten (einschließlich Mobilansicht).

Nur übersetzte Texte, **keine** Pfeilzeichen, an die Back-Navigation geben. Eine gemeinsame Komponente nicht ausschließlich für eine einzige Fachausnahme ausweiten; Fachgeometrie lokal belassen. Optionen nur ergänzen, wenn ein realer, testbarer Wiederverwendungsfall existiert.

## Verbindlicher Entwurfs- und Abnahmeprozess

**Der bestehende Anwendungsstand ist die Referenz.** Eine Vorschau wird aus den tatsächlichen Templates, Styles, Fonts, Übersetzungen und SVGs mit geeigneten Demo-Daten im Browser erzeugt. Bereitgestellte Originalfotos verwenden, nicht durch erfundene Flaschen oder KI-generierte UI-Bilder ersetzen. Entwürfe dürfen ausschließlich das zur Diskussion stehende Detail verändern; keine neue Kartengeometrie, Farbpalette oder zusätzliche Überschrift erfinden. Temporäre DOM-/CSS-Änderungen für Varianten sind zulässig, wenn sie nicht als implementierter Produktivcode ausgegeben werden. Ein Konzeptauftrag ist keine Freigabe zur dauerhaften Änderung.

Vor der Umsetzung die konkrete Zielkomponente und ihre Geschwister, Zustände und Layoutabhängigkeiten im DOM und in den berechneten Styles untersuchen. Nicht allein aus einem CSS-Selektor oder einem Screenshot auf die Ursache schließen. Nach der Umsetzung die wirklich gerenderte Oberfläche gegen die freigegebene Vorschau und den Ausgangsstand prüfen.

| Vertrag | Konkret zu prüfen |
|---|---|
| Gemeinsame Bedienelemente | Standardhöhe `--ds-control-height` (44 px) einschließlich Rahmen, Padding und Box-Sizing. Bei segmentierten Schaltern zählt der äußere Rahmen; dokumentierte kompakte/fachliche Varianten nicht global auf 44 px vergrößern. Zusammengehörige Bedienelemente auf derselben Achse messen, nicht nur ihre CSS-Werte vergleichen. |
| Abstände und Separatoren | Vorhandene Trennlinien, Tags und Reihenfolge erhalten. Bei symmetrischer Trennung den tatsächlichen Abstand zwischen sichtbarem Inhalt und Linie beidseitig messen; Margin, Padding, Container-Gap und Zeilenboxen gemeinsam berücksichtigen. Keine leeren Container oder Restabstände bei fehlendem Inhalt. |
| Farben und Text | Tatsächliche semantische Tokens, geerbte Textfarbe und beide Themes verwenden. Keine lokalen Ersatzfarben oder unbeauftragten Akzente. Keine neue Überschrift ohne zusätzlichen Informationswert. |
| Symbole | Dieselbe fachliche SVG-Quelle in allen Ansichten verwenden; Form, Proportionen und Bedeutung erhalten. Zeichenfläche, Pfadgrenzen einschließlich Strichstärke, Abschneiden und vertikale Ausrichtung im tatsächlichen 14-/16-px-Kontext prüfen. Vergrößerte Inspektion ergänzt die Ansicht in Originalgröße; keine neuen Symbole oder stilistischen Umgestaltungen als vermeintliche Geometriekorrektur. |
| Gemeinsame Fachinformationen | Detailansicht, Kachel- und Tabellenansichten für Abfüllungen/Flaschen sowie Import-/Bearbeitungszustände gemeinsam prüfen, soweit betroffen. Die Darstellung darf je nach Informationsdichte variieren, ihre Semantik und Icon-Sprache nicht. |
| Interaktionen | Native Checkboxen/Radios nach Maus- und Tastaturinteraktion prüfen: 18-px-Glyph, kein Maus-Fokusrahmen, genau ein kompakter `:focus-visible`-Ring am sichtbaren Control. Normale und Fortschrittsmodals müssen in beiden Themes dieselbe obere Akzentlinie besitzen. Kein unbeabsichtigter neuer Klickbereich oder Fokusverlust. Bildzoom, Links, Auswahl, Navigation, Tags und Tastaturbedienung bleiben funktionsfähig. Native Bedienelemente und Spezialgeometrie nicht durch globale Overrides beschädigen. |
| Responsive Layout | Mindestens 390/768/1024/1440 px für betroffene Layouts; bei engen Bedienelementen zusätzlich 320 px und relevante Breakpoints. Beide Themes und Sprachen, lange Texte, fehlende Bilder, leere und maximale Inhalte prüfen. Keine ungewollten Überlagerungen, horizontales Seiten-Scrolling oder erzwungene zusätzliche Zeilen. |

Die aktuellen Anzeigeverträge für Abfüllungsmerkmale, Tags, Glencairns und Sammlungskopf stehen im [Designsystem](DESIGNSYSTEM.md). Bei einer Änderung ausschließlich der SVG-Geometrie bleiben Farben, Tag-Stile und Layout unverändert. Bei einem Layout-Fix nicht gleichzeitig fachliche Symbolformen umgestalten.

## Reguläre Aktionen und kompakte Spezialcontrols

Reguläre Buttons werden mit `actionButton()` bzw. `splitActionButton()` in der Standardgröße gerendert. Das gilt auch für sekundäre Aktionen in Listen, Tabellen und Dialogen. Für bewusst kompakte beschriftete Aktionen wird `size: 'small'` direkt am gemeinsamen Renderer gesetzt; beschriftete Standardaktionen bleiben ohne Größenangabe bei 44 px. Reine Symbolbuttons verwenden ohne Größenangabe die Small-Variante (34 × 34 px). In einer gemischten Aktionsgruppe mit regulären 44-px-Buttons wird für die Symbolaktionen `size: 'default'` explizit gesetzt; Split-Buttons verwenden dieselbe Größenvariante für Hauptaktion und Toggle. Kompakte native Einzelauswahlfelder (Seitengrößenauswahl) verwenden `ds-field--small`. Die Größenwahl erfordert keine Änderung einer aktionsbezogenen Freigabeliste. Die bisherigen kompakten Navigations- und Regalfachaktionen bleiben unverändert. Keine fachlokalen Höhen-Overrides für Standardbuttons. Inline-Textaktionen wie der Filter-Reset behalten ihre eigene kompakte Darstellung. Zeilen dürfen responsiv umbrechen; lange Labels dürfen den Button höher als 44 px machen. Für native Links und Downloads `actionLink({href, ...})`, für Dateien und Fotos `fileAction({label, className, attributes})` verwenden. Der gemeinsame Datei-Button erhält den nativen, fokussierbaren Input; seine Beschriftung ist die sichtbare Aktivierungsfläche. Rahmen (1 px gestrichelt), Radius, Farben, Hover und Fokus liegen zentral in `.ds-file-action`; Fotoaufnahme, Fotoauswahl und Dokumentauswahl erhalten keine fachlokalen Oberflächenregeln. In Flascheneditoren sind die Dateien bis zum Speichern eine lokale Auswahl, auf der Detailseite erfolgt der Upload weiterhin direkt. `.bottle-photo-add-actions` verwendet bis 740 px zwei gleich breite Spalten; `.document-add` belegt eine Spaltenbreite (halbe verfügbare Breite abzüglich halbem Spaltenabstand). Die Kameraaktion bleibt beschriftet, Foto- und Dateiauswahl verwenden die gemeinsamen kurzen mobilen Labels. Diese Ausnahme von der allgemeinen mobilen Aktionsbreite gilt auch in der Schnellerfassung, in Formularen und bei Möbelfotos.

`responsive: true` reduziert explizit ausgewählte Aktionen bei maximal 740 px auf das Icon, `mobileLabel` ersetzt nur die sichtbare Beschriftung. Die volle Bezeichnung bleibt in `aria-label` und `title`; `iconOnly` und `size` behalten ihre Verträge. Diese Optionen nicht pauschal für Anlegeaktionen, beschriftete Aktionsgruppen oder Dialogfooter setzen. `exportActionGroup({id, label, accessibleLabel, actions, disabled})` rendert alternative Exportformate einmal; `bindExportGroups()` schließt per Escape, Fokuswechsel, Außenklick und Breakpointwechsel. Download-, Kopier- und Upload-SVGs zentral aus `action-icons.js` beziehen. Der Renderer kennzeichnet reguläre mobil beschriftete Icon-Text-Aktionen mit `ds-action--labelled`. Die gemeinsamen `.actions`- und `.ds-inline-actions`-Zeilen lassen diese Aktionen bis 740 px den freien Platz ihrer Flexzeile ausfüllen. Fachliche bereits bestehende umbrechende Aktionszeilen können denselben Layoutvertrag mit `data-ds-action-row` verwenden; keine pauschalen Breitenregeln auf alle Buttons anwenden. Einzelne Aktionen in Grid- oder Spaltenlayouts erhalten die volle verfügbare Zeile, ohne Eingabefelder oder Spezialsteuerungen zu verändern. Mit `.ds-action-stack-mobile` können bestehende Aktionszeilen (auch außerhalb eines Dialogfooters) explizit mobil untereinander angeordnet werden. Die Möbel-Mehrfachauswahl und weitere fachliche Formularaktionen verwenden diese Variante mit vollständigen Beschriftungen; die beiden Einstiegsknöpfe der Flight-Übersicht nutzen `ds-header-actions--equal-mobile`. Anlegeaktionen in Abschnittsköpfen nutzen `ds-heading-actions-stack-mobile` mit vollständigen Labels; kompakte Begleitaktionen bleiben neben dem Titel. Die Fotowerkzeuge nutzen auch für ihre beschrifteten Small-Aktionen den gemeinsamen Renderer und die zentralen Icons.

Flaschen- und Möbelfotos verwenden dieselbe Foto-Aktionsgruppe `renderPhotoActions()` mit kontextspezifischer Upload-Beschriftung und nativen Input-Attributen.

Die direkt gerenderten Spezialcontrols sind im Designsystem dokumentiert und durch `scripts/check-standard-buttons.js` (über `npm run check`) abgegrenzt. Das Skript prüft die Verwendung der gemeinsamen Button-Komponente in Templates, nicht die Auswahl ihrer Größenvariante. Neue direkt gerenderte Spezialcontrols erfordern eine fachliche Begründung und einen Geometrietest.

## Abschnittsnavigation

`sectionWorkspace()` rendert die gemeinsame Desktop- und Mobilnavigation. Hilfe und Einstellungen verwenden `activateSectionWorkspace()` zur Auswahl bereits gerenderter Panels (`data-section-panel`): aktive Navigation, `aria-current`, mobile Auswahl und Sichtbarkeit werden gemeinsam aktualisiert, ohne Formulare neu zu rendern. Analyse und Lager behalten ihre routenbasierte Navigation.

## Auswahlfelder

Einfache native Selects erhalten im DOM-Renderer nur in Browsern mit vollständiger Unterstützung für die bereits verwendete `base-select`-Variante ein natives `selectedcontent`-Element. Der Browser aktualisiert dieses selbst; der DOM-Abgleich darf seinen Inhalt nicht aus einem noch nicht eingebundenen Renderplan überschreiben. Ändert sich der Text der ausgewählten Option in-place, darf der Abgleich denselben nativen Index erneut setzen, um die Browserdarstellung zu aktualisieren. Beim Austausch der Optionsliste bleibt der native Trigger erhalten. Keine gespiegelten JS-Werte und keine zusätzlichen Fokusstopps. Die geschlossene Beschriftung wird mit Ellipse gekürzt, die Optionen im Picker bleiben vollständig lesbar. Die Beschriftung der gemeinsamen Checkbox-Auswahl wird in `core.css` begrenzt. Native Fallbacks und erzwungene Kontrastfarben bleiben erhalten. Die Sortierung der Sammlung erhält eine feste Vorzugsbreite (20 rem), unabhängig vom gewählten Eintrag. Auf Mobilgeräten (bis 767 px) belegen Sortierung und Ansichtsumschaltung jeweils eine eigene, volle Zeile. Die Ansichtsumschaltung besteht aus zwei gleich breiten Segmenten mit Icon und vollständigem Text (Kacheln/Tabelle); auch bei 320 px wird der Text nicht ausgeblendet. Auf dem Desktop stehen beide Steuerungen weiterhin nebeneinander, soweit der Platz reicht. Der native Picker bleibt an der Feldbreite verankert; nur auf sehr schmalen Displays dürfen lange Optionen umbrechen.

## Fotogalerien

Die gemeinsame Pointer-Sortierung verwendet auf Touch-Geräten den Ziehgriff. Die Schnellerfassung erlaubt bei mehreren sortierbaren Fotos zusätzlich die direkte Touch-Geste auf der Bildfläche (`data-photo-touch-drag`); nur diese Flächen und die Griffe unterbinden native Scrollgesten. Bei laufendem Upload bzw. Speichern bleiben die Sortiercontrols gesperrt. Die Schnellerfassung verwendet dieselben Fotokacheln und denselben Bildeditor wie die Flaschendetails; Bearbeiten und Löschen sind bei ausstehendem Upload, nicht bestätigtem Fotostand oder laufender Automatik des jeweiligen Fotos gesperrt. Der kompakte Foto-Löschbutton verwendet ohne natives Button-Padding dieselbe zentrierte SVG-Geometrie in gespeicherten, lokalen und Möbelfotogalerien.

## Numerische Eingabefelder

Zahlenfelder verwenden fachlich passende native `min`-/`max`- und `step`-Attribute, bei gemeinsamen Eingaben über `textInput()`. Negative Werte sind nur zulässig, wenn die Fachsemantik sie erlaubt (z. B. geografische Koordinaten oder Bildkorrekturen). Ungültige Eingaben bleiben zur Korrektur im Editor; weder Vorzeichen entfernen noch Werte stillschweigend auf die Grenze setzen. Direkte Formularspeicherung und Speichern über den Bearbeitungsschutz müssen dieselben nativen Einschränkungen prüfen. Die API validiert unabhängig vom Browser; bestehende Altbestände bleiben zugänglich.

## Bearbeitungsschutz

Neue Editoren mit lokalem Entwurf verwenden den gemeinsamen Bearbeitungsschutz. Standardformulare registrieren den ursprünglichen Formularzustand und den echten asynchronen Speicherhandler. Eigenständige Widgets registrieren einen Teilnehmer mit `isDirty()`, optional `pending()`, `save()` und `canSave()` sowie `discard()`. Eine Speicheraktion liefert `true` ausschließlich nach bestätigter Persistenz. Direkte und vom Dialog ausgelöste Speicherungen verwenden denselben Single-Flight-Vertrag. Modalentwürfe werden der konkreten Dialoginstanz über `registerEditor()` zugeordnet; programmatische Erfolgsschließungen bleiben von Benutzer-Dismissal getrennt. Prüfe insbesondere den vollständigen Entwurfserhalt bei Fehlern und bei verschachtelten Modals.

Standardbestätigungen werden von `createModal()` verwaltet: `confirm()` gibt die Benutzerentscheidung zurück und stellt den Elterndialog wieder her; `confirmAction()` verwendet denselben Dialograhmen und Text, den destruktiven Footer und den übergebenen asynchronen Persistenzhandler. Bei einem Fehler bleibt die Bestätigung geöffnet, Mehrfachauslösung wird verhindert, und ein verspäteter Erfolg darf keinen inzwischen geöffneten Dialog schließen. Fachlich mehrstufige Dialoge (z. B. Lagerbelegung) behalten ihre eigenen Inhalte.

## Vor einem UI-Commit

Vor der Umsetzung vergleichbare Funktionen in anderen Fachbereichen suchen und die vorhandene gemeinsame Komponente verwenden. Nicht allein Farben und Maße abgleichen, sondern den vollständigen Ablauf (Auslösung, Sperre, Fortschritt, Fehler, Abschluss, Fokus und mobile Bedienung). Bei Versicherungsreport, manuellem Backup und Backup-Profilaufträgen dasselbe minimierbare Fortschrittsmodal mit anschließendem gemeinsamen Aufgaben-Toast verwenden; die fachlichen Fortschrittswerte stammen aus dem jeweiligen Controller. Foto-Uploads verwenden weiterhin das nicht minimierbare Fortschrittsmodal. Neue Varianten nur für nachweislich unterschiedliche Anforderungen einführen und als gemeinsame Variante dokumentieren. Regressionstests prüfen die Wiederverwendung und die Zustandsübergänge.

`npm run check`, `npm test`, `npm run test:browser` und bei Layout `npm run test:visual` prüfen. Reale Browseraufnahmen des betroffenen Bereichs im endgültigen Stand ansehen, bei langen Seiten zusätzlich die vollständige Seite und bei Bedarf einen lesbaren Ausschnitt. Die Assertions müssen die beobachtete Abweichung messen; ein geometrisch gültiger Pfad kann dennoch visuell unverständlich sein. Optische Änderungen anhand des dynamischen PR-Berichts freigeben; keine Referenzbilder für die CI aktualisieren. Nicht gerenderte oder nicht geprüfte Ansichten ausdrücklich als offen benennen. Dokumentationswirkung prüfen: [Entwicklung](ENTWICKLUNG.md).

## Farb- und Theme-Regeln

Standardfarben für Buttons, Texte, Status, Panels, Formulare und Hinweise
werden in `public/styles/tokens.css` zentral definiert. Fachpaletten für
Flaschen/Whisky, Karte und Lager stehen in `palette-bottle.css`,
`palette-map.css` und `palette-warehouse.css`. Die Fachansichten verwenden
ausschließlich diese Variablen; ihre bisherigen Farbwerte bleiben erhalten.

Bei neuen Zuständen einen semantischen Token wählen und seine benötigten
Hell-/Dunkelwerte im jeweiligen Palette-Modul definieren. Niemals eine
Fallback-Hexfarbe in der Fachregel ergänzen. Die statische Prüfung
`node scripts/check-css-colors.js` läuft verbindlich über `npm run check`.
