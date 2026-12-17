import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Loader2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ScannedReceiptItem } from '../../types/accounting';
import { loadReceiptMedia } from '../../services/accountingBridge';
import {
  createImageDataUrl,
  getPdfPageCount,
  renderPdfPageToDataUrl,
} from '../../services/pdfRenderer';

interface ReceiptPreviewModalProps {
  receipt: ScannedReceiptItem | null;
  onClose: () => void;
}

export function ReceiptPreviewModal({ receipt, onClose }: ReceiptPreviewModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [convertedFromHeic, setConvertedFromHeic] = useState(false);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [cachedPdfBytes, setCachedPdfBytes] = useState<Uint8Array | null>(null);

  const renderDocKey = receipt ? `${receipt.id}::${receipt.sha256 || receipt.mtimeMs}` : '';

  useEffect(() => {
    setPageNumber(1);
    setPageCount(1);
    setZoom(1);
    setPreviewUrl(null);
    setCachedPdfBytes(null);
    setConvertedFromHeic(false);
  }, [receipt?.filePath, receipt?.mtimeMs, receipt?.sha256]);

  useEffect(() => {
    if (!receipt) return;

    let cancelled = false;
    setLoading(true);
    setError(null);

    const load = async () => {
      try {
        const media = await loadReceiptMedia(receipt.filePath);
        if (cancelled) return;

        const bytes =
          media.bytes instanceof Uint8Array ? media.bytes : new Uint8Array(media.bytes);
        setConvertedFromHeic(media.convertedFromHeic);

        if (media.mimeType === 'application/pdf') {
          setCachedPdfBytes(bytes);
          const count = await getPdfPageCount(renderDocKey, bytes);
          if (cancelled) return;
          setPageCount(count);
          const rendered = await renderPdfPageToDataUrl(renderDocKey, bytes, 1, 2.0, false);
          if (!cancelled) setPreviewUrl(rendered.dataUrl);
        } else {
          const ext = media.mimeType === 'image/png' ? '.png' : '.jpg';
          setPreviewUrl(createImageDataUrl(bytes, ext));
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Vorschau konnte nicht geladen werden.',
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [receipt, renderDocKey]);

  useEffect(() => {
    if (!receipt || !cachedPdfBytes || pageCount <= 1) return;

    let cancelled = false;
    setLoading(true);

    const renderPage = async () => {
      try {
        const rendered = await renderPdfPageToDataUrl(
          renderDocKey,
          cachedPdfBytes,
          pageNumber,
          2.0,
          false,
        );
        if (!cancelled) setPreviewUrl(rendered.dataUrl);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Seite konnte nicht gerendert werden.',
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void renderPage();
    return () => {
      cancelled = true;
    };
  }, [cachedPdfBytes, pageCount, pageNumber, receipt, renderDocKey]);

  useEffect(() => {
    if (!receipt) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft' && pageNumber > 1) {
        setPageNumber((p) => Math.max(1, p - 1));
      } else if (e.key === 'ArrowRight' && pageNumber < pageCount) {
        setPageNumber((p) => Math.min(pageCount, p + 1));
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose, pageCount, pageNumber, receipt]);

  if (!receipt) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/90 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Beleg-Vorschau"
    >
      {/* Top-Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/95 px-4 py-3 text-white">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-sm font-semibold">{receipt.fileName}</h3>
            <span className="rounded bg-brand-900/70 px-2 py-0.5 text-xs font-semibold text-brand-200">
              {receipt.projectDisplayName} ({receipt.year}) · KSt. {receipt.costCenter || '–'}
            </span>
            {convertedFromHeic && (
              <span className="rounded bg-sky-900/70 px-2 py-0.5 text-xs font-semibold text-sky-200">
                HEIC → JPEG
              </span>
            )}
            {pageCount > 1 && (
              <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                Seite {pageNumber} von {pageCount}
              </span>
            )}
          </div>
          <p className="truncate text-xs text-slate-400">{receipt.filePath}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Zoom */}
          <div className="flex items-center rounded-lg border border-slate-700 bg-slate-800">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              className="px-2.5 py-1.5 text-slate-200 hover:bg-slate-700"
              title="Verkleinern"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="border-x border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
              className="px-2.5 py-1.5 text-slate-200 hover:bg-slate-700"
              title="Vergrößern"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
          </div>

          {window.ejsApi?.isElectron && (
            <button
              type="button"
              onClick={() => void window.ejsApi?.showInFolder(receipt.filePath)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Im Ordner</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-800 p-2 text-slate-300 hover:bg-slate-700 hover:text-white"
            title="Schließen (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="relative flex flex-1 items-center justify-center overflow-auto p-6">
        {pageCount > 1 && (
          <>
            <button
              type="button"
              onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
              disabled={pageNumber <= 1}
              className="fixed left-4 top-1/2 z-10 -translate-y-1/2 rounded-full bg-slate-900/85 p-3 text-white shadow-lg ring-1 ring-white/15 hover:bg-brand-600 disabled:opacity-25"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button
              type="button"
              onClick={() => setPageNumber((p) => Math.min(pageCount, p + 1))}
              disabled={pageNumber >= pageCount}
              className="fixed right-4 top-1/2 z-10 -translate-y-1/2 rounded-full bg-slate-900/85 p-3 text-white shadow-lg ring-1 ring-white/15 hover:bg-brand-600 disabled:opacity-25"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          </>
        )}

        {loading ? (
          <div className="flex flex-col items-center gap-3 text-slate-300">
            <Loader2 className="h-8 w-8 animate-spin text-brand-400" />
            <span className="text-sm">Beleg wird geladen...</span>
          </div>
        ) : error ? (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/60 px-6 py-4 text-sm text-rose-200">
            {error}
          </div>
        ) : previewUrl ? (
          <img
            src={previewUrl}
            alt={receipt.fileName}
            style={{ transform: `scale(${zoom})` }}
            className="max-h-[78vh] max-w-[84vw] rounded-lg bg-white object-contain shadow-2xl transition-transform duration-200"
          />
        ) : null}
      </div>
    </div>
  );
}
