import { Check, Loader2, RotateCcw, RotateCw, ZoomIn } from 'lucide-react';
import clsx from 'clsx';
import type { PageItem } from '../types/models';

interface PageThumbnailGridProps {
  docId: string;
  pages: PageItem[];
  isLoading: boolean;
  onTogglePage: (docId: string, pageNumber: number) => void;
  onRotatePage: (docId: string, pageNumber: number, delta: 90 | -90) => void;
  onOpenLightbox: (docId: string, pageNumber: number) => void;
}

export function PageThumbnailGrid({
  docId,
  pages,
  isLoading,
  onTogglePage,
  onRotatePage,
  onOpenLightbox,
}: PageThumbnailGridProps) {
  if (isLoading && pages.every((p) => !p.thumbnailUrl)) {
    return (
      <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500 dark:text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
        <span>Seitenvorschauen werden gerendert...</span>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
      {pages.map((page) => (
        <div
          key={page.pageNumber}
          className={clsx(
            'group relative flex flex-col overflow-hidden rounded-xl border transition-all',
            page.selected
              ? 'border-brand-300 bg-white shadow-sm dark:border-brand-700 dark:bg-slate-800/80'
              : 'border-slate-200 bg-slate-100/70 opacity-60 dark:border-slate-800 dark:bg-slate-900/50',
          )}
        >
          {/* Vorschaufläche (Klick schaltet Seite an/ab) */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => onTogglePage(docId, page.pageNumber)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onTogglePage(docId, page.pageNumber);
              }
            }}
            className="relative flex aspect-[3/4] cursor-pointer items-center justify-center overflow-hidden bg-slate-100 p-2 dark:bg-slate-950"
          >
            {page.thumbnailUrl ? (
              <img
                src={page.thumbnailUrl}
                alt={`Seite ${page.pageNumber}`}
                style={{
                  transform: `rotate(${page.rotation}deg)`,
                }}
                className={clsx(
                  'max-h-full max-w-full rounded object-contain shadow-sm transition-transform duration-200',
                  (page.rotation === 90 || page.rotation === 270) && 'scale-75',
                )}
              />
            ) : (
              <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
            )}

            {/* Auswahl-Indikator oben links */}
            <span
              className={clsx(
                'absolute left-2 top-2 flex h-6 w-6 items-center justify-center rounded-md border text-xs font-bold shadow-sm transition-colors',
                page.selected
                  ? 'border-brand-600 bg-brand-600 text-white'
                  : 'border-slate-300 bg-white/90 text-transparent dark:border-slate-600 dark:bg-slate-800/90',
              )}
            >
              <Check className="h-3.5 w-3.5" />
            </span>

            {/* Abgewählt-Hinweis */}
            {!page.selected && (
              <span className="absolute rounded-md bg-slate-900/75 px-2 py-0.5 text-[11px] font-semibold text-white">
                Abgewählt
              </span>
            )}

            {/* Lupe oben rechts */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenLightbox(docId, page.pageNumber);
              }}
              title="Große Detail-Vorschau öffnen"
              className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900/75 text-white opacity-90 shadow-sm transition-all hover:scale-105 hover:bg-brand-600 sm:opacity-0 sm:group-hover:opacity-100"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Fußzeile: Seitennummer & Drehen */}
          <div className="flex items-center justify-between border-t border-slate-100 px-2 py-1.5 text-xs dark:border-slate-800">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              S. {page.pageNumber}
              {page.rotation !== 0 && (
                <span className="ml-1 text-[10px] text-brand-600 dark:text-brand-400">
                  ({page.rotation}°)
                </span>
              )}
            </span>

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => onRotatePage(docId, page.pageNumber, -90)}
                title="90° nach links drehen"
                className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onRotatePage(docId, page.pageNumber, 90)}
                title="90° nach rechts drehen"
                className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white"
              >
                <RotateCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
