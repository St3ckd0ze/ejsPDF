# Roadmap – ejsPDF

## Vorarbeit: PDF-Grundgerüst & Repo (ABGESCHLOSSEN)
- [x] Git-Repository, privates GitHub-Repo (`St3ckd0ze/ejsPDF`) & KI-Gedächtnisstruktur
- [x] Cross-Platform Electron + React + TypeScript + Vite + Tailwind Setup
- [x] PDF-Merge (`pdf-lib`), Lightbox, Einzelseitenwahl, Rotation, DIN-A4-Bildeinbettung, Bookmarks

## Meilenstein 1: Fundament, Einstellungen, Nextcloud-Ordnerscanner, Dashboard & PDF-Werkzeug (ABGESCHLOSSEN)
- [x] Lokale App-Einstellungen (`settingsStore.ts` inkl. `safeStorage`-verschlüsseltem API-Key & Unterschrift-PNG)
- [x] Nextcloud-kompatible `.abrechnung_meta.json`-Persistenz (`metaStore.ts`, atomares Schreiben, SHA-256)
- [x] Nextcloud-Ordnerscanner & Dateimanager (`workspaceService.ts`, flexibles Kostenstellen-Parsing, Ignorieren von `_Fertige_Abrechnungen/`)
- [x] Kostenstellen-Presets 2026 & 2027 (`src/data/costCenterPresets.ts`)
- [x] Sidebar-Layout mit **Dashboard**, **Barabrechnungen (BAAB)**, **PDF-Werkzeug** und **Einstellungen**
- [x] Dashboard mit Status-Indikatoren (`BAAB`, `BAVO`, `Quittung`), Filtern und Modals zum Anlegen von Projekten & Jahren
- [x] Projekt-/Jahres-Detailansicht (Dateien hinzufügen/verschieben/umbenennen/löschen, Status manuell erledigen/zurücksetzen, Jahres-Kostenstelle bearbeiten)
- [x] KI-Verbindungstest in den Einstellungen (Gemini & OpenAI)
- [x] Unit-Tests für Scanner, Metadaten, Presets & Dateimanagement

## Meilenstein 2: Auswahl-Workflows (BAAB / BAVO / Quittung) & HEIC-Medienpipeline (ABGESCHLOSSEN)
- [x] `heic-convert` integrieren (`.HEIC` plattformübergreifend im Speicher für Vorschau & Export konvertieren)
- [x] Interaktive Beleg-Auswahl mit Checkboxen & Live-Summe in BAAB-Ansicht (`BaabOverviewView.tsx`)
- [x] Startpunkte *BAVO abrechnen* und *Quittung erstellen* in Projekt-Detailansicht & Dashboard
- [x] Vorladen bereits geprüfter Felder aus `.abrechnung_meta.json` für Quittungen (`BillingSessionView.tsx` + `updateReceiptsMeta`)
- [x] Beleg-Schnellvorschau (`ReceiptPreviewModal.tsx`) für PDF, JPG, PNG und `.HEIC`

## Meilenstein 3: Cloud-KI-Extraktion & interaktiver Review-Screen mit Drag&Drop-Stempel (ABGESCHLOSSEN)
- [x] Cloud-Vision-Adapter (Google Gemini & OpenAI) inkl. mehrseitiger PDF-Auswertung und Offline-Fallback (`aiExtractionService.ts`, `aiClientHelper.ts`)
- [x] Direkter KI-Batch-Scan in der BAAB-Ansicht für sofortige Live-Summe (`BaabOverviewView.tsx`)
- [x] Split-View Review- & Sortier-Screen (Drag & Drop, Einzelseiten-Abwahl/Drehung, editierbare Felder) (`BillingSessionView.tsx`)
- [x] Frei verschiebbarer Stempel-Kasten (Standard: oben rechts, weißer Hintergrund, Kostenstelle + Unterschrift-PNG) auf Seite 1 (`ReceiptCanvasPreview.tsx`)
- [x] Speichern der Review-Ergebnisse & Stempelpositionen in `.abrechnung_meta.json`

