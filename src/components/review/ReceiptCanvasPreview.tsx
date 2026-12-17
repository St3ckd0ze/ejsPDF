import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Loader2,
  Maximize2,
  Minimize2,
  Pipette,
  Plus,
  RotateCcw,
  RotateCw,
  Stamp,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import clsx from 'clsx';
import type {
  CoverBox,
  PageScaleMode,
  ScannedReceiptItem,
  StampPosition,
} from '../../types/accounting';
import { loadReceiptMedia } from '../../services/accountingBridge';
import {
  createImageDataUrl,
  getPdfPageCount,
  renderPdfPageToDataUrl,
} from '../../services/pdfRenderer';

interface ReceiptCanvasPreviewProps {
  receipt: ScannedReceiptItem;
  costCenter: string;
  stampPosition: StampPosition;
  onStampPositionChange: (pos: StampPosition) => void;
  stampEnabled: boolean;
  onStampEnabledChange: (enabled: boolean) => void;
  coverBoxes: CoverBox[];
  onCoverBoxesChange: (boxes: CoverBox[]) => void;
  pageScaleMode: PageScaleMode;
  onPageScaleModeChange: (mode: PageScaleMode) => void;
  showStamp: boolean;
  signatureDataUrl?: string;
  selectedPages?: number[];
  pageRotations?: Record<number, 0 | 90 | 180 | 270>;
  onUpdatePageSettings: (
    selectedPages: number[],
    pageRotations: Record<number, 0 | 90 | 180 | 270>,
  ) => void;
}

const DEFAULT_STAMP_POS: StampPosition = { xPercent: 72, yPercent: 4, scale: 1 };
const MIN_STAMP_SCALE = 0.6;
const MAX_STAMP_SCALE = 2.0;

function clampStampScale(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 1;
  return Math.max(MIN_STAMP_SCALE, Math.min(MAX_STAMP_SCALE, Math.round(value * 100) / 100));
}

