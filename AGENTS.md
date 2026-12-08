# AGENTS.md – AI-Kontext & Arbeitsanweisungen für ejsPDF

Dieses Repository enthält **ejsPDF**, eine plattformübergreifende Desktop-App (macOS `.app`/`.dmg` & Windows `.exe`) zum strukturierten Zusammenführen von PDFs und Belegen mit geplanter Beleg-Analyse (Beträge, Warengruppen/Zweck) und Deckblatt-Zusammenfassung.

## Pflichtlektüre vor jeder Änderung
Lies zu Beginn jeder neuen Session zuerst folgende Gedächtnis- und Planungsdateien:
1. [`docs/MEMORY.md`](docs/MEMORY.md) – Alle Produktentscheidungen, Benutzeranforderungen und das Langzeitgedächtnis (inkl. wichtiger Details zu Phase 2 & 3).
2. [`docs/ROADMAP.md`](docs/ROADMAP.md) – Aktueller Status aller Meilensteine und Aufgaben.
3. [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) – Technischer Aufbau, IPC-Schnittstellen, PDF-Engine und vorbereitete Datenmodelle.

## Wichtige Befehle
- `npm run dev` – Startet Vite + Electron im Entwicklungsmodus
- `npm run build` – TypeScript-Check, Vite-Build und Electron-Kompilierung
- `npm run test:run` – Führt alle Unit-Tests (Vitest) aus
- `npm run dist:mac` – Baut macOS `.dmg` / `.zip`
- `npm run dist:win` – Baut Windows `.exe` (NSIS + Portable)

## Gedächtnis-Pflege & Git-Workflow
Nach jeder größeren Entscheidung, neuen Anforderung oder Meilenstein-Fertigstellung:
- Aktualisiere [`docs/MEMORY.md`](docs/MEMORY.md) und [`docs/ROADMAP.md`](docs/ROADMAP.md).
- Halte [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) synchron mit der Code-Struktur.
- **Git-Push-Pflicht:** Jede fertiggestellte Version / jeder Feature-Block wird sauber per `git commit` und `git push origin main` nach GitHub gepusht (`Beispiele/` und `.DS_Store` bleiben über `.gitignore` lokal).