## Meilenstein 4: Deckblatt-Engine (PDF & `.xlsx`), Stempel-Merge & Nachbearbeitung (ABGESCHLOSSEN)
- [x] Exakter Deckblatt-Generator nach `Barauslagen_Herbst_ Korb.xlsx` (detailliert für BAAB/BAVO, kompakt für Quittung) via Electron `printToPDF` (`coverSheetHtml.ts`, `coverSheetPdfService.ts`)
- [x] Optionaler `.xlsx`-Export via `exceljs` inkl. `=SUM(...)`-Formel & Unterschrift-PNG (`excelExportService.ts`)
- [x] Erweiterung der Export-Engine um Deckblatt-Voranstellung, Lesezeichen und weißen Stempelkasten auf Seite 1 jeder Rechnung (`billingExportService.ts`)
- [x] Saubere Ausgabe in `_Fertige_Abrechnungen/` + automatisches optionales Umbenennen (`erledigt_<Datum>_<Originalname>`) + `.abrechnung_meta.json`-Update
- [x] Gemini-404-Auto-Fallback & Live-Modellauswahl in den Einstellungen (`aiTestService.ts`, `aiExtractionService.ts`)
- [x] Vollständige Unit-Test-Suite & Produktions-Build

## Meilenstein 5: Feinschliff, Papierkorb, Jahres-Kostenstellen & PDF-Profiwerkzeug (ABGESCHLOSSEN)
- [x] Jahresordner mit Kostenstelle (`<Jahr> - <Kostenstelle>`) bei Erstellung & Umbenennung bei KSt.-Änderung (`workspaceService.ts`, `CreateProjectModal.tsx`, `ProjectYearDetailView.tsx`)
- [x] Gemini-Timeout-Behebung: `net.fetch`, `thinkingConfig: { thinkingBudget: 0 }` (mit 400-Fallback), `maxOutputTokens: 512` & Renderer-Komprimierung ab 450 KB (`aiExtractionService.ts`, `aiClientHelper.ts`)
- [x] Split-View-Zoom bis 250% ohne Flex-Stauchung + breitere Vorschau-Spalte (`ReceiptCanvasPreview.tsx`, `BillingSessionView.tsx`)
- [x] Kleinformatige Bons unskaliert auf weißes DIN A4 „aufgeklebt“ (`pageScaleMode: 'receipt'` vs. `'fit-a4'`) inkl. Umschalter im Review (`billingExportService.ts`, `ReceiptCanvasPreview.tsx`)
- [x] Dark-Mode-Kontrast korrigiert (`brand.950` in `tailwind.config.js`)
- [x] App-interner Papierkorb (`_Papierkorb/`, `trashService.ts`, `TrashView.tsx`, Sidebar-Badge & Metadaten-Wiederherstellung)
- [x] Erweitertes PDF-Werkzeug: Seiten-Modus (Frei sortieren über PDFs hinweg), Leerseiten-Erkennung & Einzel-PDF-Split (`PdfToolView.tsx`, `pdfMerger.ts`, `pdfBlankDetector.ts`)
- [x] EJS-Logo eingebettet (`src/assets/ejs-logo.png`, `build/icon.png`), App-Name `ejsPDF` & deutsches Anwendungsmenü (`main.ts`, `Sidebar.tsx`, `package.json`)

