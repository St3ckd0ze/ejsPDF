import * as pdfjsLib from 'pdfjs-dist';

export function isImageDataMostlyWhite(
  rgba: Uint8ClampedArray,
  whiteThreshold = 245,
  minWhiteRatio = 0.993,
): boolean {
  const totalPixels = Math.floor(rgba.length / 4);
  if (totalPixels === 0) return true;

  let whiteCount = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i] >= whiteThreshold && rgba[i + 1] >= whiteThreshold && rgba[i + 2] >= whiteThreshold) {
      whiteCount += 1;
    }
  }

  return whiteCount / totalPixels >= minWhiteRatio;
}

export async function detectBlankPagesInPdf(
  bytes: Uint8Array,
  onProgress?: (page: number, total: number) => void,
): Promise<number[]> {
  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
  const pdf = await loadingTask.promise;
  const blankPages: number[] = [];

  try {
    const total = pdf.numPages;
    for (let pageNum = 1; pageNum <= total; pageNum++) {
      onProgress?.(pageNum, total);
      const page = await pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale: 0.25 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));

      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport }).promise;
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      if (isImageDataMostlyWhite(imageData.data)) {
        blankPages.push(pageNum);
      }
    }
    return blankPages;
  } finally {
    await pdf.destroy();
  }
}