export function ReceiptCanvasPreview({
  receipt,
  costCenter,
  stampPosition,
  onStampPositionChange,
  stampEnabled,
  onStampEnabledChange,
  coverBoxes,
  onCoverBoxesChange,
  pageScaleMode,
  onPageScaleModeChange,
  showStamp,
  signatureDataUrl,
  selectedPages,
  pageRotations,
  onUpdatePageSettings,
}: ReceiptCanvasPreviewProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rawImageUrl, setRawImageUrl] = useState<string | null>(null);
  const [convertedFromHeic, setConvertedFromHeic] = useState(false);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);

  const [toolMode, setToolMode] = useState<'none' | 'draw-cover' | 'pipette'>('none');
  const [activeCoverColor, setActiveCoverColor] = useState<string>('#ffffff');
  const [selectedCoverId, setSelectedCoverId] = useState<string | null>(null);
  const [draftCoverBox, setDraftCoverBox] = useState<{
    xPercent: number;
    yPercent: number;
    widthPercent: number;
    heightPercent: number;
  } | null>(null);

  const pageContainerRef = useRef<HTMLDivElement>(null);
  const pageImageRef = useRef<HTMLImageElement>(null);
  const stampBoxRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{
    startX: number;
    startY: number;
    origXPercent: number;
    origYPercent: number;
  } | null>(null);
  const resizeStateRef = useRef<{
    startX: number;
    startY: number;
    origScale: number;
    origWidthPx: number;
  } | null>(null);
  const drawCoverRef = useRef<{
    startXPercent: number;
    startYPercent: number;
  } | null>(null);
  const moveCoverRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origXPercent: number;
    origYPercent: number;
    widthPercent: number;
    heightPercent: number;
  } | null>(null);
  const resizeCoverRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    xPercent: number;
    yPercent: number;
    origWidthPercent: number;
    origHeightPercent: number;
  } | null>(null);

  const renderDocKey = `${receipt.id}::${receipt.sha256 || receipt.mtimeMs}`;

  useEffect(() => {
    setPageNumber(1);
    setPageCount(1);
    setPreviewUrl(null);
    setRawImageUrl(null);
    setPdfBytes(null);
    setConvertedFromHeic(false);
    setNaturalSize(null);
    setError(null);
    setToolMode('none');
    setSelectedCoverId(null);
    setDraftCoverBox(null);
  }, [receipt.filePath, receipt.mtimeMs, receipt.sha256]);

  const activeSelectedPages =
    selectedPages && selectedPages.length > 0
      ? selectedPages
      : Array.from({ length: pageCount }, (_, i) => i + 1);

  const currentPageRotation: 0 | 90 | 180 | 270 = pageRotations?.[pageNumber] ?? 0;
  const isCurrentPageIncluded = activeSelectedPages.includes(pageNumber);

  useEffect(() => {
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
          setRawImageUrl(null);
          setPdfBytes(bytes);
          const count = await getPdfPageCount(renderDocKey, bytes);
          if (!cancelled) setPageCount(count);
        } else {
          setPdfBytes(null);
          const ext = media.mimeType === 'image/png' ? '.png' : '.jpg';
          setRawImageUrl(createImageDataUrl(bytes, ext));
          setPageCount(1);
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
  }, [receipt.filePath, renderDocKey]);

  useEffect(() => {
    if (!rawImageUrl) return;
    if (currentPageRotation === 0) {
      setPreviewUrl(rawImageUrl);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const isQuarter = currentPageRotation === 90 || currentPageRotation === 270;
      const canvas = document.createElement('canvas');
      canvas.width = isQuarter ? img.naturalHeight : img.naturalWidth;
      canvas.height = isQuarter ? img.naturalWidth : img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setPreviewUrl(rawImageUrl);
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      if (currentPageRotation === 90) {
        ctx.translate(canvas.width, 0);
        ctx.rotate(Math.PI / 2);
      } else if (currentPageRotation === 180) {
        ctx.translate(canvas.width, canvas.height);
        ctx.rotate(Math.PI);
      } else if (currentPageRotation === 270) {
        ctx.translate(0, canvas.height);
        ctx.rotate(-Math.PI / 2);
      }
      ctx.drawImage(img, 0, 0);
      ctx.restore();
      setPreviewUrl(canvas.toDataURL('image/png'));
    };
    img.onerror = () => {
      if (!cancelled) setPreviewUrl(rawImageUrl);
    };
    img.src = rawImageUrl;

    return () => {
      cancelled = true;
    };
  }, [currentPageRotation, rawImageUrl]);

  useEffect(() => {
    if (!pdfBytes) return;
    let cancelled = false;
    setLoading(true);

    const renderPage = async () => {
      try {
        const rendered = await renderPdfPageToDataUrl(
          renderDocKey,
          pdfBytes,
          pageNumber,
          2.0,
          false,
          currentPageRotation,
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
  }, [currentPageRotation, pageNumber, pdfBytes, renderDocKey]);

  const toggleCurrentPageIncluded = () => {
    const allPages = Array.from({ length: pageCount }, (_, i) => i + 1);
    const currentSet = new Set(selectedPages ?? allPages);
    if (currentSet.has(pageNumber)) {
      if (currentSet.size <= 1) return;
      currentSet.delete(pageNumber);
    } else {
      currentSet.add(pageNumber);
    }
    onUpdatePageSettings(
      Array.from(currentSet).sort((a, b) => a - b),
      pageRotations ?? {},
    );
  };

  const rotateCurrentPage = (delta: 90 | -90) => {
    const nextAngle = ((currentPageRotation + delta + 360) % 360) as 0 | 90 | 180 | 270;
    const allPages = Array.from({ length: pageCount }, (_, i) => i + 1);
    onUpdatePageSettings(selectedPages ?? allPages, {
      ...(pageRotations ?? {}),
      [pageNumber]: nextAngle,
    });
  };

  const handleStampPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origXPercent: stampPosition.xPercent,
      origYPercent: stampPosition.yPercent,
    };
  };

  const handleStampPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current || !pageContainerRef.current || !stampBoxRef.current) return;
    const containerRect = pageContainerRef.current.getBoundingClientRect();
    const stampRect = stampBoxRef.current.getBoundingClientRect();
    if (containerRect.width <= 0 || containerRect.height <= 0) return;

    const deltaXPercent = ((e.clientX - dragStateRef.current.startX) / containerRect.width) * 100;
    const deltaYPercent = ((e.clientY - dragStateRef.current.startY) / containerRect.height) * 100;

    const maxX = Math.max(0, 100 - (stampRect.width / containerRect.width) * 100);
    const maxY = Math.max(0, 100 - (stampRect.height / containerRect.height) * 100);

    const nextX = Math.min(maxX, Math.max(0, dragStateRef.current.origXPercent + deltaXPercent));
    const nextY = Math.min(maxY, Math.max(0, dragStateRef.current.origYPercent + deltaYPercent));

    const stampScale = clampStampScale(stampPosition.scale);

    onStampPositionChange({
      xPercent: Math.round(nextX * 10) / 10,
      yPercent: Math.round(nextY * 10) / 10,
      scale: stampScale,
    });
  };

  const handleStampPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current) {
      e.currentTarget.releasePointerCapture(e.pointerId);
      dragStateRef.current = null;
    }
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const boxRect = stampBoxRef.current?.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeStateRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origScale: clampStampScale(stampPosition.scale),
      origWidthPx: boxRect?.width ?? 118,
    };
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!resizeStateRef.current || !pageContainerRef.current) return;
    e.stopPropagation();
    const { startX, startY, origScale, origWidthPx } = resizeStateRef.current;
    const deltaX = e.clientX - startX;
    const deltaY = e.clientY - startY;
    const dominantDelta = Math.abs(deltaX) >= Math.abs(deltaY * 1.8) ? deltaX : deltaY * 2.2;
    const ratio = (origWidthPx + dominantDelta) / Math.max(40, origWidthPx);
    const nextScale = clampStampScale(Math.round(origScale * ratio * 20) / 20);

    const containerRect = pageContainerRef.current.getBoundingClientRect();
    const scaleFactor = nextScale / origScale;
    const predictedW = origWidthPx * scaleFactor;
    const predictedH = (stampBoxRef.current?.getBoundingClientRect().height ?? 44) * scaleFactor;
    const maxX =
      containerRect.width > 0
        ? Math.max(0, 100 - (predictedW / containerRect.width) * 100)
        : 92;
    const maxY =
      containerRect.height > 0
        ? Math.max(0, 100 - (predictedH / containerRect.height) * 100)
        : 92;

    onStampPositionChange({
      xPercent: Math.round(Math.min(maxX, Math.max(0, stampPosition.xPercent)) * 10) / 10,
      yPercent: Math.round(Math.min(maxY, Math.max(0, stampPosition.yPercent)) * 10) / 10,
      scale: nextScale,
    });
  };

  const handleResizePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (resizeStateRef.current) {
      e.stopPropagation();
      e.currentTarget.releasePointerCapture(e.pointerId);
      resizeStateRef.current = null;
    }
  };

  const adjustStampScale = (nextScaleRaw: number) => {
    const nextScale = clampStampScale(nextScaleRaw);
    onStampPositionChange({
      xPercent: stampPosition.xPercent,
      yPercent: stampPosition.yPercent,
      scale: nextScale,
    });
  };

  const applyColorChange = (nextColor: string) => {
    setActiveCoverColor(nextColor);
    if (selectedCoverId) {
      onCoverBoxesChange(
        coverBoxes.map((b) => (b.id === selectedCoverId ? { ...b, color: nextColor } : b)),
      );
    }
  };

  const sampleColorAtClientPoint = (clientX: number, clientY: number): string => {
    const imgEl = pageImageRef.current;
    if (!imgEl || !imgEl.complete || imgEl.naturalWidth === 0) return '#ffffff';
    const imgRect = imgEl.getBoundingClientRect();
    if (
      clientX < imgRect.left ||
      clientX > imgRect.right ||
      clientY < imgRect.top ||
      clientY > imgRect.bottom ||
      imgRect.width <= 0 ||
      imgRect.height <= 0
    ) {
      return '#ffffff';
    }

    const relX = Math.max(0, Math.min(1, (clientX - imgRect.left) / imgRect.width));
    const relY = Math.max(0, Math.min(1, (clientY - imgRect.top) / imgRect.height));

    const canvas = document.createElement('canvas');
    const cw = Math.min(800, imgEl.naturalWidth);
    const ch = Math.min(
      1150,
      Math.round((cw / Math.max(1, imgEl.naturalWidth)) * imgEl.naturalHeight),
    );
    canvas.width = Math.max(1, cw);
    canvas.height = Math.max(1, ch);

    const ctx = canvas.getContext('2d');
    if (!ctx) return '#ffffff';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(imgEl, 0, 0, canvas.width, canvas.height);

    const cx = Math.max(0, Math.min(canvas.width - 1, Math.round(relX * (canvas.width - 1))));
    const cy = Math.max(0, Math.min(canvas.height - 1, Math.round(relY * (canvas.height - 1))));
    const x0 = Math.max(0, cx - 1);
    const y0 = Math.max(0, cy - 1);
    const sw = Math.min(3, canvas.width - x0);
    const sh = Math.min(3, canvas.height - y0);
    const data = ctx.getImageData(x0, y0, sw, sh).data;

    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    const count = Math.max(1, sw * sh);
    for (let i = 0; i < data.length; i += 4) {
      rSum += data[i];
      gSum += data[i + 1];
      bSum += data[i + 2];
    }
    const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n / count))).toString(16).padStart(2, '0');
    return `#${toHex(rSum)}${toHex(gSum)}${toHex(bSum)}`;
  };

  const handleAddQuickCoverBox = () => {
    const newBox: CoverBox = {
      id: `cov_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
      page: pageNumber,
      xPercent: 38,
      yPercent: 45,
      widthPercent: 24,
      heightPercent: 7,
      color: activeCoverColor,
    };
    onCoverBoxesChange([...coverBoxes, newBox]);
    setSelectedCoverId(newBox.id);
    setToolMode('none');
  };

  const handleDeleteCoverBox = (id: string) => {
    onCoverBoxesChange(coverBoxes.filter((b) => b.id !== id));
    if (selectedCoverId === id) setSelectedCoverId(null);
  };

  const handlePagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pageContainerRef.current) return;
    if (toolMode === 'pipette') {
      e.preventDefault();
      const sampled = sampleColorAtClientPoint(e.clientX, e.clientY);
      applyColorChange(sampled);
      setToolMode('none');
      return;
    }

    if (toolMode === 'draw-cover') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const rect = pageContainerRef.current.getBoundingClientRect();
      const xPct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100));
      const yPct = Math.max(0, Math.min(100, ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100));
      drawCoverRef.current = { startXPercent: xPct, startYPercent: yPct };
      setDraftCoverBox({ xPercent: xPct, yPercent: yPct, widthPercent: 0, heightPercent: 0 });
      return;
    }

    setSelectedCoverId(null);
  };

  const handlePagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawCoverRef.current || !pageContainerRef.current) return;
    const rect = pageContainerRef.current.getBoundingClientRect();
    const curX = Math.max(0, Math.min(100, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100));
    const curY = Math.max(0, Math.min(100, ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100));
    const { startXPercent, startYPercent } = drawCoverRef.current;

    setDraftCoverBox({
      xPercent: Math.round(Math.min(startXPercent, curX) * 10) / 10,
      yPercent: Math.round(Math.min(startYPercent, curY) * 10) / 10,
      widthPercent: Math.round(Math.abs(curX - startXPercent) * 10) / 10,
      heightPercent: Math.round(Math.abs(curY - startYPercent) * 10) / 10,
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
    if (draftCoverBox && draftCoverBox.widthPercent >= 1.5 && draftCoverBox.heightPercent >= 1.0) {
      const created: CoverBox = {
        id: `cov_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
        page: pageNumber,
        ...draftCoverBox,
        color: activeCoverColor,
      };
      onCoverBoxesChange([...coverBoxes, created]);
      setSelectedCoverId(created.id);
    }
    setDraftCoverBox(null);
    setToolMode('none');
  };

  const handleCoverMoveDown = (e: React.PointerEvent<HTMLDivElement>, box: CoverBox) => {
    if (toolMode === 'pipette') return;
    e.preventDefault();
    e.stopPropagation();
    setSelectedCoverId(box.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    moveCoverRef.current = {
      id: box.id,
      startX: e.clientX,
      startY: e.clientY,
      origXPercent: box.xPercent,
      origYPercent: box.yPercent,
      widthPercent: box.widthPercent,
      heightPercent: box.heightPercent,
    };
  };

  const handleCoverMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!moveCoverRef.current || !pageContainerRef.current) return;
    e.stopPropagation();
    const rect = pageContainerRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const state = moveCoverRef.current;
    const dxPct = ((e.clientX - state.startX) / rect.width) * 100;
    const dyPct = ((e.clientY - state.startY) / rect.height) * 100;
    const nextX = Math.max(0, Math.min(100 - state.widthPercent, state.origXPercent + dxPct));
    const nextY = Math.max(0, Math.min(100 - state.heightPercent, state.origYPercent + dyPct));
    onCoverBoxesChange(
      coverBoxes.map((b) =>
        b.id === state.id
          ? { ...b, xPercent: Math.round(nextX * 10) / 10, yPercent: Math.round(nextY * 10) / 10 }
          : b,
      ),
    );
  };

  const handleCoverMoveUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (moveCoverRef.current) {
      e.stopPropagation();
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      moveCoverRef.current = null;
    }
  };

  const handleCoverResizeDown = (e: React.PointerEvent<HTMLDivElement>, box: CoverBox) => {
    e.preventDefault();
    e.stopPropagation();
    setSelectedCoverId(box.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeCoverRef.current = {
      id: box.id,
      startX: e.clientX,
      startY: e.clientY,
      xPercent: box.xPercent,
      yPercent: box.yPercent,
      origWidthPercent: box.widthPercent,
      origHeightPercent: box.heightPercent,
    };
  };

  const handleCoverResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!resizeCoverRef.current || !pageContainerRef.current) return;
    e.stopPropagation();
    const rect = pageContainerRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const state = resizeCoverRef.current;
    const dxPct = ((e.clientX - state.startX) / rect.width) * 100;
    const dyPct = ((e.clientY - state.startY) / rect.height) * 100;
    const nextW = Math.max(2, Math.min(100 - state.xPercent, state.origWidthPercent + dxPct));
    const nextH = Math.max(1.5, Math.min(100 - state.yPercent, state.origHeightPercent + dyPct));
    onCoverBoxesChange(
      coverBoxes.map((b) =>
        b.id === state.id
          ? {
              ...b,
              widthPercent: Math.round(nextW * 10) / 10,
              heightPercent: Math.round(nextH * 10) / 10,
            }
          : b,
      ),
    );
  };

  const handleCoverResizeUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (resizeCoverRef.current) {
      e.stopPropagation();
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      resizeCoverRef.current = null;
    }
  };

  const pageCoverBoxes = coverBoxes.filter((b) => b.page === pageNumber);

  // Realistische Breite bei Zoom > 100 % ohne Flexbox-Schrumpfung
  const baseWidthPx = 560;
  const pageWidthPx = Math.round(baseWidthPx * zoom);
  const stampScale = clampStampScale(stampPosition.scale);
  const pxPerPt = pageWidthPx / 595.28;
  const stampBoxWidthPx = Math.max(56, Math.round(118 * stampScale * pxPerPt));
  const stampBoxMinHeightPx = Math.max(20, Math.round((signatureDataUrl ? 44 : 24) * stampScale * pxPerPt));
  const stampFontSizePx = Math.max(7, Number((9.5 * stampScale * pxPerPt).toFixed(1)));
  const stampSigMaxHeightPx = Math.max(10, Math.round(25 * stampScale * pxPerPt));
  const isNarrowImageReceipt =
    receipt.fileType !== 'pdf' &&
    naturalSize !== null &&
    naturalSize.w / Math.max(1, naturalSize.h) < 0.62 &&
    pageScaleMode === 'receipt';

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      {/* Vorschau-Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1.5">
          {pageCount > 1 && (
            <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-1 py-0.5 dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                disabled={pageNumber <= 1}
                className="rounded p-1 text-slate-600 hover:bg-slate-200 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="px-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                Seite {pageNumber} / {pageCount}
              </span>
              <button
                type="button"
                onClick={() => setPageNumber((p) => Math.min(pageCount, p + 1))}
                disabled={pageNumber >= pageCount}
                className="rounded p-1 text-slate-600 hover:bg-slate-200 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {receipt.fileType === 'pdf' && pageCount > 1 && (
            <button
              type="button"
              onClick={toggleCurrentPageIncluded}
              className={clsx(
                'inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold transition-colors',
                isCurrentPageIncluded
                  ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-rose-100 text-rose-700 hover:bg-rose-200 dark:bg-rose-950/60 dark:text-rose-300',
              )}
              title="Leerseiten oder AGB-Seiten abwählen"
            >
              <Check className="h-3 w-3" />
              <span>{isCurrentPageIncluded ? 'Seite aktiv' : 'Abgewählt'}</span>
            </button>
          )}

          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => rotateCurrentPage(-90)}
              title="90° links drehen"
              className="p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => rotateCurrentPage(90)}
              title="90° rechts drehen"
              className="border-l border-slate-200 p-1.5 text-slate-600 hover:bg-slate-200 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <RotateCw className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              onPageScaleModeChange(pageScaleMode === 'receipt' ? 'fit-a4' : 'receipt')
            }
            title="Zwischen realistischer Bon-Größe auf weißem A4 und voller A4-Skalierung wechseln"
            className={clsx(
              'inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors',
              pageScaleMode === 'receipt'
                ? 'border-brand-300 bg-brand-50 text-brand-800 dark:border-brand-700 dark:bg-brand-950 dark:text-brand-200'
                : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200',
            )}
          >
            {pageScaleMode === 'receipt' ? (
              <>
                <Minimize2 className="h-3 w-3" />
                <span>Bon-Größe (A4)</span>
              </>
            ) : (
              <>
                <Maximize2 className="h-3 w-3" />
                <span>Auf A4 füllen</span>
              </>
            )}
          </button>

          {convertedFromHeic && (
            <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800 dark:bg-sky-900/50 dark:text-sky-200">
              HEIC → JPEG
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Abdeckfelder / Weißen + Colorpicker + Pipette */}
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-0.5 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() =>
                setToolMode((m) => (m === 'draw-cover' ? 'none' : 'draw-cover'))
              }
              title="Rechteck auf dem Beleg aufziehen, um fremde Unterschriften/Bereiche abzudecken"
              className={clsx(
                'inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold transition-colors',
                toolMode === 'draw-cover'
                  ? 'bg-brand-600 text-white'
                  : 'text-slate-700 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-slate-700',
              )}
            >
              <Eraser className="h-3 w-3" />
              <span>{toolMode === 'draw-cover' ? 'Aufziehen...' : 'Abdecken'}</span>
            </button>
            <button
              type="button"
              onClick={handleAddQuickCoverBox}
              title="Schnell ein Abdeckfeld in der Seitenmitte einfügen"
              className="inline-flex items-center gap-0.5 rounded px-1.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <Plus className="h-3 w-3" />
              <span>Feld</span>
            </button>
            <button
              type="button"
              onClick={() => applyColorChange('#ffffff')}
              title="Farbe auf Reinweiß (#FFFFFF) setzen"
              className={clsx(
                'h-5 w-5 rounded border shadow-inner',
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
              title="Farbe für Abdeckfeld wählen"
              aria-label="Abdeckfarbe wählen"
              className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
            />
            <button
              type="button"
              onClick={() => setToolMode((m) => (m === 'pipette' ? 'none' : 'pipette'))}
              title="Farb-Pipette: Auf das Dokument klicken, um exakt den Papier-Grauton aufzunehmen"
              className={clsx(
                'rounded p-1 transition-colors',
                toolMode === 'pipette'
                  ? 'bg-brand-600 text-white'
                  : 'text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700',
              )}
            >
              <Pipette className="h-3.5 w-3.5" />
            </button>
          </div>

          {showStamp && pageNumber === 1 && (
            stampEnabled ? (
              <>
                <div
                  className="flex items-center rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800"
                  title="Stempelgröße anpassen (oder direkt an der unteren rechten Ecke des Stempels ziehen)"
                >
                  <button
                    type="button"
                    onClick={() => adjustStampScale(stampScale - 0.15)}
                    disabled={stampScale <= MIN_STAMP_SCALE}
                    title="Stempel verkleinern"
                    className="px-2 py-1 text-xs font-bold text-slate-600 hover:bg-slate-200 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-700"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    onClick={() => adjustStampScale(1)}
                    title="Stempelgröße auf 100 % zurücksetzen"
                    className="border-x border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
                  >
                    Stempel {Math.round(stampScale * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => adjustStampScale(stampScale + 0.15)}
                    disabled={stampScale >= MAX_STAMP_SCALE}
                    title="Stempel vergrößern"
                    className="px-2 py-1 text-xs font-bold text-slate-600 hover:bg-slate-200 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-700"
                  >
                    +
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onStampPositionChange({ ...DEFAULT_STAMP_POS, scale: stampScale })}
                  title="Stempel zurück nach oben rechts"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Stamp className="h-3 w-3" />
                  <span>Oben rechts</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onStampEnabledChange(true)}
                title="Kostenstellen-Stempel wieder auf Seite 1 einblenden"
                className="inline-flex items-center gap-1 rounded-lg border border-brand-300 bg-brand-50 px-2.5 py-1 text-[11px] font-semibold text-brand-700 hover:bg-brand-100 dark:border-brand-700 dark:bg-brand-950/60 dark:text-brand-200"
              >
                <Stamp className="h-3 w-3" />
                <span>Stempel hinzufügen</span>
              </button>
            )
          )}

          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              title="Verkleinern"
              className="p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              title="Auf 100% zurücksetzen"
              className="border-x border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
              title="Vergrößern (bis 250%)"
              className="p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Scrollbarer Zoom-Canvas (Block-Container, damit Zoom > 100% sauber nach rechts/unten scrollt) */}
      <div className="relative flex-1 overflow-auto bg-slate-200/80 p-4 dark:bg-slate-950">
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-24 text-slate-500">
            <Loader2 className="h-7 w-7 animate-spin text-brand-600" />
            <span className="text-xs">Belegseite wird geladen...</span>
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
              isNarrowImageReceipt && 'aspect-[210/297] p-6',
              toolMode !== 'none' && 'cursor-crosshair',
            )}
          >
            <img
              ref={pageImageRef}
              src={previewUrl}
              alt={`${receipt.fileName} Seite ${pageNumber}`}
              draggable={false}
              onLoad={(e) => {
                setNaturalSize({
                  w: e.currentTarget.naturalWidth,
                  h: e.currentTarget.naturalHeight,
                });
              }}
              className={clsx(
                'block rounded bg-white transition-transform',
                isNarrowImageReceipt ? 'max-h-full w-[44%] object-contain shadow-sm' : 'h-auto w-full',
                !isCurrentPageIncluded && 'opacity-40 ring-4 ring-rose-500/70',
              )}
            />

            {/* Abdeckfelder (Weiß / Pipette / Colorpicker) unter dem Stempel */}
            {pageCoverBoxes.map((box) => {
              const isSelected = selectedCoverId === box.id;
              return (
                <div
                  key={box.id}
                  onPointerDown={(e) => handleCoverMoveDown(e, box)}
                  onPointerMove={handleCoverMove}
                  onPointerUp={handleCoverMoveUp}
                  style={{
                    left: `${box.xPercent}%`,
                    top: `${box.yPercent}%`,
                    width: `${box.widthPercent}%`,
                    height: `${box.heightPercent}%`,
                    backgroundColor: box.color,
                  }}
                  title="Abdeckfeld verschieben · Ecke unten rechts zieht Größe · × löscht"
                  className={clsx(
                    'group absolute z-[5] cursor-move transition-shadow',
                    isSelected
                      ? 'ring-2 ring-brand-500 ring-offset-1'
                      : 'hover:ring-1 hover:ring-slate-400/80',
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
                    title="Abdeckfeld löschen"
                    aria-label="Abdeckfeld löschen"
                    className={clsx(
                      'absolute -right-2 -top-2 flex h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-white shadow transition-opacity hover:bg-rose-700',
                      isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
                    )}
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>

                  <div
                    onPointerDown={(e) => handleCoverResizeDown(e, box)}
                    onPointerMove={handleCoverResizeMove}
                    onPointerUp={handleCoverResizeUp}
                    title="Abdeckfeld-Größe ändern"
                    className={clsx(
                      'absolute -bottom-1.5 -right-1.5 flex h-3.5 w-3.5 cursor-nwse-resize items-center justify-center rounded-full border border-brand-600 bg-white text-brand-700 shadow transition-opacity',
                      isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
                    )}
                  >
                    <svg viewBox="0 0 10 10" className="h-2 w-2" aria-hidden="true">
                      <path
                        d="M2 8 L8 2 M5 8 L8 5"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        strokeLinecap="round"
                      />
                    </svg>
                  </div>
                </div>
              );
            })}

            {/* Aktives Rechteck beim Aufziehen eines neuen Abdeckfelds */}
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

            {/* Kompakter weißer Stempelkasten NUR auf Seite 1 */}
            {showStamp && stampEnabled && pageNumber === 1 && (
              <div
                ref={stampBoxRef}
                onPointerDown={handleStampPointerDown}
                onPointerMove={handleStampPointerMove}
                onPointerUp={handleStampPointerUp}
                style={{
                  left: `${stampPosition.xPercent}%`,
                  top: `${stampPosition.yPercent}%`,
                  width: `${stampBoxWidthPx}px`,
                  minHeight: `${stampBoxMinHeightPx}px`,
                  padding: `${Math.max(3, Math.round(5 * stampScale * pxPerPt))}px ${Math.max(4, Math.round(7 * stampScale * pxPerPt))}px`,
                }}
                title="Stempel mit der Maus frei auf Seite 1 verschieben · × entfernt ihn für diesen Beleg"
                className="group absolute z-10 flex cursor-grab flex-col items-center justify-center rounded border border-slate-500 bg-white text-center text-slate-900 shadow-md active:cursor-grabbing"
              >
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onStampEnabledChange(false);
                  }}
                  title="Stempel für diesen Beleg löschen"
                  aria-label="Stempel löschen"
                  className="absolute -right-2 -top-2 flex h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-white opacity-0 shadow transition-opacity hover:bg-rose-700 group-hover:opacity-100"
                >
                  <X className="h-2.5 w-2.5" />
                </button>

                <span
                  style={{ fontSize: `${stampFontSizePx}px` }}
                  className="max-w-full truncate font-bold leading-tight tracking-tight text-slate-900"
                >
                  {costCenter || 'Kostenstelle'}
                </span>
                {signatureDataUrl ? (
                  <img
                    src={signatureDataUrl}
                    alt="Unterschrift"
                    draggable={false}
                    style={{ maxHeight: `${stampSigMaxHeightPx}px` }}
                    className="mt-0.5 max-w-full object-contain"
                  />
                ) : (
                  <span
                    style={{ fontSize: `${Math.max(6, Math.round(stampFontSizePx * 0.78))}px` }}
                    className="mt-0.5 italic text-slate-500"
                  >
                    Unterschrift
                  </span>
                )}

                {/* Ecke zum Vergrößern/Verkleinern */}
                <div
                  onPointerDown={handleResizePointerDown}
                  onPointerMove={handleResizePointerMove}
                  onPointerUp={handleResizePointerUp}
                  title="Stempelgröße per Ziehen ändern"
                  aria-label="Stempelgröße ändern"
                  className="absolute -bottom-1.5 -right-1.5 flex h-4 w-4 cursor-nwse-resize items-center justify-center rounded-full border border-brand-600 bg-white text-brand-700 shadow transition-transform hover:scale-110 group-hover:opacity-100"
                >
                  <svg viewBox="0 0 10 10" className="h-2.5 w-2.5" aria-hidden="true">
                    <path d="M2 8 L8 2 M5 8 L8 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                  </svg>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </div>

      {/* Hinweiszeile unten */}
      <div className="border-t border-slate-100 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
        {toolMode === 'draw-cover'
          ? 'Klicke und ziehe auf dem Dokument ein Rechteck auf, um eine Unterschrift oder Stelle abzudecken.'
          : toolMode === 'pipette'
            ? 'Pipette aktiv: Klicke auf eine Stelle im Dokument (z. B. grauen Hintergrund), um exakt diesen Farbton aufzunehmen.'
            : showStamp
              ? pageNumber === 1
                ? stampEnabled
                  ? 'Tipp: Stempel verschieben, skalieren oder per × ausblenden · „Abdecken“ übermalt alte Unterschriften (mit Pipette auch grau) · Zoom bis 250%.'
                  : 'Stempel für diesen Beleg ausgeblendet · Über „Stempel hinzufügen“ jederzeit wieder einblendbar · „Abdecken“ für weiße/farbige Felder.'
                : 'Hinweis: Bei mehrseitigen Rechnungen wird der Stempel nur auf Seite 1 gedruckt. Abdeckfelder funktionieren auf jeder Seite.'
              : 'Stempeldruck ist für Quittungen in den Einstellungen deaktiviert · Abdeckfelder („Abdecken“ / „+ Feld“) lassen sich trotzdem nutzen.'}
      </div>
    </div>
  );
}