## Meilenstein 6: Komfort-Workflows, Abdeckfelder, Kostenstellen-Registry & Finanz-Dashboard (ABGESCHLOSSEN)
- [x] Stempel pro Beleg per Klick lösbar / umschaltbar (`stampEnabled` in `.abrechnung_meta.json`)
- [x] Frei platzier-, skalier- und löschbare **Abdeckfelder (`CoverBox`)** inkl. Reinweiß, Colorpicker & Direkt-Pipette aus der Belegvorschau (`ReceiptCanvasPreview.tsx`, `billingExportService.ts`)
- [x] Ungespeicherte-Einstellungen-Schutz mit 3-Wege-Dialog (*Speichern* / *Verwerfen* / *Abbrechen*) und `Cmd/Ctrl+S` (`SettingsView.tsx`, `App.tsx`)
- [x] Dynamischer letzter Button im Split-View (*Speichern & Abrechnung generieren* bzw. Sprung zum offenen Beleg) (`BillingSessionView.tsx`)
- [x] Bestätigungsdialog vor PDF-Export mit neuer Dateinamen-Konvention (`<Jahr>_fertige_Abrechnung_<Freizeit>` / `<Min>-<Max>_Barabrechnung`) & optionalem Deckblatt-Entfall bei 1 Beleg (`ExportConfirmModal.tsx`, `billingFileName.ts`)
- [x] Versteckte `.kostenstellen.json` im Hauptordner + Menüpunkt **Kostenstellen** mit Auto-Sync, Filter, Bearbeitung & CSV-Export (`costCenterRegistryService.ts`, `CostCentersView.tsx`)
- [x] Ordner `Andere Ausgaben/` (`bucket: 'OTHER'`) neben `BAAB/` & `BAVO/` (`workspaceService.ts`, `ProjectYearDetailView.tsx`)
- [x] Erweitertes Dashboard: Jahressummen (**BAAB**, **BAVO**, **Andere Ausgaben**, **Gesamt**), Barvorschuss-Tracker (`BetragX / BetragY` + Restbetrag), direkter KI-Scan & Quittungs-Status inkl. Öffnen-Button (`DashboardView.tsx`)
- [x] Abgerundetes 1024×1024 Squircle-App-Icon für macOS & Windows (`scripts/generate-icon.py`, `build/icon.png`)
- [x] Git-Push-Regel in `AGENTS.md`, `Beispiele/` in `.gitignore` & vollständiger Push auf `origin/main`

