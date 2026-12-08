# Spezifikation: Automatisierungs-Tool für Projekt- & Barabrechnungen

## 1. Projektziel & Kontext
Es soll eine plattformübergreifende Desktop-Anwendung (**macOS & Windows**) entstehen, die den Abrechnungsprozess für Freizeiten, Projekte und Seminare automatisiert.
Das Tool ersetzt das manuelle Zusammensuchen, Stempeln, Auswerten und Zusammenfügen von Rechnungen/Kassenbons (PDFs & Bilder) und erzeugt daraus fertige Abrechnungs-PDFs (Deckblatt + gestempelte Einzelbelege) sowie optional Excel-Dateien (`.xlsx`).

Die Daten liegen auf einer **Nextcloud**, die lokal als Ordner/Laufwerk auf dem Rechner eingebunden ist. Das Tool arbeitet direkt auf diesem lokalen Dateisystem.

---

## 2. Ordnerstruktur & Konventionen
Der Nutzer konfiguriert in den Einstellungen einen Hauptordner (z. B. `/Abrechnung`). Die exakte Beispielstruktur liegt im Repository unter `Beispiel/`.

Typischer Aufbau:

    /Abrechnung
    ├── Freizeiten/
    │   ├── Herbstfreizeit 11706008/
    │   │   └── 2025/
    │   │       ├── BAAB/                   # Belege für Barabrechnung
    │   │       ├── BAVO/                   # Optional: Belege für Barvorschuss (z. B. Herbst, Skandinavien, Segeln)
    │   │       ├── sonstige_rechnung.pdf   # Lose Rechnungen (nur für Quittung relevant)
    │   │       └── .abrechnung_meta.json   # Vom Tool verwaltete Metadaten
    │   └── Segelfreizeit 12345678/
    ├── Projekte/
    ├── Seminare/
    └── _Fertige_Abrechnungen/              # Konfigurierbarer Ausgabeordner (wird beim Beleg-Scan ignoriert!)
        ├── Barabrechnungen/
        ├── Barvorschussabrechnungen/
        └── Quittungen/

### Kostenstellen-Logik
* Die **Kostenstellennummer** ergibt sich automatisch aus dem Namen des Projekt-/Freizeit-/Seminar-Ordners (z. B. `Herbstfreizeit 11706008` -> `11706008`).
* Jede Rechnung innerhalb dieses Ordners (egal ob in `BAAB`, `BAVO` oder lose im Jahresordner) erbt diese Kostenstellennummer (mit Möglichkeit zur manuellen Korrektur im Review).

---

## 3. Die drei Abrechnungsmodi

### A) BAAB – Barabrechnung (Projektübergreifend)
* **Zweck:** Abrechnung eines laufenden Auslagen-Kontos (typischerweise bis ~500 €, ca. 1–2x pro Monat).
* **Datenquelle:** Das Tool sammelt automatisch **alle noch nicht abgerechneten Belege** aus sämtlichen `BAAB/`-Unterordnern über alle Freizeiten, Projekte und Seminare hinweg in einer zentralen Ansicht („Barabrechnungen“).
* **Auswahl:** Der Nutzer wählt selbst per Checkbox aus, welche Belege in die aktuelle Abrechnung aufgenommen werden (inkl. Live-Summenanzeige). Nicht ausgewählte Belege bleiben offen für die nächste BAAB.
* **Deckblatt:** **Detaillierte Übersicht** exakt nach Vorlage `Barauslagen_Herbst_Korb.xlsx` (inkl. Kopf-/Fußbereich mit persönlichen Daten, Adresse, Bankdaten, Unterschrift, Einzelposten mit jeweiliger Kontierung/Kostenstelle und Gesamtbetrag).

### B) BAVO – Barvorschuss (Projektspezifisch)
* **Zweck:** Abrechnung eines projektbezogenen Vorschusses (existiert nur bei ausgewählten Freizeiten/Projekten).
* **Datenquelle:** Alle noch nicht abgerechneten Belege aus dem `BAVO/`-Ordner des ausgewählten Projekts/Jahres.
* **Deckblatt:** **Detaillierte Übersicht** (gleiches Layout wie BAAB inkl. persönlicher Daten und Gesamtbetrag).

### C) Quittung – Gesamtabrechnung für Fördergeber (Projektspezifisch)
* **Zweck:** Vollständige Gesamtabrechnung einer Freizeit/eines Projekts, sobald alle Belege vorliegen.
* **Datenquelle:** **Alle** Belege des gewählten Projekts/Jahres – also `BAAB/` + `BAVO/` + lose Rechnungen im Jahresordner.
* **Deckblatt:** **Einfache Übersicht** – enthält *ausschließlich* die reine Positionstabelle aus der Mitte der Excel-Vorlage (Position, Datum, Verwendungszweck, Kontierung, Betrag, Gesamtsumme) **ohne** private Daten, Adresse, Bankdaten oder Unterschrift im Kopf-/Fußbereich.
* **Stempel-Option:** Ob bei Quittungen Kostenstelle und Unterschrift auf die Einzelbelege gedruckt werden, ist über die App-Einstellungen an- und abschaltbar (Standard: an).

---

## 4. Kernfunktionen & Workflow

### 4.1 Dashboard & Dateiverwaltung
* **Übersicht beim Start:** Zeigt alle Freizeiten, Projekte und Seminare (gruppiert nach Kategorie & Jahr) mit klaren Status-Indikatoren:
  * Anzahl offener/erledigter `BAAB`-Belege
  * Status `BAVO` (falls Ordner vorhanden: offen/erledigt)
  * Status `Quittung` (erstellt / offen)
