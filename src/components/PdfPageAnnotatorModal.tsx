import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eraser,
  Loader2,
  Pipette,
  Plus,
  Stamp,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import clsx from 'clsx';
import type { CostCenterEntry } from '../types/accounting';
import type {
  DocumentItem,
  PageRotation,
  PdfPageAnnotations,
  PdfPageCoverBox,
  PdfPageStamp,
} from '../types/models';
import { readDocumentBytes } from '../services/fileSystemBridge';
import {
  cacheDocumentBytes,
  createImageDataUrl,
  getCachedDocumentBytes,
  renderPdfPageToDataUrl,
} from '../services/pdfRenderer';

export interface AnnotatorPageItem {
  uid: string;
  doc: DocumentItem;
  pageNumber: number;
  rotation: PageRotation;
}

interface PdfPageAnnotatorModalProps {
  isOpen: boolean;
  pages: AnnotatorPageItem[];
  annotationsByUid: Record<string, PdfPageAnnotations>;
  onUpdateAnnotations: (uid: string, next: PdfPageAnnotations) => void;
  signatureDataUrl?: string;
  costCenterEntries: CostCenterEntry[];
  onClose: () => void;
}

const DEFAULT_STAMP_POS = { xPercent: 70, yPercent: 4, scale: 1 };
const MIN_STAMP_SCALE = 0.6;
const MAX_STAMP_SCALE = 2.0;

function clampScale(raw: number): number {
  if (!Number.isFinite(raw)) return 1;
  return Math.max(MIN_STAMP_SCALE, Math.min(MAX_STAMP_SCALE, Math.round(raw * 100) / 100));
}

const EMPTY_ANNOTATIONS: PdfPageAnnotations = { stamps: [], coverBoxes: [] };

