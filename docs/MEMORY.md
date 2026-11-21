# Langzeitgedächtnis (MEMORY) – ejsPDF

Dieses Dokument speichert alle verbindlichen Produktentscheidungen, Anforderungen des Nutzers und künftigen Pläne, damit jeder KI-Agent sofort exakt im Bilde ist.

---

## 1. Projektziel & Grundprinzipien
- **Name:** `ejsPDF`
- **Plattformen:** macOS (`.app` / `.dmg`) und Windows (`.exe` / Portable)
- **Null-Hürde für Endnutzer:** Das Programm muss als eigenständige ausführbare Desktop-App laufen, **ohne** dass Nutzer Python, Node.js oder einen lokalen Webserver manuell starten oder installieren müssen.
- **Tech-Stack:** Electron + React + TypeScript + Vite + Tailwind CSS.
  - PDF-Erzeugung/Merging: `pdf-lib` (verlustfrei, lokal, ohne externe Binaries).
  - PDF-Vorschau/Thumbnails: `pdfjs-dist` (mit lokal gebündeltem Worker, 100 % offline-fähig).
- **Sprache der Oberfläche:** Deutsch (modernes, aufgeräumtes Design mit Hell- und Dunkelmodus sowie 3-Stufen-Stepper oben).
- **GitHub-Repository:** Privates Repo `St3ckd0ze/ejsPDF`.

---

## 2. Aktive Kernfunktionen (Meilenstein 1 – MVP)
1. **Ordner- & Datei-Import:**
   - Ganze Ordner auswählbar (auch mehrere Ordner nacheinander zur aktuellen Auswahl hinzufügbar).
   - Einzelne Dateien per Dialog oder Drag & Drop hinzufügbar.
   - **Schalter:** Unterordner optional rekursiv mit durchsuchen (`recursive`).
   - **Schalter:** Abfotografierte/gescannte Bons (`JPG`, `JPEG`, `PNG`) optional im Ordner erkennen und einbinden (`includeImages`).
   - **Sortierung:** Umschaltbar nach **Dateiname**, **Änderungsdatum** oder **Ordnerstruktur** (jeweils aufsteigend/absteigend) sowie **manuelles Umsortieren** per Drag & Drop oder Hoch/Runter-Buttons.
2. **Zweistufige Seiten-Auswahl & Bearbeitung:**
   - **Ebene 1 (Dokumenten-Liste):** Jedes gefundene PDF/Bild wird als kompakte Karte angezeigt (mit Dateiname, Pfad, Seitenanzahl-Badge `X von Y aktiv`, Checkbox für komplettes Dokument, Drag-Handle).
   - **Ebene 2 (Aufklappbare Seiten-Thumbnails):** Per Klick aufklappbares Grid aller Einzelseiten eines PDFs.
   - Einzelne Seiten lassen sich gezielt **an- oder abwählen** (z. B. AGBs oder Leerseiten weglassen).
   - Einzelne Seiten lassen sich um **90° / 180° / 270° drehen** (z. B. quer gescannte Belege).
3. **Große Detail-Vorschau (Lightbox):**
   - Klick auf Lupe öffnet die Seite groß in hoher Auflösung mit Zoom (`50 % – 250 %`), Rotation, Direkt-An-/Abwahl und Tastaturnavigation (`Pfeil links/rechts`, `Leertaste`, `R`, `Esc`), um Kleingedrucktes auf Rechnungen vor dem Abwählen sicher lesen zu können.
4. **PDF-Zusammenführung & Export:**
   - Übernimmt nur ausgewählte Dokumente/Seiten in der gewählten Reihenfolge mit angewandter Drehung.
   - **Bild-Einpassung:** Fotos/Scans (`JPG`/`PNG`) werden automatisch sauber zentriert auf eine einheitliche **DIN-A4-Seite** (`595.28 × 841.89 pt`) eingepasst (Hoch- oder Querformat je nach Rotation).
   - **Lesezeichen (Bookmarks):** Optional (Standard: an) werden im fertigen PDF automatische Lesezeichen (`/Outlines`) für jede ursprüngliche Quelldatei erzeugt.
   - **Speichern-Dialog:** Nativer `"Speichern unter..."`-Dialog, der automatisch im ersten ausgewählten Quellordner startet und `Zusammenfassung_YYYY-MM-DD.pdf` vorschlägt.

