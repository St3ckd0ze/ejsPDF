import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const pageCountCache = new Map<string, number>();
const thumbnailCache = new Map<string, string>();
const bytesCache = new Map<string, Uint8Array>();

export function cacheDocumentBytes(docId: string, bytes: Uint8Array): void {
  bytesCache.set(docId, bytes);
}

export function getCachedDocumentBytes(docId: string): Uint8Array | undefined {
  return bytesCache.get(docId);
}

export function clearDocumentRenderCache(docId: string): void {
  bytesCache.delete(docId);
  pageCountCache.delete(docId);
  for (const key of thumbnailCache.keys()) {
    if (key.startsWith(`${docId}:`)) {
      thumbnailCache.delete(key);
    }
  }
}

export function clearAllRenderCaches(): void {
  bytesCache.clear();
  pageCountCache.clear();
  thumbnailCache.clear();
}

export async function getPdfPageCount(docId: string, bytes: Uint8Array): Promise<number> {
  const cached = pageCountCache.get(docId);
  if (cached !== undefined) return cached;

  // pdf.js Worker kann übergebene TypedArrays transferieren -> Kopie für pdfjs anlegen
  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
  const pdf = await loadingTask.promise;
  const count = pdf.numPages;
  pageCountCache.set(docId, count);
  await pdf.destroy();
  return count;
}

export async function renderPdfPageToDataUrl(
  docId: string,
  bytes: Uint8Array,
  pageNumber: number,
  scale = 0.45,
  useThumbnailCache = true,
  extraRotation: 0 | 90 | 180 | 270 = 0,
  format: 'image/png' | 'image/jpeg' = 'image/png',
  quality = 0.85,
): Promise<{ dataUrl: string; width: number; height: number }> {
  const cacheKey = `${docId}:${pageNumber}:${scale}:${extraRotation}:${format}`;
  if (useThumbnailCache) {
    const existing = thumbnailCache.get(cacheKey);
    if (existing) {
      return { dataUrl: existing, width: 0, height: 0 };
    }
  }

  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
  const pdf = await loadingTask.promise;

  try {
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({
      scale,
      rotation: (page.rotate + extraRotation) % 360,
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D-Canvas konnte nicht initialisiert werden.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      viewport,
    }).promise;

    const dataUrl =
      format === 'image/jpeg'
        ? canvas.toDataURL('image/jpeg', quality)
        : canvas.toDataURL('image/png');
    if (useThumbnailCache) {
      thumbnailCache.set(cacheKey, dataUrl);
    }
    return { dataUrl, width: canvas.width, height: canvas.height };
  } finally {
    await pdf.destroy();
  }
}

export function createImageDataUrl(bytes: Uint8Array, extension: string): string {
  const mime = extension.toLowerCase() === '.png' ? 'image/png' : 'image/jpeg';
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

export interface ExtractedPdfTextResult {
  pageCount: number;
  fullText: string;
  hasUsefulText: boolean;
  hasTotalSignal: boolean;
}

const TOTAL_SIGNAL_REGEX =
  /(gesamt|summe|betrag|endbetrag|brutto|zu\s*zahlen|zahlbetrag|rechnungsbetrag|total|ec-cash|kartenzahlung|barzahlung|eur|€)/i;

/**
 * Extrahiert lokal den digitalen Text-Layer eines PDFs zeilenweise geordnet (Top-to-Bottom, Left-to-Right),
 * sodass Rechnungspositionen und Summenzeilen exakt erhalten bleiben.
 */
export async function extractPdfTextWithPages(
  bytes: Uint8Array,
  maxPagesToScan = 12,
): Promise<ExtractedPdfTextResult> {
  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
  const pdf = await loadingTask.promise;

  try {
    const pageCount = pdf.numPages;
    const pagesToRead =
      pageCount <= maxPagesToScan
        ? Array.from({ length: pageCount }, (_, i) => i + 1)
        : Array.from(
            new Set(
              [1, 2, 3, pageCount - 2, pageCount - 1, pageCount].filter(
                (p) => p >= 1 && p <= pageCount,
              ),
            ),
          ).sort((a, b) => a - b);

    const pageBlocks: string[] = [];

    for (const pageNum of pagesToRead) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();

      const rows = new Map<number, Array<{ x: number; str: string }>>();
      for (const rawItem of textContent.items) {
        if (!('str' in rawItem) || !('transform' in rawItem)) continue;
        const text = rawItem.str.trim();
        if (!text) continue;

        const transform = rawItem.transform as number[];
        const x = typeof transform[4] === 'number' ? transform[4] : 0;
        const y = typeof transform[5] === 'number' ? transform[5] : 0;
        const rowKey = Math.round(y / 3) * 3;
        const row = rows.get(rowKey);
        if (row) {
          row.push({ x, str: text });
        } else {
          rows.set(rowKey, [{ x, str: text }]);
        }
      }

      const sortedYKeys = Array.from(rows.keys()).sort((a, b) => b - a);
      const lines = sortedYKeys.map((yKey) => {
        const items = rows.get(yKey) ?? [];
        items.sort((a, b) => a.x - b.x);
        return items.map((item) => item.str).join(' ');
      });

      const pageText = lines.join('\n').trim();
      if (pageText) {
        pageBlocks.push(`--- Seite ${pageNum} von ${pageCount} ---\n${pageText}`);
      }
    }

    const fullText = pageBlocks.join('\n\n').trim();
    const nonWhitespaceLen = fullText.replace(/\s+/g, '').length;
    const hasUsefulText = nonWhitespaceLen >= 100 && /\d+[.,]\d{2}/.test(fullText);
    const hasTotalSignal = hasUsefulText && TOTAL_SIGNAL_REGEX.test(fullText);

    return {
      pageCount,
      fullText,
      hasUsefulText,
      hasTotalSignal,
    };
  } finally {
    await pdf.destroy();
  }
}