export function PdfPageAnnotatorModal({
  isOpen,
  pages,
  annotationsByUid,
  onUpdateAnnotations,
  signatureDataUrl,
  costCenterEntries,
  onClose,
}: PdfPageAnnotatorModalProps) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [toolMode, setToolMode] = useState<'none' | 'draw-cover' | 'pipette'>('none');
  const [activeCoverColor, setActiveCoverColor] = useState('#ffffff');
  const [selectedCoverId, setSelectedCoverId] = useState<string | null>(null);
  const [selectedStampId, setSelectedStampId] = useState<string | null>(null);
  const [costCenterInput, setCostCenterInput] = useState('');
  const [includeSignature, setIncludeSignature] = useState(Boolean(signatureDataUrl));
  const [draftCoverBox, setDraftCoverBox] = useState<{
    xPercent: number;
    yPercent: number;
    widthPercent: number;
    heightPercent: number;
  } | null>(null);

  const pageContainerRef = useRef<HTMLDivElement>(null);
  const pageImageRef = useRef<HTMLImageElement>(null);
  const stampRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const dragStampRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const resizeStampRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origScale: number;
    origW: number;
    origX: number;
    origY: number;
  } | null>(null);
  const drawCoverRef = useRef<{ startX: number; startY: number } | null>(null);
  const moveCoverRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    w: number;
    h: number;
  } | null>(null);
  const resizeCoverRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    x: number;
    y: number;
    origW: number;
    origH: number;
  } | null>(null);

  const uniqueCostCenters = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of costCenterEntries) {
      const code = entry.costCenter.trim();
      if (!code) continue;
      if (!map.has(code)) {
        map.set(code, `${entry.projectName} (${entry.year})`);
      }
    }
    return Array.from(map.entries());
  }, [costCenterEntries]);

  useEffect(() => {
    if (!isOpen) return;
    setActiveIdx((i) => Math.min(Math.max(0, i), Math.max(0, pages.length - 1)));
    setToolMode('none');
    setSelectedCoverId(null);
    setSelectedStampId(null);
    setDraftCoverBox(null);
  }, [isOpen, pages.length]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const activeItem = pages[activeIdx] ?? pages[0] ?? null;
  const activeUid = activeItem?.uid ?? '';
  const activeAnnotations: PdfPageAnnotations =
    (activeUid && annotationsByUid[activeUid]) || EMPTY_ANNOTATIONS;

  useEffect(() => {
    if (!isOpen || !activeItem) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setToolMode('none');
    setSelectedCoverId(null);
    setSelectedStampId(null);
    setDraftCoverBox(null);

    const load = async () => {
      try {
        let bytes = getCachedDocumentBytes(activeItem.doc.id);
        if (!bytes) {
          bytes = await readDocumentBytes(activeItem.doc.filePath);
          cacheDocumentBytes(activeItem.doc.id, bytes);
        }
        if (cancelled) return;

        if (activeItem.doc.fileType === 'pdf') {
          const rendered = await renderPdfPageToDataUrl(
            activeItem.doc.id,
            bytes,
            activeItem.pageNumber,
            2.0,
            false,
            activeItem.rotation,
          );
          if (!cancelled) setPreviewUrl(rendered.dataUrl);
        } else {
          const rawUrl = createImageDataUrl(bytes, activeItem.doc.extension);
          if (activeItem.rotation === 0) {
            if (!cancelled) setPreviewUrl(rawUrl);
          } else {
            const img = new Image();
            img.onload = () => {
              if (cancelled) return;
              const isQuarter = activeItem.rotation === 90 || activeItem.rotation === 270;
              const canvas = document.createElement('canvas');
              canvas.width = isQuarter ? img.naturalHeight : img.naturalWidth;
              canvas.height = isQuarter ? img.naturalWidth : img.naturalHeight;
              const ctx = canvas.getContext('2d');
              if (!ctx) {
                setPreviewUrl(rawUrl);
                return;
              }
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              ctx.save();
              if (activeItem.rotation === 90) {
                ctx.translate(canvas.width, 0);
                ctx.rotate(Math.PI / 2);
              } else if (activeItem.rotation === 180) {
                ctx.translate(canvas.width, canvas.height);
                ctx.rotate(Math.PI);
              } else {
                ctx.translate(0, canvas.height);
                ctx.rotate(-Math.PI / 2);
              }
              ctx.drawImage(img, 0, 0);
              ctx.restore();
              setPreviewUrl(canvas.toDataURL('image/png'));
            };
            img.onerror = () => {
              if (!cancelled) setPreviewUrl(rawUrl);
            };
            img.src = rawUrl;
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Seite konnte nicht geladen werden.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [activeItem, isOpen]);

  if (!isOpen || !activeItem) {
    return null;
  }

  const updateCurrent = (next: PdfPageAnnotations) => {
    onUpdateAnnotations(activeItem.uid, next);
  };

  const selectedStamp: PdfPageStamp | null =
    activeAnnotations.stamps.find((s) => s.id === selectedStampId) ?? null;

  const handleAddStamp = () => {
    const existing = activeAnnotations.stamps.length;
    const created: PdfPageStamp = {
      id: `tst_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
      costCenter: costCenterInput.trim(),
      includeSignature: Boolean(includeSignature && signatureDataUrl),
      xPercent: DEFAULT_STAMP_POS.xPercent,
      yPercent: Math.min(82, DEFAULT_STAMP_POS.yPercent + existing * 14),
      scale: 1,
    };
    updateCurrent({
      ...activeAnnotations,
      stamps: [...activeAnnotations.stamps, created],
    });
    setSelectedCoverId(null);
    setSelectedStampId(created.id);
  };

  const handleUpdateStamp = (id: string, patch: Partial<PdfPageStamp>) => {
    updateCurrent({
      ...activeAnnotations,
      stamps: activeAnnotations.stamps.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    });
  };

  const handleDeleteStamp = (id: string) => {
    updateCurrent({
      ...activeAnnotations,
      stamps: activeAnnotations.stamps.filter((s) => s.id !== id),
    });
    if (selectedStampId === id) {
      setSelectedStampId(null);
    }
  };

  const handleAddQuickCoverBox = () => {
    const created: PdfPageCoverBox = {
      id: `tcov_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
      xPercent: 38,
      yPercent: 45,
      widthPercent: 24,
      heightPercent: 7,
      color: activeCoverColor,
    };
    updateCurrent({
      ...activeAnnotations,
      coverBoxes: [...activeAnnotations.coverBoxes, created],
    });
    setSelectedStampId(null);
    setSelectedCoverId(created.id);
    setToolMode('none');
  };

  const handleUpdateCoverBox = (id: string, patch: Partial<PdfPageCoverBox>) => {
    updateCurrent({
      ...activeAnnotations,
      coverBoxes: activeAnnotations.coverBoxes.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    });
  };

  const handleDeleteCoverBox = (id: string) => {
    updateCurrent({
      ...activeAnnotations,
      coverBoxes: activeAnnotations.coverBoxes.filter((b) => b.id !== id),
    });
    if (selectedCoverId === id) setSelectedCoverId(null);
  };

  const applyColorChange = (nextColor: string) => {
    setActiveCoverColor(nextColor);
    if (selectedCoverId) {
      handleUpdateCoverBox(selectedCoverId, { color: nextColor });
    }
  };

  const sampleColorAtPoint = (clientX: number, clientY: number): string => {
    const imgEl = pageImageRef.current;
    if (!imgEl || !imgEl.complete || imgEl.naturalWidth === 0) return '#ffffff';
    const rect = imgEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return '#ffffff';
    const relX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const relY = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const canvas = document.createElement('canvas');
    const cw = Math.min(800, imgEl.naturalWidth);
    const ch = Math.min(1150, Math.round((cw / Math.max(1, imgEl.naturalWidth)) * imgEl.naturalHeight));
    canvas.width = Math.max(1, cw);
    canvas.height = Math.max(1, ch);
    const ctx = canvas.getContext('2d');
    if (!ctx) return '#ffffff';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(imgEl, 0, 0, canvas.width, canvas.height);
    const cx = Math.max(0, Math.min(canvas.width - 1, Math.round(relX * (canvas.width - 1))));
    const cy = Math.max(0, Math.min(canvas.height - 1, Math.round(relY * (canvas.height - 1))));
    const data = ctx.getImageData(cx, cy, 1, 1).data;
    const toHex = (n: number) => n.toString(16).padStart(2, '0');
    return `#${toHex(data[0])}${toHex(data[1])}${toHex(data[2])}`;
  };

  const handlePagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pageContainerRef.current) return;
    if (toolMode === 'pipette') {
      e.preventDefault();
      applyColorChange(sampleColorAtPoint(e.clientX, e.clientY));
      setToolMode('none');
      return;
    }
    if (toolMode === 'draw-cover') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const rect = pageContainerRef.current.getBoundingClientRect();
      const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100));
      const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100));
      drawCoverRef.current = { startX: x, startY: y };
      setDraftCoverBox({ xPercent: x, yPercent: y, widthPercent: 0, heightPercent: 0 });
      return;
    }
    setSelectedCoverId(null);
    setSelectedStampId(null);
  };

  const handlePagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawCoverRef.current || !pageContainerRef.current) return;
    const rect = pageContainerRef.current.getBoundingClientRect();
    const curX = Math.max(0, Math.min(100, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100));
    const curY = Math.max(0, Math.min(100, ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100));
    const { startX, startY } = drawCoverRef.current;
    setDraftCoverBox({
      xPercent: Math.min(startX, curX),
      yPercent: Math.min(startY, curY),
      widthPercent: Math.abs(curX - startX),
      heightPercent: Math.abs(curY - startY),
    });
  };

  const handlePagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawCoverRef.current) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    drawCoverRef.current = null;
    if (draftCoverBox && draftCoverBox.widthPercent >= 1 && draftCoverBox.heightPercent >= 1) {
      const created: PdfPageCoverBox = {
        id: `tcov_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
        xPercent: Math.round(draftCoverBox.xPercent * 10) / 10,
        yPercent: Math.round(draftCoverBox.yPercent * 10) / 10,
        widthPercent: Math.round(draftCoverBox.widthPercent * 10) / 10,
        heightPercent: Math.round(draftCoverBox.heightPercent * 10) / 10,
        color: activeCoverColor,
      };
      updateCurrent({
        ...activeAnnotations,
        coverBoxes: [...activeAnnotations.coverBoxes, created],
      });
      setSelectedCoverId(created.id);
      setSelectedStampId(null);
    }
    setDraftCoverBox(null);
    setToolMode('none');
  };

  const baseWidthPx = 600;
  const pageWidthPx = Math.round(baseWidthPx * zoom);
  const pxPerPt = pageWidthPx / 595.28;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Stempel und Abdecken"
    >
      <div className="flex h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Kopfzeile */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Stempel &amp; Abdecken
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Originaldatei bleibt unverändert – Änderungen landen erst beim Speichern im neuen PDF.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700"
            >
              Fertig
            </button>
          </div>
        </div>

        {/* Werkzeugleiste */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 bg-slate-50 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
          {/* Seitennavigation */}
          <div className="flex items-center gap-1.5">
            <div className="flex items-center rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                disabled={activeIdx <= 0}
                onClick={() => setActiveIdx((i) => Math.max(0, i - 1))}
                className="p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="max-w-[210px] truncate px-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                {activeIdx + 1}/{pages.length} · {activeItem.doc.fileName} (S.{activeItem.pageNumber})
              </span>
              <button
                type="button"
                disabled={activeIdx >= pages.length - 1}
                onClick={() => setActiveIdx((i) => Math.min(pages.length - 1, i + 1))}
                className="p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Zoom */}
            <div className="flex items-center rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                className="p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="border-x border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
                className="p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Abdecken & Stempel */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Abdecken */}
            <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-1.5 py-0.5 dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setToolMode((m) => (m === 'draw-cover' ? 'none' : 'draw-cover'))}
                className={clsx(
                  'inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold',
                  toolMode === 'draw-cover'
                    ? 'bg-brand-600 text-white'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700',
                )}
              >
                <Eraser className="h-3 w-3" />
                <span>{toolMode === 'draw-cover' ? 'Aufziehen...' : 'Abdecken'}</span>
              </button>
              <button
                type="button"
                onClick={handleAddQuickCoverBox}
                className="inline-flex items-center gap-0.5 rounded px-1.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <Plus className="h-3 w-3" />
                <span>Feld</span>
              </button>
              <button
                type="button"
                onClick={() => applyColorChange('#ffffff')}
                title="Reinweiß"
                className={clsx(
                  'h-5 w-5 rounded border',
                  activeCoverColor.toLowerCase() === '#ffffff'
                    ? 'border-brand-600 ring-1 ring-brand-500'
                    : 'border-slate-300 dark:border-slate-600',
                )}
                style={{ backgroundColor: '#ffffff' }}
              />
              <input
                type="color"
                value={activeCoverColor}
                onChange={(e) => applyColorChange(e.target.value)}
                aria-label="Abdeckfarbe"
                className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
              />
              <button
                type="button"
                onClick={() => setToolMode((m) => (m === 'pipette' ? 'none' : 'pipette'))}
                title="Farb-Pipette"
                className={clsx(
                  'rounded p-1',
                  toolMode === 'pipette'
                    ? 'bg-brand-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700',
                )}
              >
                <Pipette className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Stempel */}
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-800">
              <input
                type="text"
                list="pdf-tool-cost-centers"
                value={selectedStamp ? selectedStamp.costCenter : costCenterInput}
                onChange={(e) => {
                  if (selectedStamp) {
                    handleUpdateStamp(selectedStamp.id, { costCenter: e.target.value });
                  } else {
                    setCostCenterInput(e.target.value);
                  }
                }}
                placeholder="Kostenstelle"
                className="w-28 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-600 dark:bg-slate-900 dark:text-white"
              />
              <datalist id="pdf-tool-cost-centers">
                {uniqueCostCenters.map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </datalist>

              {signatureDataUrl && (
                <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={selectedStamp ? selectedStamp.includeSignature : includeSignature}
                    onChange={(e) => {
                      if (selectedStamp) {
                        handleUpdateStamp(selectedStamp.id, { includeSignature: e.target.checked });
                      } else {
                        setIncludeSignature(e.target.checked);
                      }
                    }}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600"
                  />
                  <span>Unterschrift</span>
                </label>
              )}

              <button
                type="button"
                onClick={handleAddStamp}
                className="inline-flex items-center gap-1 rounded bg-brand-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-brand-700"
              >
                <Plus className="h-3 w-3" />
                <Stamp className="h-3 w-3" />
                <span>Stempel</span>
              </button>

              {selectedStamp && (
                <>
                  <div className="flex items-center rounded border border-slate-200 bg-slate-50 dark:border-slate-600 dark:bg-slate-900">
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateStamp(selectedStamp.id, {
                          scale: clampScale(selectedStamp.scale - 0.15),
                        })
                      }
                      className="px-1.5 py-0.5 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                    >
                      −
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateStamp(selectedStamp.id, { scale: 1 })}
                      className="border-x border-slate-200 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-slate-600 dark:text-slate-200"
                    >
                      {Math.round(selectedStamp.scale * 100)}%
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateStamp(selectedStamp.id, {
                          scale: clampScale(selectedStamp.scale + 0.15),
                        })
                      }
                      className="px-1.5 py-0.5 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                    >
                      +
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateStamp(selectedStamp.id, {
                        xPercent: DEFAULT_STAMP_POS.xPercent,
                        yPercent: DEFAULT_STAMP_POS.yPercent,
                      })
                    }
                    className="rounded border border-slate-200 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200"
                  >
                    Oben rechts
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteStamp(selectedStamp.id)}
                    className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Entfernen</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Scrollbarer Canvas */}
        <div className="relative flex-1 overflow-auto bg-slate-200/80 p-5 dark:bg-slate-950">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-2 py-24 text-slate-500">
              <Loader2 className="h-7 w-7 animate-spin text-brand-600" />
              <span className="text-xs">Seite wird geladen...</span>
            </div>
          ) : error ? (
            <div className="mx-auto max-w-md rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
              {error}
            </div>
          ) : previewUrl ? (
            <div
              ref={pageContainerRef}
              onPointerDown={handlePagePointerDown}
              onPointerMove={handlePagePointerMove}
              onPointerUp={handlePagePointerUp}
              style={{ width: `${pageWidthPx}px` }}
              className={clsx(
                'relative mx-auto shrink-0 select-none bg-white shadow-xl',
                toolMode !== 'none' && 'cursor-crosshair',
              )}
            >
              <img
                ref={pageImageRef}
                src={previewUrl}
                alt={`${activeItem.doc.fileName} Seite ${activeItem.pageNumber}`}
                draggable={false}
                className="block h-auto w-full rounded bg-white"
              />

              {/* Abdeckfelder */}
              {activeAnnotations.coverBoxes.map((box) => {
                const isSelected = selectedCoverId === box.id;
                return (
                  <div
                    key={box.id}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setSelectedStampId(null);
                      setSelectedCoverId(box.id);
                      e.currentTarget.setPointerCapture(e.pointerId);
                      moveCoverRef.current = {
                        id: box.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        origX: box.xPercent,
                        origY: box.yPercent,
                        w: box.widthPercent,
                        h: box.heightPercent,
                      };
                    }}
                    onPointerMove={(e) => {
                      if (!moveCoverRef.current || moveCoverRef.current.id !== box.id || !pageContainerRef.current) return;
                      const rect = pageContainerRef.current.getBoundingClientRect();
                      const dx = ((e.clientX - moveCoverRef.current.startX) / Math.max(1, rect.width)) * 100;
                      const dy = ((e.clientY - moveCoverRef.current.startY) / Math.max(1, rect.height)) * 100;
                      handleUpdateCoverBox(box.id, {
                        xPercent: Math.round(Math.max(0, Math.min(100 - moveCoverRef.current.w, moveCoverRef.current.origX + dx)) * 10) / 10,
                        yPercent: Math.round(Math.max(0, Math.min(100 - moveCoverRef.current.h, moveCoverRef.current.origY + dy)) * 10) / 10,
                      });
                    }}
                    onPointerUp={(e) => {
                      if (moveCoverRef.current) {
                        try {
                          e.currentTarget.releasePointerCapture(e.pointerId);
                        } catch {
                          // Ignore
                        }
                        moveCoverRef.current = null;
                      }
                    }}
                    style={{
                      left: `${box.xPercent}%`,
                      top: `${box.yPercent}%`,
                      width: `${box.widthPercent}%`,
                      height: `${box.heightPercent}%`,
                      backgroundColor: box.color,
                    }}
                    className={clsx(
                      'group absolute z-[5] cursor-move',
                      isSelected ? 'ring-2 ring-brand-500 ring-offset-1' : 'hover:ring-1 hover:ring-slate-400',
                    )}
                  >
                    <button
                      type="button"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteCoverBox(box.id);
                      }}
                      aria-label="Abdeckfeld löschen"
                      className={clsx(
                        'absolute -right-2 -top-2 flex h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-white shadow',
                        isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
                      )}
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                    <div
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setSelectedCoverId(box.id);
                        e.currentTarget.setPointerCapture(e.pointerId);
                        resizeCoverRef.current = {
                          id: box.id,
                          startX: e.clientX,
                          startY: e.clientY,
                          x: box.xPercent,
                          y: box.yPercent,
                          origW: box.widthPercent,
                          origH: box.heightPercent,
                        };
                      }}
                      onPointerMove={(e) => {
                        if (!resizeCoverRef.current || resizeCoverRef.current.id !== box.id || !pageContainerRef.current) return;
                        e.stopPropagation();
                        const rect = pageContainerRef.current.getBoundingClientRect();
                        const dx = ((e.clientX - resizeCoverRef.current.startX) / Math.max(1, rect.width)) * 100;
                        const dy = ((e.clientY - resizeCoverRef.current.startY) / Math.max(1, rect.height)) * 100;
                        handleUpdateCoverBox(box.id, {
                          widthPercent: Math.round(Math.max(2, Math.min(100 - resizeCoverRef.current.x, resizeCoverRef.current.origW + dx)) * 10) / 10,
                          heightPercent: Math.round(Math.max(1.5, Math.min(100 - resizeCoverRef.current.y, resizeCoverRef.current.origH + dy)) * 10) / 10,
                        });
                      }}
                      onPointerUp={(e) => {
                        if (resizeCoverRef.current) {
                          e.stopPropagation();
                          try {
                            e.currentTarget.releasePointerCapture(e.pointerId);
                          } catch {
                            // Ignore
                          }
                          resizeCoverRef.current = null;
                        }
                      }}
                      className={clsx(
                        'absolute -bottom-1.5 -right-1.5 flex h-3.5 w-3.5 cursor-nwse-resize items-center justify-center rounded-full border border-brand-600 bg-white text-brand-700 shadow',
                        isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
                      )}
                    >
                      <svg viewBox="0 0 10 10" className="h-2 w-2" aria-hidden="true">
                        <path d="M2 8 L8 2 M5 8 L8 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                      </svg>
                    </div>
                  </div>
                );
              })}

              {draftCoverBox && (
                <div
                  style={{
                    left: `${draftCoverBox.xPercent}%`,
                    top: `${draftCoverBox.yPercent}%`,
                    width: `${draftCoverBox.widthPercent}%`,
                    height: `${draftCoverBox.heightPercent}%`,
                    backgroundColor: activeCoverColor,
                  }}
                  className="pointer-events-none absolute z-[6] border border-dashed border-brand-600 opacity-90"
                />
              )}

              {/* Stempel */}
              {activeAnnotations.stamps.map((stamp) => {
                const useSig = Boolean(stamp.includeSignature && signatureDataUrl);
                const s = clampScale(stamp.scale);
                const widthPx = Math.max(56, Math.round(118 * s * pxPerPt));
                const minHeightPx = Math.max(20, Math.round((useSig ? 44 : 24) * s * pxPerPt));
                const fontSizePx = Math.max(7, Number((9.5 * s * pxPerPt).toFixed(1)));
                const sigMaxHeightPx = Math.max(10, Math.round(25 * s * pxPerPt));
                const padY = Math.max(3, Math.round(5 * s * pxPerPt));
                const padX = Math.max(4, Math.round(7 * s * pxPerPt));
                const isSelected = selectedStampId === stamp.id;

                return (
                  <div
                    key={stamp.id}
                    ref={(el) => {
                      if (el) stampRefs.current.set(stamp.id, el);
                      else stampRefs.current.delete(stamp.id);
                    }}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setSelectedCoverId(null);
                      setSelectedStampId(stamp.id);
                      e.currentTarget.setPointerCapture(e.pointerId);
                      dragStampRef.current = {
                        id: stamp.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        origX: stamp.xPercent,
                        origY: stamp.yPercent,
                      };
                    }}
                    onPointerMove={(e) => {
                      if (!dragStampRef.current || dragStampRef.current.id !== stamp.id || !pageContainerRef.current) return;
                      const boxEl = stampRefs.current.get(stamp.id);
                      if (!boxEl) return;
                      const cRect = pageContainerRef.current.getBoundingClientRect();
                      const sRect = boxEl.getBoundingClientRect();
                      const dx = ((e.clientX - dragStampRef.current.startX) / Math.max(1, cRect.width)) * 100;
                      const dy = ((e.clientY - dragStampRef.current.startY) / Math.max(1, cRect.height)) * 100;
                      const maxX = Math.max(0, 100 - (sRect.width / Math.max(1, cRect.width)) * 100);
                      const maxY = Math.max(0, 100 - (sRect.height / Math.max(1, cRect.height)) * 100);
                      handleUpdateStamp(stamp.id, {
                        xPercent: Math.round(Math.max(0, Math.min(maxX, dragStampRef.current.origX + dx)) * 10) / 10,
                        yPercent: Math.round(Math.max(0, Math.min(maxY, dragStampRef.current.origY + dy)) * 10) / 10,
                      });
                    }}
                    onPointerUp={(e) => {
                      if (dragStampRef.current) {
                        try {
                          e.currentTarget.releasePointerCapture(e.pointerId);
                        } catch {
                          // Ignore
                        }
                        dragStampRef.current = null;
                      }
                    }}
                    style={{
                      left: `${stamp.xPercent}%`,
                      top: `${stamp.yPercent}%`,
                      width: `${widthPx}px`,
                      minHeight: `${minHeightPx}px`,
                      padding: `${padY}px ${padX}px`,
                    }}
                    className={clsx(
                      'group absolute z-10 flex cursor-grab flex-col items-center justify-center rounded border border-slate-500 bg-white text-center text-slate-900 shadow-md active:cursor-grabbing',
                      isSelected && 'ring-2 ring-brand-500 ring-offset-1',
                    )}
                  >
                    <button
                      type="button"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteStamp(stamp.id);
                      }}
                      aria-label="Stempel löschen"
                      className={clsx(
                        'absolute -right-2 -top-2 flex h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-white shadow hover:bg-rose-700',
                        isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
                      )}
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>

                    <span
                      style={{ fontSize: `${fontSizePx}px` }}
                      className="max-w-full truncate font-bold leading-tight text-slate-900"
                    >
                      {stamp.costCenter || 'Kostenstelle'}
                    </span>
                    {useSig && signatureDataUrl && (
                      <img
                        src={signatureDataUrl}
                        alt="Unterschrift"
                        draggable={false}
                        style={{ maxHeight: `${sigMaxHeightPx}px` }}
                        className="mt-0.5 max-w-full object-contain"
                      />
                    )}

                    <div
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setSelectedStampId(stamp.id);
                        const boxRect = stampRefs.current.get(stamp.id)?.getBoundingClientRect();
                        e.currentTarget.setPointerCapture(e.pointerId);
                        resizeStampRef.current = {
                          id: stamp.id,
                          startX: e.clientX,
                          startY: e.clientY,
                          origScale: s,
                          origW: boxRect?.width ?? 118,
                          origX: stamp.xPercent,
                          origY: stamp.yPercent,
                        };
                      }}
                      onPointerMove={(e) => {
                        if (!resizeStampRef.current || resizeStampRef.current.id !== stamp.id) return;
                        e.stopPropagation();
                        const dx = e.clientX - resizeStampRef.current.startX;
                        const dy = e.clientY - resizeStampRef.current.startY;
                        const dom = Math.abs(dx) >= Math.abs(dy * 1.8) ? dx : dy * 2.2;
                        const ratio = (resizeStampRef.current.origW + dom) / Math.max(40, resizeStampRef.current.origW);
                        handleUpdateStamp(stamp.id, {
                          scale: clampScale(Math.round(resizeStampRef.current.origScale * ratio * 20) / 20),
                        });
                      }}
                      onPointerUp={(e) => {
                        if (resizeStampRef.current) {
                          e.stopPropagation();
                          try {
                            e.currentTarget.releasePointerCapture(e.pointerId);
                          } catch {
                            // Ignore
                          }
                          resizeStampRef.current = null;
                        }
                      }}
                      className="absolute -bottom-1.5 -right-1.5 flex h-4 w-4 cursor-nwse-resize items-center justify-center rounded-full border border-brand-600 bg-white text-brand-700 shadow"
                    >
                      <svg viewBox="0 0 10 10" className="h-2.5 w-2.5" aria-hidden="true">
                        <path d="M2 8 L8 2 M5 8 L8 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                      </svg>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
