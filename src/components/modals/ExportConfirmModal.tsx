import { useEffect, useState } from 'react';
import { FileDown, FileSpreadsheet, Info, Loader2, X } from 'lucide-react';
import type { BillingMode } from '../../types/accounting';
import { formatEuro } from '../../utils/currency';
import { sanitizeOutputFileBase } from '../../utils/billingFileName';

interface ExportConfirmModalProps {
  isOpen: boolean;
  mode: BillingMode;
  suggestedFileName: string;
  targetFolderDisplay: string;
  activeCount: number;
  totalAmount: number;
  exportExcel: boolean;
  onExportExcelChange: (val: boolean) => void;
  isExporting: boolean;
  onClose: () => void;
  onConfirm: (options: { fileNameBase: string; skipCoverSheet: boolean }) => Promise<void>;
}

export function ExportConfirmModal({
  isOpen,
  mode,
  suggestedFileName,
  targetFolderDisplay,
  activeCount,
  totalAmount,
  exportExcel,
  onExportExcelChange,
  isExporting,
  onClose,
  onConfirm,
}: ExportConfirmModalProps) {
  const [fileNameInput, setFileNameInput] = useState(suggestedFileName);
  const [skipCoverSheet, setSkipCoverSheet] = useState(
    activeCount === 1 && mode === 'QUITTUNG',
  );

  useEffect(() => {
    if (!isOpen) return;
    setFileNameInput(suggestedFileName);
    setSkipCoverSheet(activeCount === 1 && mode === 'QUITTUNG');
  }, [activeCount, isOpen, mode, suggestedFileName]);

  useEffect(() => {
    if (!isOpen || isExporting) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isExporting, isOpen, onClose]);

  if (!isOpen) return null;

  const cleanPreviewBase = sanitizeOutputFileBase(fileNameInput) || suggestedFileName;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onConfirm({
      fileNameBase: cleanPreviewBase,
      skipCoverSheet: activeCount === 1 ? skipCoverSheet : false,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
              <FileDown className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Abrechnung benennen & generieren
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {activeCount} {activeCount === 1 ? 'Beleg' : 'Belege'} · Gesamtsumme{' '}
                <strong>{formatEuro(totalAmount)}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="export-filename-input"
              className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Möchtest du die Abrechnung so nennen?
            </label>
            <input
              id="export-filename-input"
              type="text"
              value={fileNameInput}
              onChange={(e) => setFileNameInput(e.target.value)}
              required
              autoFocus
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
            <div className="mt-2 space-y-1 rounded-xl bg-slate-100 px-3 py-2 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <p className="truncate">
                Ordner: <code>{targetFolderDisplay}</code>
              </p>
              <p className="truncate">
                PDF-Datei: <code className="font-semibold">{cleanPreviewBase}.pdf</code>
              </p>
              {exportExcel && (
                <p className="truncate">
                  Excel-Datei: <code className="font-semibold">{cleanPreviewBase}.xlsx</code>
                </p>
              )}
            </div>
          </div>

          {activeCount === 1 && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs dark:border-slate-700 dark:bg-slate-800/70">
              <input
                type="checkbox"
                checked={skipCoverSheet}
                onChange={(e) => setSkipCoverSheet(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              <div className="space-y-0.5">
                <span className="font-semibold text-slate-900 dark:text-white">
                  Übersichts-Deckblatt weglassen (nur 1 Beleg)
                </span>
                <p className="flex items-start gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <Info className="mt-0.5 h-3 w-3 shrink-0" />
                  <span>
                    {mode === 'QUITTUNG'
                      ? 'Bei einer einzelnen Rechnung ist keine separate Posten-Übersicht nötig.'
                      : 'Hinweis: Bei BAAB/BAVO stehen IBAN, Anschrift & Erstattungs-Unterschrift sonst nur auf dem Deckblatt.'}
                  </span>
                </p>
              </div>
            </label>
          )}

          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
            <input
              type="checkbox"
              checked={exportExcel}
              onChange={(e) => onExportExcelChange(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            />
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            <span>Übersicht zusätzlich als Excel-Datei (.xlsx) speichern</span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={isExporting}
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={isExporting || activeCount === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              {isExporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileDown className="h-4 w-4" />
              )}
              <span>{isExporting ? 'Erstelle Abrechnung...' : 'Speichern & Generieren'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
