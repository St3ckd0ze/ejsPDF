import type {
  AiExtractReceiptInput,
  AiExtractReceiptResult,
  AiProvider,
  ScannedReceiptItem,
} from '../types/accounting';
import {
  extractReceiptsBatchWithAi,
  extractReceiptWithAi,
  loadReceiptMedia,
} from './accountingBridge';
import {
  createImageDataUrl,
  extractPdfTextWithPages,
  getPdfPageCount,
  renderPdfPageToDataUrl,
} from './pdfRenderer';

const RAW_PDF_DIRECT_LIMIT_BYTES = 350 * 1024;
const SMALL_DIGITAL_PDF_LIMIT_BYTES = 120 * 1024;
const IMAGE_COMPRESS_THRESHOLD_BYTES = 400 * 1024;
const MAX_EXTRACTED_TEXT_CHARS = 12000;
const GEMINI_BATCH_MAX_ITEMS = 8;
const GEMINI_BATCH_MAX_BYTES = 3.2 * 1024 * 1024;
const OPENAI_BATCH_MAX_ITEMS = 6;
const PREPARE_CONCURRENCY = 4;

function selectKeyPagesForVision(pageCount: number): number[] {
  if (pageCount <= 5) {
    return Array.from({ length: pageCount }, (_, idx) => idx + 1);
  }
  const candidates = [1, 2, pageCount - 2, pageCount - 1, pageCount];
  return Array.from(new Set(candidates.filter((p) => p >= 1 && p <= pageCount))).sort(
    (a, b) => a - b,
  );
}

async function downscaleImageToJpegDataUrl(
  bytes: Uint8Array,
  mimeType: 'image/jpeg' | 'image/png',
  maxDim = 1800,
  quality = 0.85,
): Promise<string> {
  const ext = mimeType === 'image/png' ? '.png' : '.jpg';
  const srcUrl = createImageDataUrl(bytes, ext);

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const targetW = Math.max(1, Math.round(img.width * scale));
      const targetH = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context fehlt'));
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => reject(new Error('Bild konnte nicht skaliert werden.'));
    img.src = srcUrl;
  });
}

function estimatePayloadBytes(receipt: ScannedReceiptItem, input: AiExtractReceiptInput): number {
  if (input.pageImagesBase64 && input.pageImagesBase64.length > 0) {
    return input.pageImagesBase64.reduce((sum, img) => sum + img.length, 0);
  }
  if (input.preferTextOnly && input.extractedText) {
    return input.extractedText.length;
  }
  return receipt.sizeBytes;
}

export async function prepareAiReceiptInput(
  receipt: ScannedReceiptItem,
  provider: AiProvider,
): Promise<AiExtractReceiptInput> {
  let pageImagesBase64: string[] | undefined;
  let extractedText: string | undefined;
  let preferTextOnly = false;

  if (receipt.fileType === 'pdf') {
    try {
      const media = await loadReceiptMedia(receipt.filePath);
      const bytes =
        media.bytes instanceof Uint8Array ? media.bytes : new Uint8Array(media.bytes);

      const textInfo = await extractPdfTextWithPages(bytes).catch(() => null);
      if (textInfo && textInfo.fullText) {
        extractedText = textInfo.fullText.slice(0, MAX_EXTRACTED_TEXT_CHARS);
      }

      if (textInfo?.hasTotalSignal && extractedText) {
        // Digitales PDF mit klarem Text-Layer & Summenzeile -> extrem schnelles Text-Payload
        preferTextOnly = provider === 'openai' || receipt.sizeBytes > SMALL_DIGITAL_PDF_LIMIT_BYTES;
      } else if (
        provider === 'openai' ||
        (provider === 'gemini' && receipt.sizeBytes > RAW_PDF_DIRECT_LIMIT_BYTES)
      ) {
        // Gescanntes oder großes PDF -> scharfe JPEG-Snapshots der relevanten Seiten
        const pageCount = textInfo?.pageCount ?? (await getPdfPageCount(receipt.id, bytes));
        const pagesToRender = selectKeyPagesForVision(pageCount);

        pageImagesBase64 = [];
        for (const pageNum of pagesToRender) {
          const rendered = await renderPdfPageToDataUrl(
            receipt.id,
            bytes,
            pageNum,
            1.65,
            false,
            0,
            'image/jpeg',
            0.84,
          );
          pageImagesBase64.push(rendered.dataUrl);
        }
      }
    } catch {
      // Fallback: Main Process liest Datei direkt ein
    }
  } else if (receipt.sizeBytes > IMAGE_COMPRESS_THRESHOLD_BYTES || receipt.fileType === 'heic') {
    // Smartphone-Fotos / HEIC vor dem Upload auf scharfes, kompaktes JPEG (max 1800px) skalieren
    try {
      const media = await loadReceiptMedia(receipt.filePath);
      const bytes =
        media.bytes instanceof Uint8Array ? media.bytes : new Uint8Array(media.bytes);
      if (media.mimeType === 'image/jpeg' || media.mimeType === 'image/png') {
        const compact = await downscaleImageToJpegDataUrl(bytes, media.mimeType, 1800, 0.85);
        pageImagesBase64 = [compact];
      }
    } catch {
      // Fallback: Originaldatei im Main Process senden
    }
  }

  return {
    filePath: receipt.filePath,
    fileName: receipt.fileName,
    projectDisplayName: receipt.projectDisplayName,
    year: receipt.year,
    ...(extractedText ? { extractedText } : {}),
    ...(preferTextOnly ? { preferTextOnly: true } : {}),
    ...(pageImagesBase64 && pageImagesBase64.length > 0 ? { pageImagesBase64 } : {}),
  };
}

