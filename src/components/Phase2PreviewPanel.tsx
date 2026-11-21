import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  CheckCircle2,
  Cpu,
  FileSpreadsheet,
  Receipt,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import type { DocumentItem } from '../types/models';

interface Phase2PreviewPanelProps {
  documents: DocumentItem[];
  onBackToSelect: () => void;
  onGoToExport: () => void;
}

const DEMO_CATEGORIES = [
  'Büromaterial & Technik',
  'Reisekosten & Verpflegung',
  'Baumarkt / Werkzeug',
  'Porto & Versand',
  'Sonstige Betriebsausgaben',
];

export function Phase2PreviewPanel({
  documents,
  onBackToSelect,
  onGoToExport,
}: Phase2PreviewPanelProps) {
  const activeDocs = documents.filter((d) => d.pages.some((p) => p.selected));
  const previewNames =
    activeDocs.length > 0
      ? activeDocs.map((d) => d.fileName)
      : ['Rechnung_Bürobedarf_2026.pdf', 'Quittung_Tankstelle_04.jpg', 'Baumarkt_Bon.pdf'];

  const [sampleIndex, setSampleIndex] = useState(0);
  const [sampleAmount, setSampleAmount] = useState('48,90');
  const [sampleCategory, setSampleCategory] = useState(DEMO_CATEGORIES[0]);
  const [samplePurpose, setSamplePurpose] = useState('Druckerpapier & Ordner für Buchhaltung');

  const currentName = previewNames[sampleIndex % previewNames.length];

  return (
    <div className="space-y-6">
      {/* Info-Banner */}
      <section className="rounded-2xl border border-amber-200 bg-amber-50/80 p-5 dark:border-amber-900/60 dark:bg-amber-950/30">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl space-y-2">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-200/70 px-2.5 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-900/60 dark:text-amber-200">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Geplant für Meilenstein 2 & 3 (Vorschau)</span>
            </div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Automatischer Beleg-Scan, Einzelprüfung & Deckblatt-Übersicht
            </h2>
            <p className="text-sm text-slate-700 dark:text-slate-300">
              Im nächsten Schritt scannt <strong>ejsPDF</strong> einmal alle ausgewählten
              Rechnungen und Quittungen. Danach gehst du sie bequem einzeln durch, siehst links
              den Beleg und rechts den erkannten Gesamtbetrag sowie die Warengruppe/den Zweck,
              kannst Werte sofort korrigieren oder Belege überspringen. Am Ende wird automatisch
              deine Übersichtsliste (nach deiner Vorlage) als erste Seite vor das fertige PDF
              geheftet.
            </p>
          </div>

          <button
            type="button"
            onClick={onBackToSelect}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Zurück zu Schritt 1</span>
          </button>
        </div>

        {/* Vorbereitete Hybrid-Engine Kacheln */}
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-amber-200/80 bg-white/80 p-3 dark:border-slate-800 dark:bg-slate-900/80">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
              <Bot className="h-4 w-4 text-brand-600" />
              <span>Hybrid-KI Schnittstelle</span>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Vorbereitet für Cloud Vision-KI (OpenAI / Gemini API-Key) oder lokales Ollama / OCR
              ohne Datenweitergabe.
            </p>
          </div>
          <div className="rounded-xl border border-amber-200/80 bg-white/80 p-3 dark:border-slate-800 dark:bg-slate-900/80">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
              <Cpu className="h-4 w-4 text-emerald-600" />
              <span>Einzel-Prüfassistent</span>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Jeder Beleg wird einzeln mit seinen erkannten Feldern gezeigt: direkt prüfen,
              anpassen oder überspringen.
            </p>
          </div>
          <div className="rounded-xl border border-amber-200/80 bg-white/80 p-3 dark:border-slate-800 dark:bg-slate-900/80">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
              <FileSpreadsheet className="h-4 w-4 text-indigo-600" />
              <span>Deckblatt nach Vorlage</span>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Nach Abschluss wird deine individuelle Übersichtsliste als Deckblatt vor alle PDFs
              geheftet.
            </p>
          </div>
        </div>
      </section>

      {/* Interaktives Mockup des späteren Einzel-Prüfassistenten */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Receipt className="h-5 w-5 text-brand-600" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Interaktive Design-Vorschau: Beleg {(sampleIndex % previewNames.length) + 1} von{' '}
              {previewNames.length}
            </h3>
          </div>
          <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            Demo-Ansicht (noch ohne KI-Scan)
          </span>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Linke Seite: Beleg-Vorschau Platzhalter */}
          <div className="flex min-h-[260px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center dark:border-slate-700 dark:bg-slate-950/60">
            <Receipt className="mb-3 h-10 w-10 text-slate-400" />
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{currentName}</p>
            <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
              Hier wird später der aktuelle Beleg bzw. die erste Seite der Rechnung groß zum
              Ablesen angezeigt.
            </p>
          </div>

          {/* Rechte Seite: Erkannte & editierbare Felder */}
          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Erkannter Gesamtbetrag (EUR)
              </label>
              <input
                type="text"
                value={sampleAmount}
                onChange={(e) => setSampleAmount(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Warengruppe / Kategorie
              </label>
              <select
                value={sampleCategory}
                onChange={(e) => setSampleCategory(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                {DEMO_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Verwendungszweck (grob wofür)
              </label>
              <input
                type="text"
                value={samplePurpose}
                onChange={(e) => setSamplePurpose(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSampleIndex((i) => i + 1)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                <SkipForward className="h-3.5 w-3.5" />
                <span>Überspringen (Demo)</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSampleIndex((i) => i + 1)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Bestätigen & Nächster</span>
                </button>
                <button
                  type="button"
                  onClick={onGoToExport}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <span>Weiter zum PDF-Export</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