* **Struktur- & Dateimanagement direkt im Tool:**
  * Neue Projekte/Freizeiten/Seminare komplett anlegen (Kategorie, Name, Kostenstelle, Jahr, `BAAB`-Ordner automatisch, Checkbox für `BAVO`-Ordner).
  * Neue Jahresordner für bestehende Projekte erstellen.
  * Belege im Tool verschieben, umbenennen oder löschen.
  * Belege manuell als „erledigt“ markieren oder bereits erledigte Belege im Ausnahmefall wieder „zurücksetzen“ (Status wieder auf offen).

### 4.2 KI-Extraktion & Review-Screen
* **Unterstützte Formate:** PDF, PNG, JPG/JPEG sowie idealerweise iPhone-Fotos (`.HEIC` mit automatischer Konvertierung).
* **Cloud-KI-Auslesung:** Über eine konfigurierbare Cloud-Vision-API (z. B. Gemini oder OpenAI, API-Key in den Settings) werden pro Beleg automatisch extrahiert:
  * Rechnungsdatum
  * Verwendungszweck / kurze Beschreibung + Warengruppe
  * Gesamtbetrag
* **Graceful Fallback:** Ist kein API-Key hinterlegt, keine Internetverbindung vorhanden oder schlägt die API fehl, stürzt nichts ab – der Nutzer landet direkt im Review-Screen und kann die Felder manuell anhand der Vorschau ausfüllen.
* **Interaktiver Review- & Sortier-Screen:**
  * Reihenfolge der Belege per Drag & Drop anpassbar; einzelne Belege entfernbar/abwählbar.
  * **Split-View:** Links die visuelle Vorschau des aktuellen Belegs, rechts die editierbaren Felder (Datum, Verwendungszweck, Kontierung/Kostenstelle, Betrag).
  * Bereits früher geprüfte Belege (z. B. aus BAAB/BAVO) laden ihre gespeicherten Daten bei der späteren Quittung automatisch aus der `.abrechnung_meta.json`, sodass keine Doppelarbeit entsteht.

### 4.3 Stempeln & PDF-/Excel-Generierung
* **Originaldateien bleiben unberührt:** Die Original-PDFs/-Bilder im Ordner werden inhaltlich **niemals** überschrieben. Das Aufbringen von Kostenstelle und Unterschrift erfolgt ausschließlich beim Generieren des finalen Sammel-PDFs.
* **Stempel-Verhalten:**
  * Inhalt: **Nur** Kostenstellennummer + Unterschrift (als PNG aus den Einstellungen). Keine Belegnummer.
  * Optik: Kompakter Kasten mit weißem Hintergrund (damit nichts unleserlich überlappt).
  * Position: Standardmäßig **oben rechts**, im Review-Screen per Drag & Drop frei auf der Seite verschiebbar.
  * Mehrseitige Rechnungen: Der Stempel wird **nur auf Seite 1** jeder einzelnen Rechnung platziert (aber auf jede Rechnung einzeln, auch wenn alle dieselbe Kostenstelle haben).
* **PDF-Export:**
  * Deckblatt (exakt im Layout von `Barauslagen_Herbst_Korb.xlsx` bzw. abgespeckt bei Quittungen) + alle ausgewählten Belege in der festgelegten Reihenfolge (Bilder sauber auf A4 skaliert).
* **Optionaler Excel-Export:**
  * Per Checkbox vor dem Generieren wählbar: Speichert die ausgefüllte Übersicht zusätzlich als `.xlsx`-Datei neben dem fertigen PDF.
* **Nachbearbeitung nach erfolgreichem Export:**
  * Fertige Dateien werden mit eindeutigem, sauberem Dateinamen (inkl. Datum & fortlaufender Nummerierung) im konfigurierten Ausgabeordner abgelegt (`Barabrechnungen/`, `Barvorschussabrechnungen/`, `Quittungen/`).
  * Die abgerechneten Originaldateien erhalten ein einheitliches „erledigt“-Namensschema (z. B. `erledigt_<Datum>_<Originalname>`) und werden in der `.abrechnung_meta.json` entsprechend markiert.

---

## 5. Datenpersistenz & Einstellungen (Multi-User-fähig)
* **Projekt-Metadaten (Nextcloud-kompatibel):** Pro Jahresordner eine `.abrechnung_meta.json`. Keine zentrale SQLite-Datenbank im Nextcloud-Ordner, um Sync-Konflikte zu vermeiden.
* **Lokale App-Einstellungen (pro Gerät/Mitarbeiter):**
  * **Nutzerprofil:** Vor- und Nachname, Adresse, Bankverbindung (IBAN/BIC), hochgeladene Unterschrift (PNG mit transparentem Hintergrund).
  * **Pfade:** Standard-Wurzelordner (`/Abrechnung`) sowie konfigurierbare Pfade/Namen für die drei Ausgabeordner (`Barabrechnungen`, `Barvorschussabrechnungen`, `Quittungen`).
  * **KI-Einstellungen:** Anbieter-Auswahl, API-Key, Modellname, Test-Button.
  * **Verhalten:** Toggle „Kostenstelle & Unterschrift auch bei Quittungen drucken“, Toggle „Originaldateien nach Abrechnung automatisch umbenennen“.
