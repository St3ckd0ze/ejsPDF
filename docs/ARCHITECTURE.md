# Architektur – ejsPDF

## 1. Verzeichnisstruktur

```text
ejsPDF/
├── .github/workflows/
│   └── release.yml           # GitHub Actions Release-Build für Windows & macOS bei Tag v*
├── AGENTS.md                 # Einstiegspunkt & Regeln für KI-Assistenten
├── SPEC.md                   # Verbindliche Produktspezifikation
├── build/
│   └── icon.png              # 1024x1024 abgerundetes Squircle-App-Icon (macOS & Windows)
├── docs/
│   ├── MEMORY.md             # Langzeitgedächtnis, Kostenstellen & Produktentscheidungen
│   ├── ROADMAP.md            # Meilensteine 1–5
│   └── ARCHITECTURE.md       # Technische Architektur (diese Datei)
├── electron/
│   ├── main.ts               # BrowserWindow, App-Name `ejsPDF`, deutsches Menü & IPC
│   ├── preload.ts            # contextBridge (`window.ejsApi` & `window.accountingApi`)
│   ├── types.ts              # Eigenständige Main-Process-Typen
│   ├── ipc/
│   │   └── accountingHandlers.ts # IPC-Handler für Settings, Scanner, Papierkorb & Export
│   └── services/
│       ├── metaStore.ts      # Atomare `.abrechnung_meta.json` Persistenz + SHA-256 + Barvorschuss
│       ├── costCenterRegistryService.ts # Versteckte `.kostenstellen.json` Verwaltung & Auto-Sync
│       ├── workspaceService.ts # Nextcloud-Ordnerscanner (<Jahr> - <KSt>, BAAB/BAVO/Andere Ausgaben)
│       ├── cloudSyncService.ts # Stiller lokaler Nextcloud-/FileProvider-Sync, Konflikterkennung & fs.watch
│       ├── splashHtml.ts     # Transparenter 2-Fenster-Launch-Splash (Riot-Style Split & Kinetic Ring)
│       ├── trashService.ts   # App-Papierkorb (_Papierkorb/ & .trash_index.json)
│       ├── settingsStore.ts  # Lokale Settings + `safeStorage`-API-Key + Unterschrift-PNG
│       ├── aiTestService.ts  # Verbindungstest & gerankte Live-Modellsuche (ohne omni/preview)
│       ├── localReceiptParser.ts # Deterministischer Offline-Parser (Fallback bei 503/429/Timeout)
│       ├── aiExtractionService.ts # Cloud-KI-Belegauslesung inkl. responseSchema & Sammelprompt
│       ├── coverSheetHtml.ts # Exaktes Deckblatt-HTML/CSS nach Excel-Vorlage
│       ├── coverSheetPdfService.ts # Verstecktes BrowserWindow printToPDF für Deckblatt
│       ├── excelExportService.ts # Nativer .xlsx-Export via exceljs
│       ├── billingExportService.ts # Stempel-Merge, physisch aufrechte Rotation, Bon-A4-Platzierung & Output
│       ├── billingHistoryService.ts # Verlauf fertiger Abrechnungen (`.abrechnungen_history.json`) & Voll-Undo
│       ├── updaterService.ts # Windows Auto-Update (`electron-updater`) & macOS 1-Klick-Update (`curl`+`ditto`)
│       ├── macUpdaterHelpers.ts # Pure Helfer für macOS Bundle-Ziel, ZIP-Asset-Suche & Swap-Skript
│       ├── versionUtils.ts   # Semver-Vergleich ohne Electron-Abhängigkeit
│       ├── mediaService.ts   # HEIC-zu-JPEG-Konvertierung & Medien-Cache
│       └── __tests__/        # Unit-Tests für Workspace, Trash, Metadaten, KI, Excel, Export
├── src/
│   ├── assets/
│   │   └── ejs-logo.png      # Eingebettetes EJS-Logo für Sidebar
│   ├── types/
│   │   ├── models.ts         # PDF-Werkzeug-Modelle
│   │   ├── accounting.ts     # Abrechnungs-, Historien-, Workspace-, Meta-, Settings- & Trash-Typen
│   │   └── updater.ts        # AppUpdateState & UpdaterDesktopApi
│   ├── data/
│   │   └── costCenterPresets.ts # Bekannte Kostenstellen 2026 & 2027
│   ├── utils/
│   │   ├── billingFileName.ts# Dateinamen-Vorschlag für BAAB-Zeitraum & <Jahr>_fertige_Abrechnung
│   │   ├── currency.ts       # Euro-Formatierung & Betrag-Parser
│   │   └── dateUtils.ts      # Datums-Parser/Validator & Monatsraster für DatePicker
│   ├── services/
│   │   ├── accountingBridge.ts # Frontend-Wrapper für `window.accountingApi`
│   │   ├── updaterBridge.ts  # Frontend-Wrapper für `window.updaterApi`
│   │   ├── aiClientHelper.ts # Smart-Vorbereitung (PDF-Text / 1800px-JPEG) + Multi-Beleg-Batch
│   │   ├── fileSystemBridge.ts # Frontend-Wrapper für `window.ejsApi` + Web-Fallback
│   │   ├── pdfBlankDetector.ts # Automatische Erkennung rein weißer PDF-Seiten
│   │   ├── pdfMerger.ts      # PDF-Merging (Dokument & Flat-Pages), Split & Lesezeichen
│   │   ├── pdfRenderer.ts    # pdfjs-dist Renderer & zeilenweiser Text-Layer-Extraktor
│   │   └── documentSorting.ts# Sortier- & Formatierungs-Helfer
│   ├── components/
│   │   ├── common/           # DatePicker, BillingHistoryCard, ErrorBoundary, ToastContext, StartupSplash
│   │   ├── layout/Sidebar.tsx# Hauptnavigation (Dashboard, BAAB, PDF-Werkzeug, Papierkorb, Einstellungen)
│   │   ├── modals/           # CreateProjectModal, CreateYearModal, ReceiptPreviewModal, ExportConfirmModal
│   │   ├── review/           # ReceiptCanvasPreview (Zoom 250%, Bon/A4, Stempel aus/an, Abdeckfelder + Pipette)
│   │   └── ...               # PDF-Werkzeug-Komponenten (Toolbar, DocumentCard, Lightbox, ExportBar)
│   └── views/
│       ├── DashboardView.tsx # Finanz-Dashboard (BAAB/BAVO/Andere/Gesamt, Barvorschuss X/Y, Scan, Quittung)
│       ├── ProjectYearDetailView.tsx # Belegverwaltung (BAAB/BAVO/Andere Ausgaben), Barvorschuss & Status
│       ├── BaabOverviewView.tsx # Interaktive BAAB-Auswahl mit Live-Summe
│       ├── CostCentersView.tsx # Verwaltung & CSV-Export der `.kostenstellen.json`
│       ├── BillingSessionView.tsx # Einheitliche Abrechnungs-Ansicht (BAAB/BAVO/Quittung) & Export-Dialog
│       ├── PdfToolView.tsx   # Freies PDF-Werkzeug (Dokument-/Seiten-Modus, Leerseiten, Split)
│       ├── TrashView.tsx     # App-Papierkorb (Wiederherstellen, Löschen, Leeren)
│       └── SettingsView.tsx  # Profil, Pfade, Unterschrift, KI & Verhalten
└── package.json
```

