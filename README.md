# ejsPDF

**ejsPDF** ist eine schlanke, benutzerfreundliche Desktop-App für **macOS** und **Windows**, die direkt als Programm ausgeführt werden kann – ohne zusätzliche Installationen wie Python oder manuelles Starten eines lokalen Webservers.

## Aktuelle Funktionen (Meilenstein 1)
- **Ordner- & Datei-Import:** Ganze Ordner auswählen (auch mehrere nacheinander), einzelne Dateien hinzufügen oder einfach per **Drag & Drop** ins Fenster ziehen.
- **Unterordner & Fotos:** Optional Unterordner rekursiv durchsuchen und abfotografierte Belege (`JPG`, `PNG`) direkt mit einbinden – diese werden automatisch sauber auf **DIN A4** eingepasst.
- **Übersichtliche Sortierung & Seiten-Auswahl:**
  - Dokumente sortieren nach Dateiname, Datum, Ordnerpfad oder frei per **Drag & Drop** umordnen.
  - Jedes PDF aufklappen, um alle **Seiten als Thumbnails** zu sehen.
  - Einzelne Seiten abwählen (z. B. AGBs, leere Rückseiten) oder um **90° / 180° / 270° drehen**.
- **Große Detail-Vorschau (Lightbox):** Jede Seite vergrößert inspizieren (Zoom, Drehen, Tastatursteuerung mit `←` / `→` / `Leertaste` / `R` / `Esc`), um Kleingedrucktes sicher vor dem Abwählen zu prüfen.
- **Sauberer PDF-Export:** Verlustfreies Zusammenführen inkl. automatischer **Lesezeichen (Bookmarks)** pro Quelldatei und "Speichern unter..."-Dialog im Quellordner.

## Geplante nächste Schritte
- **Phase 2 – Beleg-Scan & Prüfassistent:** Alle ausgewählten Rechnungen/Quittungen automatisch auf Gesamtbetrag und Warengruppe/Zweck scannen (hybrid vorbereitet für Vision-KI API & lokales Ollama/OCR) und anschließend Schritt für Schritt überprüfen/korrigieren oder überspringen.
- **Phase 3 – Deckblatt-Übersicht:** Eine formatierte Übersichtsliste (nach eigener Vorlage) automatisch vor die zusammengefügten PDFs heften.

## Entwicklung & Build

```bash
# Abhängigkeiten installieren
npm install

# Entwicklungsmodus (Electron + Vite Hot Reload)
npm run dev

# Unit-Tests ausführen
npm run test:run

# Produktions-Build (Frontend + Electron)
npm run build

# Ausführbare App bauen
npm run dist:mac   # macOS (.dmg / .zip)
npm run dist:win   # Windows (.exe / Portable)
```

## KI-Gedächtnis
Wichtige Entscheidungen und Pläne liegen in [`docs/MEMORY.md`](docs/MEMORY.md), [`docs/ROADMAP.md`](docs/ROADMAP.md) und [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) (verlinkt über [`AGENTS.md`](AGENTS.md)).
