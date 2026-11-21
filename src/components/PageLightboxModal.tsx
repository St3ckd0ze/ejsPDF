import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RotateCcw,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import clsx from 'clsx';
import type { DocumentItem } from '../types/models';
import { readDocumentBytes } from '../services/fileSystemBridge';
import {
  cacheDocumentBytes,
  createImageDataUrl,
  getCachedDocumentBytes,
  renderPdfPageToDataUrl,
} from '../services/pdfRenderer';

interface PageLightboxModalProps {
  documents: DocumentItem[];
  target: { docId: string; pageNumber: number } | null;
  onClose: () => void;
  onNavigate: (docId: string, pageNumber: number) => void;
  onTogglePage: (docId: string, pageNumber: number) => void;
  onRotatePage: (docId: string, pageNumber: number, delta: 90 | -90) => void;
}

export function PageLightboxModal({
  documents,
  target,
  onClose,
  onNavigate,
  onTogglePage,
  onRotatePage,
}: PageLightboxModalProps) {
  const [zoom, setZoom] = useState(1);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Flache Liste aller Seiten über alle Dokumente für flüssige Vor/Zurück-Navigation
  const flatPages = useMemo(() => {
    const list: { docId: string; pageNumber: number }[] = [];
    for (const doc of documents) {
      for (const page of doc.pages) {
        list.push({ docId: doc.id, pageNumber: page.pageNumber });
      }
    }
    return list;
  }, [documents]);

  const currentIndex = useMemo(() => {
    if (!target) return -1;
    return flatPages.findIndex(
      (p) => p.docId === target.docId && p.pageNumber === target.pageNumber,
    );
  }, [flatPages, target]);

  const currentDoc = useMemo(
    () => (target ? documents.find((d) => d.id === target.docId) : undefined),
    [documents, target],
  );

  const currentPage = useMemo(
    () =>
      currentDoc && target
        ? currentDoc.pages.find((p) => p.pageNumber === target.pageNumber)
        : undefined,
    [currentDoc, target],
  );

  const canGoPrev = currentIndex > 0;
  const canGoNext = currentIndex >= 0 && currentIndex < flatPages.length - 1;

  const goPrev = () => {
    if (canGoPrev) {
      const prev = flatPages[currentIndex - 1];
      onNavigate(prev.docId, prev.pageNumber);
    }
  };

  const goNext = () => {
    if (canGoNext) {
      const next = flatPages[currentIndex + 1];
      onNavigate(next.docId, next.pageNumber);
    }
  };

  useEffect(() => {
    if (!target || !currentDoc) return;

    let cancelled = false;
    setLoading(true);
    setError(null);

    const loadHighRes = async () => {
      try {
        let bytes = getCachedDocumentBytes(currentDoc.id);
        if (!bytes) {
          bytes = await readDocumentBytes(currentDoc.filePath);
          cacheDocumentBytes(currentDoc.id, bytes);
        }

        if (currentDoc.fileType === 'image') {
          const url = createImageDataUrl(bytes, currentDoc.extension);
          if (!cancelled) setImageUrl(url);
        } else {
          const rendered = await renderPdfPageToDataUrl(
            currentDoc.id,
            bytes,
            target.pageNumber,
            2.2,
            false,
          );
          if (!cancelled) setImageUrl(rendered.dataUrl);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Vorschau konnte nicht geladen werden.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadHighRes();
    return () => {
      cancelled = true;
    };
  }, [target?.docId, target?.pageNumber, currentDoc]);

  useEffect(() => {
    if (!target) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === ' ') {
        e.preventDefault();
        onTogglePage(target.docId, target.pageNumber);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        onRotatePage(target.docId, target.pageNumber, 90);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  if (!target || !currentDoc || !currentPage) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/90 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Detail-Vorschau"
    >
      {/* Obere Steuerleiste */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/95 px-4 py-3 text-white">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-sm font-semibold">{currentDoc.fileName}</h3>
            <span className="rounded-md bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
              Seite {currentPage.pageNumber} von {currentDoc.pageCount}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Tasten: ← / → Blättern · Leertaste An-/Abwählen · R Drehen · Esc Schließen
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* An-/Abwählen */}
          <button
            type="button"
            onClick={() => onTogglePage(currentDoc.id, currentPage.pageNumber)}
            className={clsx(
              'inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
              currentPage.selected
                ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                : 'bg-rose-600/90 text-white hover:bg-rose-500',
            )}
          >
            <Check className="h-3.5 w-3.5" />
            <span>{currentPage.selected ? 'Seite eingeschlossen' : 'Seite abgewählt (klicken zum Einschließen)'}</span>
          </button>

          {/* Drehen */}
          <div className="flex items-center rounded-lg border border-slate-700 bg-slate-800">
            <button
              type="button"
              onClick={() => onRotatePage(currentDoc.id, currentPage.pageNumber, -90)}
              title="90° links drehen"
              className="px-2.5 py-1.5 text-slate-200 hover:bg-slate-700"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <span className="border-x border-slate-700 px-2 text-xs text-slate-300">
              {currentPage.rotation}°
            </span>
            <button
              type="button"
              onClick={() => onRotatePage(currentDoc.id, currentPage.pageNumber, 90)}
              title="90° rechts drehen"
              className="px-2.5 py-1.5 text-slate-200 hover:bg-slate-700"
            >
              <RotateCw className="h-4 w-4" />
            </button>
          </div>

          {/* Zoom */}
          <div className="flex items-center rounded-lg border border-slate-700 bg-slate-800">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              title="Verkleinern"
              className="px-2.5 py-1.5 text-slate-200 hover:bg-slate-700"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              title="Auf 100% zurücksetzen"
              className="border-x border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
              title="Vergrößern"
              className="px-2.5 py-1.5 text-slate-200 hover:bg-slate-700"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            title="Vorschau schließen (Esc)"
            className="rounded-lg bg-slate-800 p-2 text-slate-300 hover:bg-slate-700 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Hauptbereich mit Navigationspfeilen */}
      <div className="relative flex flex-1 items-center justify-center overflow-auto p-6">
        <button
          type="button"
          onClick={goPrev}
          disabled={!canGoPrev}
          title="Vorherige Seite (Pfeil links)"
          className="fixed left-4 top-1/2 z-10 -translate-y-1/2 rounded-full bg-slate-900/85 p-3 text-white shadow-lg ring-1 ring-white/15 transition hover:bg-brand-600 disabled:opacity-25"
        >
          <ChevronLeft className="h-6 w-6" />
        </button>

        {loading ? (
          <div className="flex flex-col items-center gap-3 text-slate-300">
            <Loader2 className="h-8 w-8 animate-spin text-brand-400" />
            <span className="text-sm">Lade hohe Auflösung...</span>
          </div>
        ) : error ? (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/60 px-6 py-4 text-sm text-rose-200">
            {error}
          </div>
        ) : imageUrl ? (
          <div className="flex items-center justify-center p-8">
            <img
              src={imageUrl}
              alt={`${currentDoc.fileName} – Seite ${currentPage.pageNumber}`}
              style={{
                transform: `scale(${zoom}) rotate(${currentPage.rotation}deg)`,
              }}
              className={clsx(
                'max-h-[75vh] max-w-[82vw] rounded-lg bg-white object-contain shadow-2xl transition-transform duration-200',
                !currentPage.selected && 'opacity-50 ring-4 ring-rose-500/70',
              )}
            />
          </div>
        ) : null}

        <button
          type="button"
          onClick={goNext}
          disabled={!canGoNext}
          title="Nächste Seite (Pfeil rechts)"
          className="fixed right-4 top-1/2 z-10 -translate-y-1/2 rounded-full bg-slate-900/85 p-3 text-white shadow-lg ring-1 ring-white/15 transition hover:bg-brand-600 disabled:opacity-25"
        >
          <ChevronRight className="h-6 w-6" />
        </button>
      </div>
    </div>
  );
}
