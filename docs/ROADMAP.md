# Roadmap – ejsPDF

## Meilenstein 1: Grundgerüst & PDF-Zusammenführung (AKTUELL)
- [x] Git-Repository & AI-Gedächtnisstruktur (`AGENTS.md`, `CLAUDE.md`, `docs/MEMORY.md`, `docs/ROADMAP.md`, `docs/ARCHITECTURE.md`)
- [x] Cross-Platform Electron + React + TypeScript + Vite + Tailwind Setup (Mac & Windows)
- [x] Ordner-Auswahl (inkl. mehrfachem Hinzufügen & Drag & Drop)
- [x] Schalter für rekursive Unterordner-Suche und Bild-Import (JPG/PNG)
- [x] Sortierung (Dateiname, Änderungsdatum, Ordnerpfad) + manuelles Drag & Drop Umsortieren
- [x] Zweistufige Ansicht: Dokumentenliste + aufklappbare Seiten-Thumbnails (`pdfjs-dist`)
- [x] Einzelne Seiten an-/abwählen und um 90°/180°/270° drehen
- [x] Große Detail-Vorschau (Lightbox mit Zoom, Rotation, Seiten-Toggle & Tastatursteuerung)
- [x] Verlustfreies PDF-Merging (`pdf-lib`) inkl. DIN-A4-Einpassung für Fotos/Scans
- [x] Automatische PDF-Lesezeichen (Bookmarks / Outlines) pro Quelldatei
- [x] Nativer "Speichern unter..."-Dialog im Quellordner mit Datums-Vorschlag
- [x] Unit-Tests für Merge-, Seitenwahl-, Rotations-, A4- und Lesezeichen-Logik

## Meilenstein 2: Beleg-Scan & Prüf-Assistent (GEPLANT)
- [ ] Abstrakte `ReceiptAnalyzer`-Schnittstelle implementieren
- [ ] Lokale PDF-Text- & Bildextraktion für den Analyse-Input
- [ ] Adapter für Cloud Vision-KI (OpenAI / Gemini mit sicher hinterlegtem API-Key)
- [ ] Adapter für lokale Analyse (Ollama / lokales OCR)
- [ ] Batch-Scan über alle aktiven PDFs ("Alle Belege scannen") mit Fortschrittsanzeige
- [ ] Interaktiver Single-Receipt-Prüfassistent (Step 2): Links Beleg-Ansicht, rechts erkannte Felder (Gesamtbetrag, Warengruppe/Zweck, Datum, Händler) zum Korrigieren oder Überspringen (Skip)
- [ ] Konfigurierbare Warengruppen / Kategorien

## Meilenstein 3: Übersichtsliste & Vorlage einbinden (GEPLANT)
- [ ] Bestehende Vorlage des Nutzers analysieren und exakt als PDF-Deckblatt-Generator nachbauen
- [ ] Übersichtsliste (Einzelposten + Gruppensummen + Gesamtsumme) als erste Seite(n) vor das zusammengeführte PDF heften
- [ ] Lesezeichen im PDF um Deckblatt & Direkt-Sprungmarken zu jedem Beleg erweitern
- [ ] Optionaler Export als Excel (`.xlsx`) oder CSV

## Meilenstein 4: Distribution & Feinschliff (GEPLANT)
- [ ] App-Icons für macOS (`.icns`) und Windows (`.ico`) gestalten
- [ ] GitHub Actions Workflow für automatische Mac- & Windows-Builds
- [ ] Weitere vom Nutzer gewünschte Features einbauen
