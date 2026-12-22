# Langzeitgedächtnis (MEMORY) – ejsPDF

Dieses Dokument speichert alle verbindlichen Produktentscheidungen, Spezifikationen und den Projektstatus, damit jeder KI-Agent sofort exakt im Bilde ist.

---

## 1. Projektziel & Grundprinzipien
- **Name:** `ejsPDF`
- **Verbindliche Spezifikation:** Siehe [`SPEC.md`](../SPEC.md) und die Vorlagen im Ordner [`Beispiele/`](../Beispiele/).
- **Plattformen:** macOS (`.app` / `.dmg`) und Windows (`.exe` / Portable) ohne Zusatzinstallationen (kein Python/Webserver).
- **Tech-Stack:** Electron + React + TypeScript + Vite + Tailwind CSS.
  - PDF-Manipulation / Stempel / Bookmarks: `pdf-lib`
  - PDF-Vorschau / Rendering für Review & KI: `pdfjs-dist` (offline gebündelter Worker)
  - Deckblatt-PDF-Erzeugung: Electron `webContents.printToPDF()` aus HTML/CSS-Vorlage (`coverSheetHtml.ts`, `coverSheetPdfService.ts`)
  - Excel-Export (`.xlsx`): `exceljs` (`excelExportService.ts`)
  - HEIC-Konvertierung: `heic-convert` (in `mediaService.ts` mit In-Memory-Cache integriert)
  - Gemini-Standardmodell: `gemini-3.5-flash-lite` (inkl. automatischer Migration älterer Defaults in `settingsStore.ts`), `aiTestService.ts`-Ranking (ohne `omni`/`-image`/`preview`-Modelle), `net.fetch`, `responseSchema` Constrained Decoding, `thinkingLevel: 'minimal'` / `thinkingBudget: 0` (inkl. generischem 400-Stepdown), lokaler PDF-Textextraktion über `pdfjs-dist`, Multi-Beleg-Sammelprompt und deterministischem Offline-Fallback-Parser (`localReceiptParser.ts`) bei 503/429/Timeout.
  - **Belegfelder & Datumsauswahl:** Das frühere Feld „Warengruppe“ (`categoryTag`) wurde vollständig entfernt — es zählt allein der **Verwendungszweck** (`purpose`); bestehende `.abrechnung_meta.json`-Dateien werden beim Scan automatisch bereinigt. Das Belegdatum nutzt eine moderne segmentierte `DatePicker`-Komponente (`TT.MM.JJJJ`) mit interaktivem Kalender-Popover ab heutigem Tag.
