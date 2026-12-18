import { useState } from 'react';
import {
  ExternalLink,
  FolderOpen,
  History,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import clsx from 'clsx';
import type { BillingHistoryEntry, BillingMode, UndoBillingResult } from '../../types/accounting';
import { formatEuro } from '../../utils/currency';
import { useToast } from './ToastContext';

interface BillingHistoryCardProps {
  entries: BillingHistoryEntry[];
  title?: string;
  onUndoBilling: (historyId: string) => Promise<UndoBillingResult>;
}

const MODE_BADGE: Record<BillingMode, { label: string; cls: string }> = {
  BAAB: {
    label: 'BAAB',
    cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200',
  },
  BAVO: {
    label: 'BAVO',
    cls: 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200',
  },
  QUITTUNG: {
    label: 'Quittung',
    cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200',
  },
};

export function BillingHistoryCard({
  entries,
  title = 'Fertige Abrechnungen (rückgängig machbar)',
  onUndoBilling,
}: BillingHistoryCardProps) {
  const toast = useToast();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (entries.length === 0 && !feedback) {
    return null;
  }

  const handleConfirmUndo = async (entry: BillingHistoryEntry) => {
    setBusyId(entry.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await onUndoBilling(entry.id);
      setConfirmId(null);
      const msg = `„${entry.pdfFileName}“ vollständig rückgängig gemacht: ${res.deletedFiles.length} Ausgabedatei(en) gelöscht, ${res.restoredReceiptsCount} Beleg(e) auf offen gesetzt${res.renamedBackCount > 0 ? ` (${res.renamedBackCount} wieder umbenannt)` : ''}.`;
      setFeedback(msg);
      toast.success(msg, 'Rückgängig gemacht');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Abrechnung konnte nicht rückgängig gemacht werden.';
      setError(msg);
      toast.error(msg);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-brand-600 dark:text-brand-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
        </div>
        <span className="text-[11px] text-slate-400 dark:text-slate-500">
          Löscht PDF/Excel &amp; setzt alle enthaltenen Belege in einem Schritt wieder auf offen
        </span>
      </div>

      {feedback && (
        <div className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          {feedback}
        </div>
      )}

      {error && (
        <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          {error}
        </div>
      )}

      {entries.length > 0 && (
        <div className="space-y-2">
          {entries.map((entry) => {
            const badge = MODE_BADGE[entry.mode];
            const isConfirming = confirmId === entry.id;
            const isBusy = busyId === entry.id;
            const dateStr = new Date(entry.createdAt).toLocaleString('de-DE', {
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/50"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={clsx('rounded-full px-2 py-0.5 text-[10px] font-bold', badge.cls)}>
                      {badge.label}
                    </span>
                    <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                      {entry.pdfFileName}
                    </span>
                    {entry.projectDisplayName && (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        · {entry.projectDisplayName} {entry.year ? `(${entry.year})` : ''}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{dateStr}</span>
                    <span>·</span>
                    <span>{entry.billedCount} Belege</span>
                    <span>·</span>
                    <strong className="text-slate-700 dark:text-slate-200">
                      {formatEuro(entry.totalAmount)}
                    </strong>
                    {entry.excelPath && <span>· inkl. Excel</span>}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {entry.pdfExists && window.ejsApi?.isElectron && (
                    <>
                      <button
                        type="button"
                        onClick={() => void window.ejsApi?.openPath(entry.pdfPath)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>Öffnen</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void window.ejsApi?.showInFolder(entry.pdfPath)}
                        title="Im Ordner zeigen"
                        className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}

                  {isConfirming ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleConfirmUndo(entry)}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                      >
                        {isBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                        <span>Endgültig rückgängig</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmId(null)}
                        className="rounded-lg bg-slate-200 px-2 py-1 text-xs text-slate-700 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-300"
                      >
                        Abbrechen
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmId(entry.id)}
                      title="Export-PDF/Excel löschen, erledigt_-Präfix entfernen & Belege wieder auf offen setzen"
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Rückgängig</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
