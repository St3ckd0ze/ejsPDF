# Architektur – ejsPDF

## 1. Verzeichnisstruktur

```text
ejsPDF/
├── AGENTS.md                 # Einstiegspunkt & Regeln für KI-Assistenten
├── CLAUDE.md                 # Verweis auf AGENTS.md & docs/
├── README.md                 # Nutzer- & Entwickler-Dokumentation
├── docs/
│   ├── MEMORY.md             # Verbindliches Projekt-Gedächtnis & Entscheidungen
│   ├── ROADMAP.md            # Phasenplan & Fortschritt
│   └── ARCHITECTURE.md       # Technische Architektur (diese Datei)
├── electron/
│   ├── main.ts               # Electron Main Process (Fenster, Dialoge, Dateisystem-Scan, Speichern)
│   └── preload.ts            # Sichere contextBridge API (`window.ejsApi`)
├── src/
│   ├── types/
│   │   └── models.ts         # Kern-Datenmodelle (DocumentItem, PageItem, Phase 2/3 Receipt-Typen)
│   ├── services/
│   │   ├── fileSystemBridge.ts # Abstraktion über Electron IPC + Browser-Fallback
│   │   ├── pdfMerger.ts      # Verlustfreies PDF-Merging, A4-Bild-Einbettung & PDF-Lesezeichen
│   │   ├── pdfRenderer.ts    # pdfjs-dist Canvas-Renderer für Thumbnails & High-Res Lightbox
│   │   ├── documentSorting.ts# Sortier- & Scan-Hilfsfunktionen
│   │   └── __tests__/        # Vitest Unit-Tests
│   ├── components/
│   │   ├── Header.tsx        # App-Header, 3-Stufen-Stepper & Dark/Light-Mode Toggle
│   │   ├── Toolbar.tsx       # Ordner/Datei-Import, Scan-Optionen, Sortierung & Bulk-Aktionen
│   │   ├── DocumentCard.tsx  # Drag&Drop Dokumentkarte mit Status & Aktionen
│   │   ├── PageThumbnailGrid.tsx # Aufklappbares Seiten-Grid mit Auswahl & Rotation
│   │   ├── PageLightboxModal.tsx # Große Detail-Vorschau mit Zoom, Drehen & Tastatursteuerung
│   │   ├── Phase2PreviewPanel.tsx# Vorschau/Platzhalter für den geplanten Beleg-Prüfassistenten
│   │   └── ExportBar.tsx     # Fixierte Export-Leiste + Erfolgsbanner
│   ├── App.tsx               # Hauptzustand & Workflow-Steuerung
│   ├── main.tsx              # React Entry Point
│   └── index.css             # Tailwind CSS Basis-Styles
└── package.json              # Scripts & electron-builder Konfiguration
```

---

## 2. Electron IPC-Brücke (`window.ejsApi`)

Kommunikation zwischen UI (Renderer) und Dateisystem (Main) läuft ausschließlich über typsichere IPC-Kanäle in `electron/preload.ts` und `electron/main.ts`:

| IPC-Kanal | Beschreibung |
| :--- | :--- |
| `ejs:select-directories` | Öffnet nativen Ordner-Auswahldialog (Mehrfachauswahl möglich) |
| `ejs:select-files` | Öffnet nativen Datei-Dialog (`.pdf`, `.jpg`, `.jpeg`, `.png`) |
| `ejs:scan-paths` | Durchsucht Pfade (optional rekursiv & mit Bildern) und liefert sortierbare Metadaten |
| `ejs:read-file` | Liest Datei-Bytes sicher von der Festplatte |
| `ejs:save-pdf` | Öffnet "Speichern unter..." im Standard-Quellordner und schreibt fertiges PDF |
| `ejs:open-path` | Öffnet das fertige PDF im Standard-Viewer des OS |
| `ejs:show-in-folder` | Zeigt das fertige PDF im Finder (macOS) bzw. Explorer (Windows) |

Für die Entwicklung im Browser existiert in `src/services/fileSystemBridge.ts` ein automatischer Web-Fallback (`<input webkitdirectory>` + Blob-Download).

---

## 3. PDF-Merge-Engine (`src/services/pdfMerger.ts`)

`mergeDocumentsToPdf(items, options)` verarbeitet alle aktiven Dokumente in Reihenfolge:
1. **PDF-Dokumente:** Lädt Seiten mit `PDFDocument.load(..., { ignoreEncryption: true })`, kopiert nur ausgewählte Seiten und addiert die benutzerdefinierte Rotation (`(existingAngle + userRotation) % 360`).
2. **Bild-Belege (JPG/PNG):** Erstellt eine DIN-A4-Seite (`595.28 × 841.89 pt` bzw. Querformat bei `90°/270°` Drehung), bettet das Bild mit Seitenverhältnis-Erhalt und `24 pt` Rand ein und dreht es bei Bedarf sauber um den Mittelpunkt.
3. **Lesezeichen (Outlines):** Schreibt bei `createBookmarks = true` einen normgerechten `/Outlines`-Baum in den PDF-Katalog (`PDFName.of('Outlines')`), sodass jeder ursprüngliche Beleg direkt in der Seitenleiste jedes PDF-Viewers anspringbar ist.

---

## 4. Erweiterungspunkt für Phase 2 & 3 (Beleg-Analyse & Deckblatt)

In `src/types/models.ts` sind bereits vorbereitet:
- `ReceiptExtraction`: Enthält `totalAmount`, `currency`, `category` (Warengruppe/Zweck), `merchant`, `receiptDate`, `confidence`, `rawSummary`, `reviewStatus` (`pending` | `confirmed` | `corrected` | `skipped`).
- `CoverSheetConfig`: Für das künftige Voranstellen der Übersichtsliste als Seite 1+ vor den zusammengeführten Belegen (`prependCoverSheet` in `MergeOptions`).