## Meilenstein 7: Orientierungs-Fixes, Abrechnungs-Undo & Windows-Auto-Update (`v0.2.0`) (ABGESCHLOSSEN)
- [x] Fix für leeren Bildschirm bei „Projekt anlegen“ (Hook-Reihenfolge in `CreateProjectModal.tsx`), globaler `ErrorBoundary` & AST-Regressionstest (`reactHooksOrder.test.ts`)
- [x] Gedrehte PDFs & Bilder physisch aufrecht (`0°`) einbetten, damit Stempel & Abdeckfelder niemals seitlich sitzen (`billingExportService.ts`, `pdfMerger.ts`, `ReceiptCanvasPreview.tsx`)
- [x] Cache-Invalidierung (`sha256`/`mtimeMs` + `clearAllRenderCaches()` + automatisches Zurücksetzen veralteter `pageRotations` bei Dateiänderung in `workspaceService.ts`) nach PDF-Werkzeug-Bearbeitung
- [x] Vollständiges **Abrechnungs-Undo** über `.abrechnungen_history.json` (`billingHistoryService.ts`, `BillingHistoryCard.tsx`, Direkt-Undo im Export-Banner)
- [x] **Windows Auto-Updater** (`electron-updater` + `updaterService.ts` + GitHub Actions `.github/workflows/release.yml`), „Updates suchen“-Button in Sidebar & Einstellungen, dynamische Versionsnummer & neutrale Build-Namen (`ejsPDF-Setup.exe` / `ejsPDF.exe`)
- [x] **`v0.2.1` Hotfix:** `releaseType: "release"` für direkte GitHub-Veröffentlichung, Erhalt ungespeicherter Einstellungs-Felder bei Unterschrift-Upload inkl. `sessionStorage`-Zwischenspeicher (`SettingsView.tsx`), sowie Pfad-/Vorschau-Sync nach Export-Umbenennung (`erledigt_...` in `BillingSessionView.tsx` & `mediaService.ts`)
- [x] **`v0.2.2` UX-Verbesserungen:** Zentrierte Sidebar-Footer-Buttons (`Sidebar.tsx`), Dashboard-KPIs nur für offene Beträge + Karte *Unbehandelte Belege* (`DashboardView.tsx`), intelligenter Auto-Refresh bei Tab-Wechsel/Zurückkehren/Fokus (`App.tsx`), Zoom-Hotkeys ohne Shift auf Windows (`Strg + +`/`=`/`-`/`0`) + `F5` + `Escape` in Modals + `Cmd/Ctrl+S` in `BillingSessionView.tsx`, sowie schwebende Toasts (`ToastContext.tsx`), sticky Header in den Einstellungen und zentriertes Export-Erfolgsmodal (`BillingSessionView.tsx`)
- [x] **`v0.2.3` Hotfix:** Optionale zusätzliche, frei verschieb- und skalierbare Stempel (`extraStamps`) auf **jeder beliebigen Seite** per **`+ Stempel`**-Button (ideal für PDFs mit mehreren Quittungen), Persistenz in `.abrechnung_meta.json`, Rendering auch bei ausgeblendetem Standard-Stempel auf Seite 1 (`ReceiptCanvasPreview.tsx`, `billingExportService.ts`), sowie Fix der `Command+Plus` Accelerator-Warnung in `electron/main.ts`
- [x] **`v0.2.4` macOS 1-Klick-Updater:** Direkte Updates auf macOS via `curl` + `ditto -xk` (ohne Safari-Download, ohne `.dmg` und ohne `com.apple.quarantine`) inkl. automatischem Tausch, Admin-/Standardbenutzer-Fallback (`~/Applications/ejsPDF.app`), `xattr -cr`, Neustart (`updaterService.ts`, `macUpdaterHelpers.ts`) sowie eigenständigem Skript `scripts/update-mac.command`
- [x] **`v0.2.5` Windows-CI-Fix:** `path.posix.resolve`/`path.posix.join` in `macUpdaterHelpers.ts`, damit die macOS-Pfadtests auch auf `windows-latest` grün laufen
- [x] **`v0.2.6` Startup-Splash-Screen:** Moderner Apple-Style Loading-Screen mit animiertem EJS-Logo, Glas-Reflex, sanfter Aura und nativem `<progress>` (`StartupSplash.tsx`, `src/index.css`) – unterdrückt kurzes Aufblitzen von „Konfigurierter Hauptordner nicht gefunden“ beim App-Start (`App.tsx`, `DashboardView.tsx`)
- [x] **`v0.2.7` Update-Texte:** Einheitliche, nutzerfreundliche Update-Meldungen auf macOS & Windows (ohne technische Begriffe wie `curl`, `ditto` oder `Quarantäne`)

