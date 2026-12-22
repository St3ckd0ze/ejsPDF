import { CheckCircle2, ExternalLink, FileDown, FolderOpen, Loader2, X } from 'lucide-react';

interface ExportBarProps {
  selectedDocsCount: number;
  selectedPagesCount: number;
  isMerging: boolean;
  lastSavedPath: string | null;
  isElectron: boolean;
  onMergeAndSave: () => void;
  onOpenSavedPdf: () => void;
  onShowInFolder: () => void;
  onDismissSuccess: () => void;
}

export function ExportBar({
  selectedDocsCount,
  selectedPagesCount,
  isMerging,
  lastSavedPath,
  isElectron,
  onMergeAndSave,
  onOpenSavedPdf,
  onShowInFolder,
  onDismissSuccess,
}: ExportBarProps) {
  return (
    <footer className="sticky bottom-3 z-20 rounded-2xl border border-slate-200 bg-white/95 shadow-lg backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
      <div className="px-5 py-3.5">
        {lastSavedPath && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-200">
            <div className="flex min-w-0 items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span className="truncate font-medium">
                PDF erfolgreich gespeichert: <code className="text-xs">{lastSavedPath}</code>
              </span>
            </div>

            <div className="flex items-center gap-2">
              {isElectron && (
                <>
                  <button
                    type="button"
                    onClick={onOpenSavedPdf}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>PDF öffnen</span>
                  </button>
                  <button
                    type="button"
                    onClick={onShowInFolder}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-200"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>Im Ordner zeigen</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={onDismissSuccess}
                title="Hinweis schließen"
                className="rounded-lg p-1 text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-slate-600 dark:text-slate-300">
            {selectedPagesCount > 0 ? (
              <span>
                <strong className="font-semibold text-slate-900 dark:text-white">
                  {selectedDocsCount} {selectedDocsCount === 1 ? 'Dokument' : 'Dokumente'}
                </strong>{' '}
                ·{' '}
                <strong className="font-semibold text-brand-600 dark:text-brand-400">
                  {selectedPagesCount} {selectedPagesCount === 1 ? 'Seite' : 'Seiten'}
                </strong>{' '}
                ausgewählt
              </span>
            ) : (
              <span className="text-slate-400 dark:text-slate-500">
                Wähle einen Ordner oder ziehe PDFs / Bilder hierher
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onMergeAndSave}
            disabled={isMerging || selectedPagesCount === 0}
            className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isMerging ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileDown className="h-4 w-4" />
            )}
            <span>
              {isMerging
                ? selectedDocsCount <= 1
                  ? 'PDF wird gespeichert...'
                  : 'PDFs werden zusammengeführt...'
                : selectedDocsCount <= 1
                  ? 'PDF speichern'
                  : 'PDFs zusammenführen & speichern'}
            </span>
          </button>
        </div>
      </div>
    </footer>
  );
}