export async function extractSingleReceiptForUi(
  receipt: ScannedReceiptItem,
  provider: AiProvider,
): Promise<AiExtractReceiptResult> {
  if (provider === 'disabled') {
    return {
      ok: false,
      fallbackReason: 'KI-Auslesung ist in den Einstellungen deaktiviert (manueller Modus aktiv).',
    };
  }

  const input = await prepareAiReceiptInput(receipt, provider);
  return extractReceiptWithAi(input);
}

export interface BatchExtractProgress {
  phase: 'preparing' | 'analyzing';
  current: number;
  total: number;
  label: string;
}

export async function extractReceiptsBatchForUi(
  receipts: ScannedReceiptItem[],
  provider: AiProvider,
  onProgress?: (progress: BatchExtractProgress) => void,
  isCancelled?: () => boolean,
): Promise<Map<string, AiExtractReceiptResult>> {
  const resultMap = new Map<string, AiExtractReceiptResult>();
  if (receipts.length === 0) return resultMap;

  if (provider === 'disabled') {
    for (const r of receipts) {
      resultMap.set(r.id, {
        ok: false,
        fallbackReason: 'KI-Auslesung ist in den Einstellungen deaktiviert (manueller Modus aktiv).',
      });
    }
    return resultMap;
  }

  // Schritt 1: Eingaben parallel vorbereiten (lokale PDF-Textextraktion + kompakte Bilder)
  const prepared: Array<{ receipt: ScannedReceiptItem; input: AiExtractReceiptInput; bytes: number }> = [];
  let prepDone = 0;

  for (let i = 0; i < receipts.length; i += PREPARE_CONCURRENCY) {
    if (isCancelled?.()) break;
    const slice = receipts.slice(i, i + PREPARE_CONCURRENCY);
    const chunkResults = await Promise.all(
      slice.map(async (receipt) => {
        const input = await prepareAiReceiptInput(receipt, provider);
        prepDone += 1;
        onProgress?.({
          phase: 'preparing',
          current: prepDone,
          total: receipts.length,
          label: `Beleg vorbereiten: ${receipt.fileName}`,
        });
        return {
          receipt,
          input,
          bytes: estimatePayloadBytes(receipt, input),
        };
      }),
    );
    prepared.push(...chunkResults);
  }

  if (isCancelled?.() || prepared.length === 0) return resultMap;

  // Schritt 2: In kompakte Multi-Beleg-Chunks aufteilen (Gemini: bis 8 Belege in EINEM Prompt)
  const maxItems = provider === 'gemini' ? GEMINI_BATCH_MAX_ITEMS : OPENAI_BATCH_MAX_ITEMS;
  const chunks: Array<typeof prepared> = [];
  let currentChunk: typeof prepared = [];
  let currentBytes = 0;

  for (const item of prepared) {
    const wouldExceedCount = currentChunk.length >= maxItems;
    const wouldExceedBytes =
      provider === 'gemini' &&
      currentChunk.length > 0 &&
      currentBytes + item.bytes > GEMINI_BATCH_MAX_BYTES;

    if (wouldExceedCount || wouldExceedBytes) {
      chunks.push(currentChunk);
      currentChunk = [];
      currentBytes = 0;
    }
    currentChunk.push(item);
    currentBytes += item.bytes;
  }
  if (currentChunk.length > 0) {
    chunks.push(currentChunk);
  }

  // Schritt 3: Chunks nacheinander analysieren
  let analyzedCount = 0;
  for (let cIdx = 0; cIdx < chunks.length; cIdx += 1) {
    if (isCancelled?.()) break;
    const chunk = chunks[cIdx];
    onProgress?.({
      phase: 'analyzing',
      current: analyzedCount + chunk.length,
      total: prepared.length,
      label:
        chunk.length > 1
          ? `KI analysiert ${chunk.length} Belege gemeinsam (Paket ${cIdx + 1}/${chunks.length})...`
          : `KI analysiert: ${chunk[0].receipt.fileName}`,
    });

    const batchRes = await extractReceiptsBatchWithAi(chunk.map((c) => c.input));
    let shouldAbortAll = false;

    for (let idx = 0; idx < chunk.length; idx += 1) {
      const res = batchRes.results[idx] ?? {
        ok: false,
        fallbackReason: 'Keine Antwort für diesen Beleg erhalten.',
      };
      resultMap.set(chunk[idx].receipt.id, res);
      if (
        !res.ok &&
        (res.fallbackReason?.includes('API-Key') || res.fallbackReason?.includes('deaktiviert'))
      ) {
        shouldAbortAll = true;
      }
    }

    analyzedCount += chunk.length;
    if (shouldAbortAll) break;
  }

  return resultMap;
}