## Release `v0.3.0` (ABGESCHLOSSEN)
- [x] **Pakete verschlankt:** 5 reine Frontend-Pakete (`clsx`, `lucide-react`, `pdfjs-dist`, `react`, `react-dom`) nach `devDependencies` verschoben + `*.map` / Browser-Bundles aus `app.asar` ausgeschlossen (`package.json`)
- [x] **Stiller Hintergrund-Sync (Weg A):** `cloudSyncService.ts` mit rekursivem `fs.watch`, stillen Materialisierungen bei **„Ordner neu einlesen“**, Konfliktwarnung & ehrlichem Datei-Diff (`+X neue`, `Y geändert`, `Z entfernt`, `W aus Cloud geladen`) ohne penetranten Top-Banner
- [x] **Transparenter Launch-Splash (Idee 1: Riot-Style Split, ~145 %):** Rahmenlos transparentes `760×420` Splash-Fenster über dem Desktop (`splashHtml.ts`, `main.ts`) mit Untertitel **„Evangelische Jugend Schlebusch“**, exakt mittig am Logo verankerten Effekten (`.emblem-anchor` mit mehrfarbiger EJS-Aura & doppelter Schockwelle), eng beschnittenem `build/logo-tight.png`, engem App-Icon (`build/icon.png`) & identischem macOS-Dock-Icon (offen vs. geschlossen via `!app.isPackaged`-Guard)
- [x] **Smarte Fenstergröße & Maximiert-Option:** Standardmäßig bildschirmfüllend ohne Vollbild beim Erststart, merkt sich Größe/Position beim Schließen (`windowStateHelpers.ts`, `ejspdf-window-state.json`) inkl. Off-Screen-Monitor-Schutz & optionaler Einstellung *„Immer maximiert starten“* (`SettingsView.tsx`, `settingsStore.ts`; nicht mitscrollende Standard-Kopfzeile)
- [x] **Einheitliches Projektübersicht-Layout:** Jahreskarten im Dashboard (`DashboardView.tsx`) sauber in 3 Zeilen gegliedert (Kopfzeile mit Aktionen rechts, eigene Status-Zeile, Finanz-/Barvorschuss-Zeile), damit nichts mehr verrutscht wenn alles abgerechnet ist
- [x] **Toasts, Button-Aufräumaktion & 1-PDF-vs-Merge-Logik:** Größere Toasts mit Akzentrand statt doppelter Inline-Banner (`ToastContext.tsx` & alle Views); abgerundete Floating-`ExportBar` (`ExportBar.tsx`) nur in Tab 1; reine Navigation (`Speichern & Nächster` ausgegraut beim letzten Beleg) + einheitliche „Abrechnung erstellt“-Leiste (`BillingSessionView.tsx`); direkter Button **`Stempel entfernen`** + sichtbares `×` am ausgewählten Standard-Stempel (`ReceiptCanvasPreview.tsx`); überflüssigen `Zum Dashboard`-Button entfernt; `Speichern`/`KI-Scan`/`Allgemeines Verhalten` vereinheitlicht; im PDF-Werkzeug dynamisches **`PDF speichern`** (`*_bearbeitet.pdf`, ohne Lesezeichen-Checkbox) bei 1 Datei vs. **`PDFs zusammenführen & speichern`** bei mehreren sowie Guards für Leerseiten & Split (`PdfToolView.tsx`, `ExportSummaryPanel.tsx`)
- [x] **Stempel & Abdecken als Extra-Nebenfunktion im PDF-Werkzeug:** Optionales Modal (`PdfPageAnnotatorModal.tsx`) mit frei platzier-, skalier- und löschbaren Stempeln (freie KSt. mit Vorschlägen, optionale Unterschrift) & Abdeckfeldern inkl. Colorpicker & Pipette; gedrehte PDF-Seiten werden physisch aufrecht (`0°`) eingebettet (`pdfMerger.ts`), Originale bleiben unangetastet (`*_bearbeitet.pdf`)
- [x] **Windows-11-Design, scharfes Multi-Resolution-Icon & dezente Version:** Echte Multi-Resolution `build/icon.ico` (16–256 px, minimaler Rand, einzeln supersampled & nachgeschärft) inkl. NSIS-Installer-Icons (`generate-icon.py`, `package.json`); moderne Windows-11-Titelleiste (`titleBarStyle: 'hidden'` + `titleBarOverlay` mit Dark-/Light-Mode-Sync via `ejs:set-theme`, ohne altmodische weiße Menüleiste, `main.ts`, `App.tsx`); Versionsnummer aus Sidebar & Splash entfernt und nur noch dezent unten im Dashboard sowie in *Einstellungen → App-Version & Updates* sichtbar
- [x] **Dev-Start & Startup-Absicherung:** `wait-on tcp:localhost:5173` verhindert Hänger bei `npm run dev` (`package.json`), `.catch`-Guard an `app.whenReady()` in `electron/main.ts`
- [x] **Feinschliff vor Release (`v0.3.0`):** Toast-only-Hinweise für „aktuellste Version“ / Update-Fehler (Banner nur noch bei `available`/`downloading`/`downloaded`, `App.tsx`); leere `.kostenstellen.json` bei Neustart ohne fest hinterlegte Vorlagen + `.normalize('NFC')`-Deduplizierung gegen macOS NFD/NFC-Dubletten (`costCenterRegistryService.ts`, `CostCentersView.tsx`); „Optionale Schnellauswahl aus bekannten Vorlagen“ aus `CreateProjectModal.tsx` entfernt

## Optional / Nächste Schritte
- [ ] Notarisierter Apple Developer ID Build (ohne lokale Gatekeeper-Abfrage auf Fremd-Macs)
