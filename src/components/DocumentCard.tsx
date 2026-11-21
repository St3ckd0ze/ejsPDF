import { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FileText,
  GripVertical,
  Image as ImageIcon,
  RotateCw,
  Trash2,
  ZoomIn,
} from 'lucide-react';
import clsx from 'clsx';
import type { DocumentItem } from '../types/models';
import { formatBytes, formatDateShort } from '../services/documentSorting';
import { PageThumbnailGrid } from './PageThumbnailGrid';

interface DocumentCardProps {
  doc: DocumentItem;
  index: number;
  totalCount: number;
  isDragOver: boolean;
  onDragStart: (index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (index: number) => void;
  onDragEnd: () => void;
  onMove: (index: number, delta: -1 | 1) => void;
  onToggleExpand: (docId: string) => void;
  onToggleDocSelection: (docId: string) => void;
  onTogglePageSelection: (docId: string, pageNumber: number) => void;
  onRotatePage: (docId: string, pageNumber: number, delta: 90 | -90) => void;
  onRotateAllPages: (docId: string) => void;
  onOpenLightbox: (docId: string, pageNumber: number) => void;
  onRemoveDoc: (docId: string) => void;
}

export function DocumentCard({
  doc,
  index,
  totalCount,
  isDragOver,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onMove,
  onToggleExpand,
  onToggleDocSelection,
  onTogglePageSelection,
  onRotatePage,
  onRotateAllPages,
  onOpenLightbox,
  onRemoveDoc,
}: DocumentCardProps) {
  const checkboxRef = useRef<HTMLInputElement>(null);

  const selectedPagesCount = doc.pages.filter((p) => p.selected).length;
  const allSelected = doc.pages.length > 0 && selectedPagesCount === doc.pages.length;
  const partiallySelected = selectedPagesCount > 0 && selectedPagesCount < doc.pages.length;

  useEffect(() => {
    if (checkboxRef.current) {
      checkboxRef.current.indeterminate = partiallySelected;
    }
  }, [partiallySelected]);

  return (
    <article
      draggable
      onDragStart={() => onDragStart(index)}
      onDragOver={(e) => onDragOver(e, index)}
      onDrop={() => onDrop(index)}
      onDragEnd={onDragEnd}
      className={clsx(
        'rounded-2xl border transition-all',
        isDragOver
          ? 'border-brand-500 ring-2 ring-brand-500/30'
          : selectedPagesCount > 0
            ? 'border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900'
            : 'border-slate-200/80 bg-slate-50/70 opacity-75 dark:border-slate-800/80 dark:bg-slate-900/50',
      )}
    >
      {/* Kopfzeile der Karte */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-3 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
          {/* Drag Handle */}
          <div
            title="Ziehen zum Umsortieren"
            className="cursor-grab text-slate-400 hover:text-slate-600 active:cursor-grabbing dark:text-slate-500 dark:hover:text-slate-300"
          >
            <GripVertical className="h-5 w-5" />
          </div>

          {/* Position */}
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-xs font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {index + 1}
          </span>

          {/* Checkbox für ganzes Dokument */}
          <input
            ref={checkboxRef}
            type="checkbox"
            checked={allSelected}
            onChange={() => onToggleDocSelection(doc.id)}
            title={allSelected ? 'Alle Seiten abwählen' : 'Alle Seiten auswählen'}
            className="h-4 w-4 cursor-pointer rounded border-slate-300 text-brand-600 focus:ring-brand-500 dark:border-slate-600 dark:bg-slate-800"
          />

          {/* Typ-Icon */}
          <div
            className={clsx(
              'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
              doc.fileType === 'pdf'
                ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400'
                : 'bg-sky-50 text-sky-600 dark:bg-sky-950/50 dark:text-sky-400',
            )}
          >
            {doc.fileType === 'pdf' ? (
              <FileText className="h-5 w-5" />
            ) : (
              <ImageIcon className="h-5 w-5" />
            )}
          </div>

          {/* Dateiname & Metadaten */}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                {doc.fileName}
              </h3>

              <span
                className={clsx(
                  'rounded-full px-2 py-0.5 text-[11px] font-semibold',
                  doc.fileType === 'pdf'
                    ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    : 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300',
                )}
              >
                {doc.fileType === 'pdf' ? 'PDF' : 'BILD → A4'}
              </span>

              <span
                className={clsx(
                  'rounded-full px-2 py-0.5 text-[11px] font-semibold',
                  selectedPagesCount > 0
                    ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                    : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
                )}
              >
                {selectedPagesCount} von {doc.pageCount} {doc.pageCount === 1 ? 'Seite' : 'Seiten'} aktiv
              </span>
            </div>

            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
              <span className="truncate" title={doc.filePath}>
                {doc.relativePath}
              </span>
              <span>·</span>
              <span>{formatDateShort(doc.mtimeMs)}</span>
              <span>·</span>
              <span>{formatBytes(doc.sizeBytes)}</span>
            </div>

            {doc.error && (
              <div className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-rose-600 dark:text-rose-400">
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>{doc.error}</span>
              </div>
            )}
          </div>
        </div>

        {/* Rechte Aktionsbuttons */}
        <div className="flex items-center gap-1">
          {/* Hoch / Runter */}
          <button
            type="button"
            onClick={() => onMove(index, -1)}
            disabled={index === 0}
            title="Nach oben verschieben"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <ChevronUp className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onMove(index, 1)}
            disabled={index === totalCount - 1}
            title="Nach unten verschieben"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <ChevronDown className="h-4 w-4" />
          </button>

          <div className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-700" />

          {/* Großvorschau */}
          <button
            type="button"
            onClick={() => onOpenLightbox(doc.id, 1)}
            title="Große Detail-Vorschau öffnen"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-brand-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-brand-400"
          >
            <ZoomIn className="h-4 w-4" />
          </button>

          {/* Alle Seiten 90° drehen */}
          <button
            type="button"
            onClick={() => onRotateAllPages(doc.id)}
            title="Alle Seiten dieses Dokuments um 90° drehen"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <RotateCw className="h-4 w-4" />
          </button>

          {/* Seiten aufklappen */}
          <button
            type="button"
            onClick={() => onToggleExpand(doc.id)}
            className={clsx(
              'inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
              doc.isExpanded
                ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700',
            )}
          >
            {doc.isExpanded ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
            <span>Seiten</span>
          </button>

          {/* Entfernen */}
          <button
            type="button"
            onClick={() => onRemoveDoc(doc.id)}
            title="Dokument aus der Liste entfernen"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Aufgeklapptes Seiten-Thumbnail-Grid */}
      {doc.isExpanded && (
        <div className="border-t border-slate-100 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40">
          <PageThumbnailGrid
            docId={doc.id}
            pages={doc.pages}
            isLoading={doc.isLoadingPages}
            onTogglePage={onTogglePageSelection}
            onRotatePage={onRotatePage}
            onOpenLightbox={onOpenLightbox}
          />
        </div>
      )}
    </article>
  );
}