- **Branding & Sicherheit:** Eingebettetes EJS-Logo (`src/assets/ejs-logo.png`, abgerundetes 1024×1024 Squircle-App-Icon `build/icon.png` + echtes Multi-Resolution `build/icon.ico` 16–256 px für Windows/NSIS über `scripts/generate-icon.py`, enges Splash-Logo `build/logo-tight.png`), App-Name `ejsPDF` (`app.setName`, About-Panel, deutsches macOS-Menü; auf Windows moderne `titleBarOverlay`-Titelleiste mit Dark-/Light-Sync ohne altmodische Menüleiste), dezente Versionsanzeige (nur unten im Dashboard & in *Einstellungen → App-Version & Updates*, ab `v0.3.0` im Einsatz) sowie expliziter Content-Security-Policy-Header in `electron/main.ts`.
- **Windows-Auto-Update & Release-Artifacts:** Windows nutzt `electron-updater` gegen GitHub Releases (`St3ckd0ze/ejsPDF`, `.github/workflows/release.yml` auf `v*`-Tags), wenn per `ejsPDF-Setup.exe` (NSIS) installiert. Dateinamen der Installer lauten neutral `ejsPDF-Setup.exe` (NSIS), `ejsPDF.exe` (Portable) und `ejsPDF-mac-<arch>.dmg/.zip`. Auf macOS und Portable prüft „Updates suchen“ über die GitHub Releases API und öffnet den Download-Link.
- **Vollständiges Abrechnungs-Undo & Rotations-Stabilität:** Fertige Exporte werden in `_Fertige_Abrechnungen/.abrechnungen_history.json` (`billingHistoryService.ts`) protokolliert, sodass komplette BAAB-/BAVO-/Quittungs-Läufe mit einem Klick wieder rückgängig gemacht werden können (löscht PDF/Excel, entfernt `erledigt_`-Präfixe, setzt Belegstatus & Quittungs-Metadaten zurück). Gedrehte PDF-Seiten und Bilder werden beim Export physisch aufrecht (`0°`) eingebettet, sodass Stempel und Abdeckfelder niemals seitlich erscheinen; Änderungen am Dateiinhalt (neuer SHA-256) invalidieren veraltete Seitenrotationen und den Renderer-Cache automatisch.
- **Git-Workflow:** Jede fertiggestellte Version / jeder Feature-Block wird sauber per Commit & `git push origin main` auf GitHub gesichert (`Beispiele/` ist über `.gitignore` ausgeschlossen).
- **Arbeitsweise auf Nextcloud, Kostenstellen-Registry & dynamische Kategorien:** Daten liegen in einem lokal synchronisierten Nextcloud-Ordner (`/Abrechnung`). Top-Level-Kategorien (Standard: `Freizeiten/`, `Projekte/`, `Seminare/`) werden dynamisch gescannt und lassen sich direkt in der App erstellen bzw. (sofern leer) entfernen. Eine versteckte Datei `<rootDir>/.kostenstellen.json` (`costCenterRegistryService.ts`) pflegt zentral alle Projekte/Freizeiten mit Kostenstelle & Jahr — bei frischem Start leer (keine fest hinterlegten Seed-Vorlagen mehr), automatisch aus echten Projektordnern oder manuellen Einträgen fortgeführt, per `.normalize('NFC')` gegen macOS NFD/NFC-Dubletten abgesichert — und lässt sich unter **Kostenstellen** direkt bearbeiten & als CSV exportieren. Neben `BAAB/` und optional `BAVO/` wird automatisch der Ordner `Andere Ausgaben/` (`bucket: 'OTHER'`) pro Jahr angelegt (ältere lose Dateien werden weiterhin mitgelesen). Keine SQLite-Datenbank im Nextcloud-Ordner; stattdessen pro Jahresordner eine atomar geschriebene `.abrechnung_meta.json` (inkl. SHA-256-Dateihash, Barvorschuss-Budget `bavoAdvanceAmount` und Quittungs-Historie). Sowohl der Ausgabeordner (`_Fertige_Abrechnungen/`) als auch der App-Papierkorb (`_Papierkorb/`) werden beim Scannen strikt ignoriert.

---

## 2. Kostenstellen & bekannte Nummern (2026 & 2027)
- **Ordner-Konvention (Jahresordner bevorzugt + Bestandsschutz):** Da Kostenstellen jährlich wechseln, legen neue Projekte/Jahre die Struktur `<Kategorie>/<Projektname>/<Jahr> - <Kostenstelle>/BAAB` an (z. B. `Mottocamping/2026 - 11706002`). Bestehende Ordner mit Kostenstelle am Projektordnernamen (`\s+(\d+)\s*$`) oder `2027 11707005` werden beim Scannen weiterhin vollständig erkannt. Beim Ändern einer Jahres-Kostenstelle in den Details wird der Jahresordner direkt umbenannt (`<Jahr> - <Kostenstelle>`).
- **Hinterlegte Presets (`src/data/costCenterPresets.ts`, aus `Beispiele/Kostenstellen 26 & 27.png`):**
  - `11706001` / `11707001`: Kinderpfingstfreizeit (`Freizeiten`)
  - `11706002` / `11707002`: Mottocamping (`Freizeiten`)
  - `11706003` / `11707003`: Schweden (`Freizeiten`)
  - `11706004` / `11707004`: Kindersommer Schlebusch (`Freizeiten`)
  - `11706005` / `11707005`: Segeln (`Freizeiten`)
  - `11706006` / `11707006`: Feriensommer Alkenrath (`Freizeiten`)
  - `11706007` / `11707007`: ejs-Seminare Jugend Schlebusch (`Seminare`)
  - `11706008` / `11707008`: Osterferienfreizeit (`Freizeiten`)

---

## 3. Die drei Abrechnungsmodi & Deckblatt-Vorlage
1. **BAAB – Barabrechnung (projektübergreifend):** Sammelt alle offenen Belege aus allen `BAAB/`-Ordnern. Detailliertes Deckblatt nach `Barauslagen_Herbst_ Korb.xlsx`.
2. **BAVO – Barvorschuss (projektspezifisch):** Alle offenen Belege aus `BAVO/` eines Projekts/Jahres. Detailliertes Deckblatt nach `Barauslagen_Herbst_ Korb.xlsx`.
3. **Quittung – Gesamtabrechnung (projektspezifisch):** Alle Belege eines Projekts/Jahres (`BAAB/` + `BAVO/` + lose Rechnungen im Jahresordner). Einfaches Deckblatt (nur reine Positionstabelle + Summe, ohne persönliche Daten, Adresse, Bankdaten, Unterschrift). Stempeldruck auf Einzelbelege über Einstellungen steuerbar (Standard: an).