---

## 3. WICHTIG: Geplanter Workflow für Phase 2 & 3 (noch NICHT umsetzen, aber fest einplanen!)

Der Nutzer hat den kommenden Workflow für Rechnungen/Quittungen bereits exakt beschrieben:

### Phase 2: Beleg-Scan & Prüf-Assistent ("Belege prüfen")
- **Ausgangslage:** Die ausgewählten PDFs sind fast immer **Rechnungen oder Quittungen** (sowohl digitale PDFs mit Textlayer als auch gescannte/abfotografierte Bons).
- **Hybrid-Analyse-Architektur (vorbereitet):**
  - Lokale Aufbereitung (Textextraktion via `pdfjs-dist` bzw. Rendern der Seiten als hochauflösende Bilder).
  - Austauschbare Analyse-Provider in einem `ReceiptAnalyzer`-Interface:
    1. **Cloud Vision-KI API** (z. B. OpenAI / Gemini API-Key in den Einstellungen hinterlegbar) für höchste Genauigkeit bei abfotografierten Bons und Warengruppen-Zuordnung.
    2. **Lokale Analyse** (Ollama Vision / lokales OCR + Regelwerk), falls Daten den Rechner nicht verlassen dürfen.
- **Gewünschter Nutzer-Workflow beim Scannen:**
  1. Wenn der Nutzer alle PDFs/Seiten ausgewählt hat, klickt er auf **"Alle Belege scannen"** (einmaliger Batch-Scan über alle aktiven PDFs).
  2. Danach startet ein **Schritt-für-Schritt-Prüfassistent ("Belege prüfen")**:
     - Der Nutzer sieht jedes ausgewählte PDF einzeln (z. B. links große Beleg-Vorschau, rechts die erkannten Felder).
     - Angezeigt werden mindestens: **Gesamtbetrag des Bons/der Rechnung**, **Warengruppe / Verwendungszweck** (grob: wofür das Geld ausgegeben wurde), plus ggf. Datum, Händler/Aussteller, Währung/MwSt.
     - Der Nutzer kann falsche Erkennungen sofort **manuell korrigieren**, bestätigen und zum nächsten PDF springen – oder einzelne PDFs überspringen ("Skip").
- Die Typen für diesen Workflow sind bereits in `src/types/models.ts` (`ReceiptExtraction`, `ReceiptReviewStatus`, `CoverSheetSummary`) vordefiniert, und im UI zeigt Step 2 bereits eine interaktive Vorschau des geplanten Prüfassistenten.

### Phase 3: Übersichtsliste als Deckblatt vor dem PDF
- **Vorlage beim Nutzer vorhanden:** Der Nutzer hat bereits eine bestehende Vorlage für die Übersichtsliste, die er später noch heraussuchen und bereitstellen wird (Form/Layout der Tabelle und Spalten wird dann exakt nach dieser Vorlage umgesetzt!).
- **Ablauf nach Abschluss von Step 2:**
  - Sobald alle Belege geprüft oder durchgeskippt wurden, wird aus allen Daten eine **Übersichtsliste** (Einzelposten, Summen nach Warengruppe/Zweck, Gesamtsumme) erzeugt.
  - Diese Übersichtsliste wird als **Deckblatt (erste Seite(n)) direkt VOR alle zusammengefügten PDFs angeheftet** (inkl. Lesezeichen/Verlinkung zu den einzelnen Belegen).
  - Optional: Export der Übersichtstabelle zusätzlich als `.xlsx` / `.csv`.

### Phase 4: Weitere geplante Features (vom Nutzer angedeutet)
- Weitere Funktionen kommen nach der Beleg-Analyse & Deckblatt-Vorlage hinzu (Details folgen vom Nutzer in späteren Iterationen).
- Automatisierte GitHub-Actions Builds für Mac (`.dmg`) und Windows (`.exe`) Releases.
