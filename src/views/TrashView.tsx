import { useState } from 'react';
import { AlertTriangle, CheckCircle2, FileText, FolderOpen, RotateCcw, Trash2 } from 'lucide-react';
import type { TrashItem } from '../types/accounting';
import {
  emptyAppTrash,
  purgeAppTrashItem,
  restoreAppTrashItem,
} from '../services/accountingBridge';
import { formatBytes, formatDateShort } from '../services/documentSorting';
import { openFolderInExplorer } from '../services/fileSystemBridge';

interface TrashViewProps {
  items: TrashItem[];
  rootDir: string;
  onRefreshAll: () => Promise<void>;
}

export function TrashView({ items, rootDir, onRefreshAll }: TrashViewProps) {
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleRestore = async (item: TrashItem) => {
    setBusyId(item.id);
    setError(null);
    setFeedback(null);
    try {
      await restoreAppTrashItem(item.id);
      await onRefreshAll();
      setFeedback(`„${item.originalFileName}“ wurde wiederhergestellt.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Datei konnte nicht wiederhergestellt werden.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handlePurge = async (item: TrashItem) => {
    setBusyId(item.id);
    setError(null);
    setFeedback(null);
    try {
      await purgeAppTrashItem(item.id);
      await onRefreshAll();
      setFeedback(`„${item.originalFileName}“ wurde endgültig gelöscht.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Datei konnte nicht gelöscht werden.');
    } finally {
      setBusyId(null);
    }
  };

  const handleEmptyAll = async () => {
    setBusyId('ALL');
    setError(null);
    setFeedback(null);
    try {
      const removedCount = await emptyAppTrash();
      setConfirmEmpty(false);
      await onRefreshAll();
      setFeedback(`Papierkorb geleert (${removedCount} Datei(en) endgültig entfernt).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Papierkorb konnte nicht geleert werden.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Papierkorb
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>
              Gelöschte Belege liegen sicher in{' '}
              <code>{rootDir ? `${rootDir}/_Papierkorb` : '_Papierkorb'}</code> und werden beim
              Abrechnungs-Scan ignoriert, bis du den Papierkorb leerst.
            </span>
            {rootDir && (
              <button
                type="button"
                onClick={() =>
                  void openFolderInExplorer(
                    rootDir.endsWith('/') || rootDir.endsWith('\\')
                      ? `${rootDir}_Papierkorb`
                      : `${rootDir}/_Papierkorb`,
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <FolderOpen className="h-3 w-3" />
                <span>Ordner öffnen</span>
              </button>
            )}
          </div>
        </div>

        {items.length > 0 && (
          <div className="flex items-center gap-2">
            {confirmEmpty ? (
              <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 dark:border-rose-900/60 dark:bg-rose-950/40">
                <span className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                  Alle {items.length} Dateien endgültig löschen?
                </span>
                <button
                  type="button"
                  disabled={busyId === 'ALL'}
                  onClick={() => void handleEmptyAll()}
                  className="rounded-lg bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  Ja, endgültig leeren
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmEmpty(false)}
                  className="rounded-lg bg-white px-2.5 py-1 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Abbrechen
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmEmpty(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-rose-700"
              >
                <Trash2 className="h-4 w-4" />
                <span>Papierkorb leeren ({items.length})</span>
              </button>
            )}
          </div>
        )}
      </div>

      {feedback && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/70 p-14 text-center dark:border-slate-800 dark:bg-slate-900/50">
          <Trash2 className="mb-3 h-10 w-10 text-slate-400" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            Der Papierkorb ist leer
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Gelöschte Belege aus Projekten landen zuerst hier, damit du sie jederzeit zurückholen
            kannst.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => (
            <article
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400">
                  <FileText className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                    {item.originalFileName}
                  </p>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    Aus: {item.category} / {item.projectDisplayName} ({item.year}) · {item.bucket} ·{' '}
                    {formatBytes(item.sizeBytes)} · Gelöscht am{' '}
                    {formatDateShort(Date.parse(item.deletedAt))}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => void handleRestore(item)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Wiederherstellen</span>
                </button>
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => void handlePurge(item)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Endgültig löschen</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
