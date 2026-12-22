import { ArrowLeft, Bookmark, CheckCircle2, FileDown, FileText, Image as ImageIcon, Loader2 } from 'lucide-react';
import type { DocumentItem } from '../types/models';

interface ExportSummaryPanelProps {
  documents: DocumentItem[];
  createBookmarks: boolean;
  onToggleCreateBookmarks: () => void;
  isMerging: boolean;
  onMergeAndSave: () => void;
  onBackToSelect: () => void;
}

export function ExportSummaryPanel({
  documents,
  createBookmarks,
  onToggleCreateBookmarks,
  isMerging,
  onMergeAndSave,
  onBackToSelect,
}: ExportSummaryPanelProps) {
  const activeDocs = documents.filter((d) => d.pages.some((p) => p.selected));
  const totalSelectedPages = activeDocs.reduce(
    (sum, doc) => sum + doc.pages.filter((p) => p.selected).length,
    0,
  );

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {activeDocs.length <= 1
                ? 'Übersicht vor dem Speichern'
                : 'Übersicht vor dem Zusammenführen'}
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {activeDocs.length <= 1
                ? `1 Dokument mit insgesamt ${totalSelectedPages} ausgewählten Seiten wird mit deinen Änderungen als neues PDF gespeichert.`
                : `${activeDocs.length} aktive Dokumente mit insgesamt ${totalSelectedPages} ausgewählten Seiten werden in dieser Reihenfolge zusammengeführt.`}
            </p>
          </div>
          <button
            type="button"
            onClick={onBackToSelect}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Auswahl bearbeiten</span>
          </button>
        </div>

        {activeDocs.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Keine aktiven Seiten ausgewählt. Bitte wähle in Schritt 1 mindestens eine Seite aus.
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2.5 pr-4">#</th>
                  <th className="py-2.5 pr-4">Dokument</th>
                  <th className="py-2.5 pr-4">Format</th>
                  <th className="py-2.5 pr-4">Aktive Seiten</th>
                  <th className="py-2.5">Lesezeichen-Titel</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {activeDocs.map((doc, idx) => {
                  const activePages = doc.pages.filter((p) => p.selected);
                  const bookmarkTitle = doc.fileName.replace(/\.[^.]+$/, '');
                  return (
                    <tr key={doc.id} className="text-slate-700 dark:text-slate-300">
                      <td className="py-2.5 pr-4 font-semibold text-slate-500">{idx + 1}</td>
                      <td className="py-2.5 pr-4">
                        <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-white">
                          {doc.fileType === 'pdf' ? (
                            <FileText className="h-4 w-4 text-rose-500" />
                          ) : (
                            <ImageIcon className="h-4 w-4 text-sky-500" />
                          )}
                          <span>{doc.fileName}</span>
                        </div>
                        <div className="text-xs text-slate-400">{doc.relativePath}</div>
                      </td>
                      <td className="py-2.5 pr-4 text-xs">
                        {doc.fileType === 'pdf' ? 'PDF (Original)' : 'Bild → DIN A4'}
                      </td>
                      <td className="py-2.5 pr-4">
                        <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700 dark:bg-brand-950/60 dark:text-brand-300">
                          <CheckCircle2 className="h-3 w-3" />
                          {activePages.length} / {doc.pageCount}
                        </span>
                      </td>
                      <td className="py-2.5 text-xs text-slate-500 dark:text-slate-400">
                        {createBookmarks ? bookmarkTitle : '– (deaktiviert)'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          {activeDocs.length > 1 ? (
            <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={createBookmarks}
                onChange={onToggleCreateBookmarks}
                className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              <Bookmark className="h-4 w-4 text-emerald-600" />
              <span>Automatische PDF-Lesezeichen (Bookmarks) pro Datei einfügen</span>
            </label>
          ) : (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Die Originaldatei bleibt unverändert – es wird eine neue Datei gespeichert.
            </span>
          )}

          <button
            type="button"
            onClick={onMergeAndSave}
            disabled={isMerging || totalSelectedPages === 0}
            className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-700 disabled:opacity-50"
          >
            {isMerging ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileDown className="h-4 w-4" />
            )}
            <span>
              {isMerging
                ? activeDocs.length <= 1
                  ? 'PDF wird gespeichert...'
                  : 'PDFs werden zusammengeführt...'
                : activeDocs.length <= 1
                  ? 'PDF speichern'
                  : 'PDFs zusammenführen & speichern'}
            </span>
          </button>
        </div>
      </section>
    </div>
  );
}