---

## 2. IPC-Schnittstellen

### `window.accountingApi` (Abrechnungs-Suite)
- **Einstellungen:** `settings:get`, `settings:update`, `settings:pick-root-dir`, `settings:pick-output-dir-root`, `settings:pick-signature`, `settings:remove-signature`, `settings:test-ai`, `settings:list-ai-models`
- **Workspace, Papierkorb, Kostenstellen & Belege:** `accounting:scan-workspace`, `accounting:get-cloud-sync-status`, `accounting:sync-cloud-workspace`, `accounting:launch-nextcloud`, Event `accounting:workspace-fs-changed`, `accounting:create-category`, `accounting:delete-category`, `accounting:create-project`, `accounting:create-year`, `accounting:update-year-cost-center`, `accounting:update-year-advance`, `accounting:get-cost-centers`, `accounting:save-cost-centers`, `accounting:rename-receipt`, `accounting:move-receipt`, `accounting:delete-receipt`, `accounting:set-receipt-status`, `accounting:pick-receipt-files`, `accounting:add-files`, `accounting:load-media`, `accounting:update-receipts-meta`, `accounting:extract-receipt-ai`, `accounting:extract-receipts-batch-ai`, `accounting:export-billing`, `accounting:list-billing-history`, `accounting:undo-billing`, `accounting:list-trash`, `accounting:restore-trash-item`, `accounting:purge-trash-item`, `accounting:empty-trash`

### `window.updaterApi` (Updates & Version)
- `updater:get-state`, `updater:check`, `updater:download`, `updater:install`, `updater:open-release-page`, Event `updater:status-changed`

### `window.ejsApi` (Freies PDF-Werkzeug & Datei-Utilities)
- `ejs:select-directories`, `ejs:select-files`, `ejs:scan-paths`, `ejs:read-file`, `ejs:save-pdf`, `ejs:save-split-pdfs`, `ejs:open-path`, `ejs:show-in-folder`

---

## 3. Persistenz & Sync-Sicherheit (Nextcloud)
- **Pro Jahresordner:** `.abrechnung_meta.json` wird atomar über eine temporäre Datei + `fs.rename` geschrieben. Belege werden über relativen Pfad, SHA-256-Hash und Original-Dateinamen wiedergefunden. Ein manuelles Zurücksetzen auf `open` setzt `statusExplicit: true`.
- **Papierkorb:** Gelöschte Belege werden nach `<rootDir>/_Papierkorb/` verschoben und in `.trash_index.json` inkl. gespeicherter Metadaten indiziert (`_Papierkorb/` wird vom Workspace-Scanner ignoriert).
- **Pro Gerät:** `ejspdf-settings.json` und `signature.png` liegen lokal in `app.getPath('userData')`. Der KI-API-Key wird über Electrons `safeStorage` im OS-Schlüsselbund verschlüsselt.
