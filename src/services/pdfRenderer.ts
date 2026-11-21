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
): Promise<{ dataUrl: string; width: number; height: number }> {
  const cacheKey = `${docId}:${pageNumber}:${scale}`;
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
    const viewport = page.getViewport({ scale });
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

    const dataUrl = canvas.toDataURL('image/png');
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
