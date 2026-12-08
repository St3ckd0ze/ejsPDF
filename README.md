# ejsPDF

**ejsPDF** ist eine plattformübergreifende Desktop-App für **macOS** und **Windows** zur Automatisierung von Freizeit-, Projekt- und Seminarabrechnungen direkt auf einem lokalen Nextcloud-Ordner – inklusive eigenständigem PDF-Werkzeug.

## Funktionsumfang
- **Dashboard & Nextcloud-Ordnerverwaltung:** Automatischer Scan von `Freizeiten/`, `Projekte/`, `Seminare/` (inkl. flexiblem Kostenstellen-Parsing und bekannten 2026/2027-Vorlagen), Anlegen neuer Projekte/Jahre und Dateimanagement pro Jahr (`BAAB`, `BAVO`, Lose Rechnungen).
- **Drei Abrechnungsmodi:**
  - **BAAB (Barabrechnung):** Projektübergreifende Auswahl offener Belege mit Live-Summe.
  - **BAVO (Barvorschuss):** Projektspezifische Vorschussabrechnung.
  - **Quittung (Gesamtabrechnung):** Kombiniert `BAAB` + `BAVO` + lose Rechnungen mit automatisch vorgeladenen Metadaten aus `.abrechnung_meta.json`.
- **Cloud-KI-Auslesung & Split-View-Review:** Google Gemini (PDF nativ) und OpenAI Vision lesen Datum, Zweck, Warengruppe und Gesamtbetrag auch aus mehrseitigen Rechnungen aus (inkl. Offline-/Manuell-Fallback). Im Split-View lassen sich Einzelseiten abwählen/drehen und der weiße Kostenstellen- & Unterschrift-Stempel auf Seite 1 frei per Maus verschieben.
- **Deckblatt & Export (`.pdf` + optional `.xlsx`):** Erstellt das exakte Deckblatt nach Vorlage (`Barauslagen_Herbst_ Korb.xlsx`), hängt alle gestempelten Einzelbelege (inkl. `.HEIC`-Konvertierung & DIN-A4-Skalierung) mit PDF-Lesezeichen an, legt die fertigen Dateien unter `_Fertige_Abrechnungen/` ab und benennt abgerechnete Originale optional mit `erledigt_<Datum>_...` um.
- **PDF-Werkzeug:** Separater Menüpunkt zum freien Zusammenführen, Sortieren, Drehen und Abwählen beliebiger PDFs & Bilder.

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