### Fixierte Deckblatt-Konstanten (Nutzerentscheidung)
- **Kirchengemeinde (Zeile 1):** bleibt fest `Leverkusen-Schlebusch`
- **Ort (Fußbereich „Ort, Datum:“):** bleibt fest `Leverkusen`
- Profilfelder in den Einstellungen: Vor-/Nachname (`Empfänger/in`), Anschrift, IBAN, BIC, Unterschrift-PNG (transparenter Hintergrund).

---

## 4. Zusätzliches PDF-Werkzeug & Papierkorb
- Neben Dashboard, BAAB-Übersicht und Einstellungen bleibt der generische PDF-Zusammenführer als eigener Menüpunkt **„PDF-Werkzeug“** in der Seitenleiste erhalten:
  - Dokument-Ansicht und **Seiten-Modus (Frei sortieren)** zum Drag-&-Drop-Sortieren einzelner Seiten über mehrere PDFs hinweg (`mergeFlatPagesToPdf`)
  - **Leerseiten erkennen & abwählen** (`detectBlankPagesInPdf`)
  - **Seiten einzeln speichern (Split)** (`extractIndividualPagesAsPdfs` + `ejs:save-split-pdfs`)
- Gelöschte Belege landen im App-internen **Papierkorb** (`<rootDir>/_Papierkorb/` + `.trash_index.json`) und können über den Menüpunkt **„Papierkorb“** inkl. `.abrechnung_meta.json` wiederhergestellt oder endgültig geleert werden.

---

## 5. Wichtige Erkenntnisse aus den Beispiel-PDFs (`Beispiele/`)
- In `2026_Herbst_Gesamtrechnung.pdf` steht bei mehrseitigen Rechnungen (z. B. METRO) das Datum auf Seite 1, der Gesamtbetrag (`668,79 €`) aber erst auf Seite 3, und es kommen leere Scan-Rückseiten vor (Seite 6).
- Konsequenz: Cloud-KI muss mehrseitige PDFs vollständig auswerten, und im Review-Screen bleibt die Einzelseiten-Abwahl/Drehung erhalten.
- **Originalgröße statt Aufblähen (`pageScaleMode: 'receipt'`):** Kleinformatige PDF-Seiten und schmale Kassenbon-Fotos (Standardbreite max. `250pt`) werden standardmäßig wie aufgeklebt oben links auf eine weiße DIN-A4-Seite (`595.28 × 841.89 pt`) gesetzt; im Split-View-Review kann pro Beleg auf `fit-a4` (`Auf A4 füllen`) umgeschaltet sowie von `50%` bis `250%` gezoomt werden.
- Der Kostenstellen-Stempelkasten (weißer Hintergrund, nur Kostenstelle + Unterschrift-PNG, keine Belegnummer) wird beim Export **nur auf Seite 1** jeder einzelnen Rechnung an der im Review per Drag & Drop gewählten Position (Standard: oben rechts) aufgedruckt, lässt sich über `StampPosition.scale` (0.6×–2.0×) skalieren und pro Beleg ein-/ausblenden (`stampEnabled`). Über **Abdeckfelder (`CoverBox`)** lassen sich unerwünschte Stellen (z. B. fremde Unterschriften) auf jeder Seite weiß oder im per **Colorpicker / Pipette** aufgenommenen Papierton überdecken (vor dem Stempel gezeichnet).
- **Dateinamen-Konvention & Bestätigung (`ExportConfirmModal`):** Vor der Erstellung öffnet sich ein Bestätigungsdialog mit editierbarem Vorschlag: `<Jahr>_fertige_Abrechnung_<Freizeitname>` für **Quittung** & **BAVO** bzw. `<DatumFrühesterBon>-<DatumSpätesterBon>_Barabrechnung` für **BAAB**. Bei nur **1 Beleg** bietet eine Checkbox das Weglassen des Übersichts-Deckblatts (`skipCoverSheet`, bei Quittungen standardmäßig aktiv).
