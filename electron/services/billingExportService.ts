import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  PDFDocument,
  PDFEmbeddedPage,
  PDFFont,
  PDFHexString,
  PDFImage,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFPage,
  PDFRef,
  StandardFonts,
  degrees,
  rgb,
} from 'pdf-lib';
import type {
  AppSettings,
  BillingExportRequest,
  BillingExportResult,
  BillingHistoryEntry,
  BillingHistoryReceiptRecord,
  CoverBox,
  CoverSheetDocument,
  LoadedMediaResult,
  PageScaleMode,
  ReceiptBucket,
  ReceiptMetaEntry,
  RenamedReceiptPathInfo,
  StampPosition,
} from '../types';
import { appendBillingHistoryEntry } from './billingHistoryService';
import { generateCoverSheetWorkbookBuffer } from './excelExportService';
import { loadMediaFile } from './mediaService';
import {
  computeFileSha256,
  findReceiptMeta,
  readYearMeta,
  stripDonePrefix,
  writeYearMeta,
} from './metaStore';

const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;
const IMAGE_MARGIN_PT = 24;

function normalizeRotation(angle: number): number {
  const mod = angle % 360;
  return mod < 0 ? mod + 360 : mod;
}

function attachBookmarks(
  pdfDoc: PDFDocument,
  targets: Array<{ title: string; pageRef: PDFRef }>,
): void {
  if (targets.length === 0) return;

  const { context, catalog } = pdfDoc;
  const outlinesRef = context.nextRef();
  const itemRefs = targets.map(() => context.nextRef());

  targets.forEach((target, idx) => {
    const itemDict = context.obj({
      Title: PDFHexString.fromText(target.title),
      Parent: outlinesRef,
      Dest: context.obj([target.pageRef, PDFName.of('XYZ'), PDFNull, PDFNull, PDFNull]),
    });

    if (idx > 0) itemDict.set(PDFName.of('Prev'), itemRefs[idx - 1]);
    if (idx < targets.length - 1) itemDict.set(PDFName.of('Next'), itemRefs[idx + 1]);

    context.assign(itemRefs[idx], itemDict);
  });

  const outlinesDict = context.obj({
    Type: PDFName.of('Outlines'),
    First: itemRefs[0],
    Last: itemRefs[itemRefs.length - 1],
    Count: PDFNumber.of(targets.length),
  });

  context.assign(outlinesRef, outlinesDict);
  catalog.set(PDFName.of('Outlines'), outlinesRef);
  catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
}

function addImagePageToA4(
  mergedPdf: PDFDocument,
  image: PDFImage,
  rotation: 0 | 90 | 180 | 270,
  scaleMode: PageScaleMode = 'receipt',
): PDFPage {
  const isQuarterTurn = rotation === 90 || rotation === 270;

  if (scaleMode === 'receipt') {
    const pageWidth = A4_WIDTH_PT;
    const pageHeight = A4_HEIGHT_PT;
    const page = mergedPdf.addPage([pageWidth, pageHeight]);
    const margin = 28;
    const maxW = pageWidth - margin * 2;
    const maxH = pageHeight - margin * 2;

    const visualOrigW = isQuarterTurn ? image.height : image.width;
    const visualOrigH = isQuarterTurn ? image.width : image.height;
    const aspect = visualOrigW / Math.max(1, visualOrigH);

    // Schmaler Kassenbon: realistische Bon-Breite (~8,8 cm = 250 pt), oben links auf A4 "aufgeklebt"
    const targetMaxW = aspect < 0.62 ? Math.min(250, maxW) : maxW;
    const nativeMaxW = image.width * 0.75;
    const nativeMaxH = image.height * 0.75;

    let scale = Math.min(targetMaxW / visualOrigW, maxH / visualOrigH);
    // Sehr kleine Fotos nicht künstlich hochskalieren
    const nativeCapScale = Math.min(nativeMaxW / image.width, nativeMaxH / image.height);
    if (aspect >= 0.62) {
      scale = Math.min(scale, Math.max(nativeCapScale, 0.25));
    }

    const drawW = image.width * scale;
    const drawH = image.height * scale;
    const visW = isQuarterTurn ? drawH : drawW;
    const visH = isQuarterTurn ? drawW : drawH;

    // Oben links mit festem Rand auf weißem A4-Blatt platzieren
    const leftX = margin;
    const bottomY = pageHeight - margin - visH;

    if (rotation === 0) {
      page.drawImage(image, { x: leftX, y: bottomY, width: drawW, height: drawH });
    } else if (rotation === 90) {
      // UI 90° im Uhrzeigersinn -> pdf-lib rotate ist gegen den Uhrzeigersinn (-90°)
      page.drawImage(image, {
        x: leftX,
        y: bottomY + drawW,
        width: drawW,
        height: drawH,
        rotate: degrees(-90),
      });
    } else if (rotation === 180) {
      page.drawImage(image, {
        x: leftX + drawW,
        y: bottomY + drawH,
        width: drawW,
        height: drawH,
        rotate: degrees(180),
      });
    } else {
      page.drawImage(image, {
        x: leftX + drawH,
        y: bottomY,
        width: drawW,
        height: drawH,
        rotate: degrees(90),
      });
    }

    return page;
  }

  // 'fit-a4': Seite vollflächig proportional auf DIN A4 einpassen
  const pageWidth = isQuarterTurn ? A4_HEIGHT_PT : A4_WIDTH_PT;
  const pageHeight = isQuarterTurn ? A4_WIDTH_PT : A4_HEIGHT_PT;
  const page = mergedPdf.addPage([pageWidth, pageHeight]);

  const usableWidth = A4_WIDTH_PT - IMAGE_MARGIN_PT * 2;
  const usableHeight = A4_HEIGHT_PT - IMAGE_MARGIN_PT * 2;
  const scale = Math.min(usableWidth / image.width, usableHeight / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;

  if (rotation === 0) {
    page.drawImage(image, {
      x: (pageWidth - drawWidth) / 2,
      y: (pageHeight - drawHeight) / 2,
      width: drawWidth,
      height: drawHeight,
    });
  } else if (rotation === 90) {
    page.drawImage(image, {
      x: (pageWidth - drawHeight) / 2,
      y: (pageHeight + drawWidth) / 2,
      width: drawWidth,
      height: drawHeight,
      rotate: degrees(-90),
    });
  } else if (rotation === 180) {
    page.drawImage(image, {
      x: (pageWidth + drawWidth) / 2,
      y: (pageHeight + drawHeight) / 2,
      width: drawWidth,
      height: drawHeight,
      rotate: degrees(180),
    });
  } else {
    page.drawImage(image, {
      x: (pageWidth + drawHeight) / 2,
      y: (pageHeight - drawWidth) / 2,
      width: drawWidth,
      height: drawHeight,
      rotate: degrees(90),
    });
  }

  return page;
}

async function safeEmbedPage(
  mergedPdf: PDFDocument,
  srcPage: PDFPage,
): Promise<PDFEmbeddedPage | null> {
  const { Contents } = srcPage.node.normalizedEntries();
  if (!Contents) {
    return null;
  }
  return mergedPdf.embedPage(srcPage);
}

function drawEmbeddedPageClockwise(
  targetPage: PDFPage,
  embedded: PDFEmbeddedPage,
  leftX: number,
  bottomY: number,
  rotation: number,
): void {
  const rot = normalizeRotation(rotation);
  const embW = embedded.width;
  const embH = embedded.height;

  if (rot === 0) {
    targetPage.drawPage(embedded, { x: leftX, y: bottomY, width: embW, height: embH });
  } else if (rot === 90) {
    targetPage.drawPage(embedded, {
      x: leftX,
      y: bottomY + embW,
      width: embW,
      height: embH,
      rotate: degrees(-90),
    });
  } else if (rot === 180) {
    targetPage.drawPage(embedded, {
      x: leftX + embW,
      y: bottomY + embH,
      width: embW,
      height: embH,
      rotate: degrees(180),
    });
  } else {
    targetPage.drawPage(embedded, {
      x: leftX + embH,
      y: bottomY,
      width: embW,
      height: embH,
      rotate: degrees(90),
    });
  }
}

function drawStampOnPage(params: {
  page: PDFPage;
  costCenter: string;
  stampPosition: StampPosition;
  boldFont: PDFFont;
  italicFont: PDFFont;
  signatureImage?: PDFImage;
}): void {
  const { page, costCenter, stampPosition, boldFont, italicFont, signatureImage } = params;
  const { width, height } = page.getSize();
  const rawScale =
    typeof stampPosition.scale === 'number' && Number.isFinite(stampPosition.scale)
      ? stampPosition.scale
      : 1;
  const scale = Math.max(0.6, Math.min(2.0, rawScale));

  const baseBoxW = Math.min(118, width * 0.28);
  const boxW = Math.min(width - 8, baseBoxW * scale);
  const baseBoxH = signatureImage ? 44 : 24;
  const boxH = Math.min(height - 8, baseBoxH * scale);

  const x = Math.max(4, Math.min(width - boxW - 4, (stampPosition.xPercent / 100) * width));
  const yFromTop = Math.max(
    4,
    Math.min(height - boxH - 4, (stampPosition.yPercent / 100) * height),
  );
  const y = height - yFromTop - boxH;

  // Kompakter weißer Kasten (überlappt nichts unleserlich)
  page.drawRectangle({
    x,
    y,
    width: boxW,
    height: boxH,
    color: rgb(1, 1, 1),
    borderColor: rgb(0.32, 0.35, 0.4),
    borderWidth: Math.max(0.75, 0.85 * scale),
  });

  const label = costCenter.trim() || 'Kostenstelle';
  let fontSize = 9.5 * scale;
  const maxTextW = Math.max(20, boxW - 8 * scale);
  let textWidth = boldFont.widthOfTextAtSize(label, fontSize);
  if (textWidth > maxTextW) {
    fontSize = Math.max(6, fontSize * (maxTextW / textWidth));
    textWidth = boldFont.widthOfTextAtSize(label, fontSize);
  }
  const textX = x + Math.max(4 * scale, (boxW - textWidth) / 2);
  const textY = signatureImage
    ? y + boxH - 12.5 * scale
    : y + (boxH - fontSize) / 2 + 1.5 * scale;

  page.drawText(label, {
    x: textX,
    y: textY,
    size: fontSize,
    font: boldFont,
    color: rgb(0.06, 0.09, 0.16),
  });

  if (signatureImage) {
    const maxSigW = Math.max(8, boxW - 12 * scale);
    const maxSigH = Math.max(8, boxH - 18 * scale);
    const sigScale = Math.min(maxSigW / signatureImage.width, maxSigH / signatureImage.height);
    const sigW = signatureImage.width * sigScale;
    const sigH = signatureImage.height * sigScale;

    page.drawImage(signatureImage, {
      x: x + (boxW - sigW) / 2,
      y: y + 3.5 * scale + (maxSigH - sigH) / 2,
      width: sigW,
      height: sigH,
    });
  } else {
    const fallbackText = 'Unterschrift';
    const fbSize = 7.5 * scale;
    const fbW = italicFont.widthOfTextAtSize(fallbackText, fbSize);
    page.drawText(fallbackText, {
      x: x + (boxW - fbW) / 2,
      y: y + 4 * scale,
      size: fbSize,
      font: italicFont,
      color: rgb(0.45, 0.48, 0.55),
    });
  }
}

function parseHexToRgb(hex: string) {
  const match = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!match) return rgb(1, 1, 1);
  const intVal = parseInt(match[1], 16);
  const r = ((intVal >> 16) & 255) / 255;
  const g = ((intVal >> 8) & 255) / 255;
  const b = (intVal & 255) / 255;
  return rgb(r, g, b);
}

function drawCoverBoxesOnPage(page: PDFPage, boxes: CoverBox[] | undefined): void {
  if (!boxes || boxes.length === 0) return;
  const { width, height } = page.getSize();

  for (const box of boxes) {
    const wPct = Math.max(0.5, Math.min(100, Number(box.widthPercent) || 0));
    const hPct = Math.max(0.5, Math.min(100, Number(box.heightPercent) || 0));
    const boxW = Math.max(2, (wPct / 100) * width);
    const boxH = Math.max(2, (hPct / 100) * height);
    const x = Math.max(0, Math.min(width - boxW, ((Number(box.xPercent) || 0) / 100) * width));
    const yFromTop = Math.max(
      0,
      Math.min(height - boxH, ((Number(box.yPercent) || 0) / 100) * height),
    );
    const y = height - yFromTop - boxH;

    page.drawRectangle({
      x,
      y,
      width: boxW,
      height: boxH,
      color: parseHexToRgb(box.color),
      borderWidth: 0,
    });
  }
}

export async function assembleBillingPdf(params: {
  coverSheetPdfBytes?: Uint8Array;
  receipts: BillingExportRequest['receipts'];
  applyStamp: boolean;
  signaturePngBytes?: Uint8Array;
  title: string;
  mediaLoader?: (filePath: string) => Promise<LoadedMediaResult>;
}): Promise<Uint8Array> {
  const {
    coverSheetPdfBytes,
    receipts,
    applyStamp,
    signaturePngBytes,
    title,
    mediaLoader = loadMediaFile,
  } = params;

  const mergedPdf = await PDFDocument.create();
  mergedPdf.setTitle(title);
  mergedPdf.setProducer('ejsPDF');
  mergedPdf.setCreator('ejsPDF');
  mergedPdf.setCreationDate(new Date());

  const boldFont = await mergedPdf.embedFont(StandardFonts.HelveticaBold);
  const italicFont = await mergedPdf.embedFont(StandardFonts.HelveticaOblique);
  const signatureImage =
    signaturePngBytes && signaturePngBytes.length > 0
      ? await mergedPdf.embedPng(signaturePngBytes)
      : undefined;

  const outlineTargets: Array<{ title: string; pageRef: PDFRef }> = [];

  // 1. Optional Deckblatt-Seiten voranstellen
  if (coverSheetPdfBytes && coverSheetPdfBytes.length > 0) {
    const coverPdf = await PDFDocument.load(coverSheetPdfBytes, { ignoreEncryption: true });
    const coverIndices = coverPdf.getPageIndices();
    const copiedCoverPages = await mergedPdf.copyPages(coverPdf, coverIndices);
    copiedCoverPages.forEach((p, idx) => {
      const added = mergedPdf.addPage(p);
      if (idx === 0) {
        outlineTargets.push({ title: 'Übersicht / Deckblatt', pageRef: added.ref });
      }
    });
  }

  // 2. Einzelne Belege in Reihenfolge anhängen + Abdeckfelder & Stempel auf Seite 1
  for (let i = 0; i < receipts.length; i++) {
    const receipt = receipts[i];
    const media = await mediaLoader(receipt.filePath);
    let firstPageForReceipt: PDFPage | null = null;

    const scaleMode: PageScaleMode = receipt.pageScaleMode ?? 'receipt';
    const allCoverBoxes = receipt.coverBoxes ?? [];
    const allExtraStamps = receipt.extraStamps ?? [];

    if (media.mimeType === 'application/pdf') {
      const sourcePdf = await PDFDocument.load(media.bytes, { ignoreEncryption: true });
      const totalPages = sourcePdf.getPageCount();
      const selected1Based =
        receipt.selectedPages && receipt.selectedPages.length > 0
          ? receipt.selectedPages.filter((p) => p >= 1 && p <= totalPages)
          : Array.from({ length: totalPages }, (_, idx) => idx + 1);

      if (selected1Based.length === 0) {
        continue;
      }

      for (const pageNum1Based of selected1Based) {
        const srcPage = sourcePdf.getPage(pageNum1Based - 1);
        const { width: srcW, height: srcH } = srcPage.getSize();
        const extraRot = receipt.pageRotations?.[pageNum1Based] ?? 0;
        const totalRot = normalizeRotation(srcPage.getRotation().angle + extraRot);
        const isQuarterTurn = totalRot === 90 || totalRot === 270;
        const visW = isQuarterTurn ? srcH : srcW;
        const visH = isQuarterTurn ? srcW : srcH;
        const isSmallThanA4 =
          scaleMode === 'receipt' &&
          visW <= A4_WIDTH_PT - 32 &&
          visH <= A4_HEIGHT_PT - 32 &&
          (visW < 550 || visH < 790);

        let added: PDFPage;
        if (isSmallThanA4) {
          // Kleiner PDF-Bon 1:1 oben links auf weißes DIN A4 (Rotation 0°) "aufkleben"
          const a4Page = mergedPdf.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
          const embedded = await safeEmbedPage(mergedPdf, srcPage);
          if (embedded) {
            const embVisW = isQuarterTurn ? embedded.height : embedded.width;
            const embVisH = isQuarterTurn ? embedded.width : embedded.height;
            const margin = 28;
            const clampedLeft = Math.max(margin, Math.min(margin, A4_WIDTH_PT - embVisW));
            drawEmbeddedPageClockwise(
              a4Page,
              embedded,
              clampedLeft,
              A4_HEIGHT_PT - margin - embVisH,
              totalRot,
            );
          }
          added = a4Page;
        } else if (totalRot !== 0) {
          // Gedrehte PDF-Seite physisch mit 0°-Seitenorientierung einbetten,
          // damit Abdeckfelder & Stempel stets aufrecht sitzen (nie seitlich)
          const embedded = await safeEmbedPage(mergedPdf, srcPage);
          if (embedded) {
            const embVisW = isQuarterTurn ? embedded.height : embedded.width;
            const embVisH = isQuarterTurn ? embedded.width : embedded.height;
            const uprightPage = mergedPdf.addPage([embVisW, embVisH]);
            drawEmbeddedPageClockwise(uprightPage, embedded, 0, 0, totalRot);
            added = uprightPage;
          } else {
            added = mergedPdf.addPage([visW, visH]);
          }
        } else {
          const [copiedPage] = await mergedPdf.copyPages(sourcePdf, [pageNum1Based - 1]);
          added = mergedPdf.addPage(copiedPage);
        }

        // Abdeckfelder vor dem Stempel zeichnen, damit der Stempel ggf. darüber liegen kann
        const boxesForPage = allCoverBoxes.filter((b) => b.page === pageNum1Based);
        drawCoverBoxesOnPage(added, boxesForPage);

        // Zusätzliche optionale Stempel auf dieser Seite zeichnen
        if (applyStamp) {
          const extraForPage = allExtraStamps.filter((s) => s.page === pageNum1Based);
          for (const extra of extraForPage) {
            drawStampOnPage({
              page: added,
              costCenter: receipt.costCenter,
              stampPosition: {
                xPercent: extra.xPercent,
                yPercent: extra.yPercent,
                scale: extra.scale,
              },
              boldFont,
              italicFont,
              signatureImage,
            });
          }
        }

        if (!firstPageForReceipt) {
          firstPageForReceipt = added;
        }
      }
    } else {
      const embeddedImg =
        media.mimeType === 'image/png'
          ? await mergedPdf.embedPng(media.bytes)
          : await mergedPdf.embedJpg(media.bytes);
      const rot = receipt.pageRotations?.[1] ?? 0;
      firstPageForReceipt = addImagePageToA4(mergedPdf, embeddedImg, rot, scaleMode);
      const boxesForPage = allCoverBoxes.filter((b) => b.page === 1);
      drawCoverBoxesOnPage(firstPageForReceipt, boxesForPage);
      if (applyStamp) {
        const extraForPage = allExtraStamps.filter((s) => s.page === 1);
        for (const extra of extraForPage) {
          drawStampOnPage({
            page: firstPageForReceipt,
            costCenter: receipt.costCenter,
            stampPosition: {
              xPercent: extra.xPercent,
              yPercent: extra.yPercent,
              scale: extra.scale,
            },
            boldFont,
            italicFont,
            signatureImage,
          });
        }
      }
    }

    if (firstPageForReceipt) {
      if (applyStamp && receipt.stampEnabled !== false) {
        drawStampOnPage({
          page: firstPageForReceipt,
          costCenter: receipt.costCenter,
          stampPosition: receipt.stampPosition ?? { xPercent: 72, yPercent: 4 },
          boldFont,
          italicFont,
          signatureImage,
        });
      }

      const cleanLabel = stripDonePrefix(receipt.fileName).replace(/\.[^.]+$/, '');
      outlineTargets.push({
        title: `${i + 1}. ${cleanLabel}`,
        pageRef: firstPageForReceipt.ref,
      });
    }
  }

  attachBookmarks(mergedPdf, outlineTargets);
  return mergedPdf.save();
}

function formatGermanDate(date = new Date()): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}.${month}.${year}`;
}

function formatIsoDate(date = new Date()): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${year}-${month}-${day}`;
}

function sanitizeFileSegment(raw: string): string {
  return raw
    .replace(/\.(pdf|xlsx)$/i, '')
    .replace(/[/\\:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function parseSortableReceiptDate(raw: string): { sortKey: string; german: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const deMatch = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(trimmed);
  if (deMatch) {
    const day = deMatch[1].padStart(2, '0');
    const month = deMatch[2].padStart(2, '0');
    const year = deMatch[3];
    return {
      sortKey: `${year}-${month}-${day}`,
      german: `${day}.${month}.${year}`,
    };
  }

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    const year = isoMatch[1];
    const month = isoMatch[2].padStart(2, '0');
    const day = isoMatch[3].padStart(2, '0');
    return {
      sortKey: `${year}-${month}-${day}`,
      german: `${day}.${month}.${year}`,
    };
  }

  return null;
}

export function buildDefaultOutputBaseName(request: BillingExportRequest, now = new Date()): string {
  if (request.customFileName?.trim()) {
    const clean = sanitizeFileSegment(request.customFileName);
    if (clean) return clean;
  }

  if (request.mode === 'BAAB') {
    const parsed = request.receipts
      .map((r) => parseSortableReceiptDate(r.receiptDate))
      .filter((x): x is { sortKey: string; german: string } => x !== null)
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey));

    if (parsed.length === 0) {
      return `${formatGermanDate(now)}_Barabrechnung`;
    }
    const earliest = parsed[0].german;
    const latest = parsed[parsed.length - 1].german;
    return earliest === latest
      ? `${earliest}_Barabrechnung`
      : `${earliest}-${latest}_Barabrechnung`;
  }

  const cleanYear = (request.year || String(now.getFullYear())).trim();
  const safeProject = sanitizeFileSegment(request.projectDisplayName || 'Projekt') || 'Projekt';
  return `${cleanYear}_fertige_Abrechnung_${safeProject}`;
}

async function resolveUniqueOutputBaseName(
  outputDir: string,
  desiredBase: string,
): Promise<string> {
  await fs.mkdir(outputDir, { recursive: true });
  let counter = 1;
  while (true) {
    const base = counter === 1 ? desiredBase : `${desiredBase}_${String(counter).padStart(2, '0')}`;
    const pdfExists = await fs
      .access(path.join(outputDir, `${base}.pdf`))
      .then(() => true)
      .catch(() => false);
    const xlsxExists = await fs
      .access(path.join(outputDir, `${base}.xlsx`))
      .then(() => true)
      .catch(() => false);

    if (!pdfExists && !xlsxExists) {
      return base;
    }
    counter += 1;
  }
}

async function resolveUniqueRenameTarget(dirPath: string, desiredName: string): Promise<string> {
  const ext = path.extname(desiredName);
  const base = path.basename(desiredName, ext);
  let candidate = path.join(dirPath, desiredName);
  let counter = 1;
  while (true) {
    const exists = await fs
      .access(candidate)
      .then(() => true)
      .catch(() => false);
    if (!exists) return candidate;
    candidate = path.join(dirPath, `${base}_${counter}${ext}`);
    counter += 1;
  }
}

function inferBucketFromRelative(relativeToYear: string): ReceiptBucket {
  const lower = relativeToYear.toLowerCase();
  if (lower.startsWith('baab/')) return 'BAAB';
  if (lower.startsWith('bavo/')) return 'BAVO';
  if (lower.startsWith('andere ausgaben/')) return 'OTHER';
  return 'LOOSE';
}

export async function exportBillingSession(params: {
  request: BillingExportRequest;
  settings: AppSettings;
  coverSheetPdfRenderer: (doc: CoverSheetDocument) => Promise<Uint8Array>;
  mediaLoader?: (filePath: string) => Promise<LoadedMediaResult>;
  now?: Date;
}): Promise<BillingExportResult> {
  const { request, settings, coverSheetPdfRenderer, mediaLoader = loadMediaFile, now = new Date() } = params;

  if (request.receipts.length === 0) {
    throw new Error('Keine aktiven Belege zum Exportieren ausgewählt.');
  }

  const dateIso = formatIsoDate(now);
  const dateGerman = formatGermanDate(now);

  // Zielordner bestimmen
  const baseOutputRoot = path.isAbsolute(settings.outputDirRoot)
    ? settings.outputDirRoot
    : path.join(
        settings.rootDir || request.yearDirPath || path.dirname(request.receipts[0].yearDirPath),
        settings.outputDirRoot || '_Fertige_Abrechnungen',
      );

  const modeSubdir =
    request.mode === 'BAAB'
      ? settings.outputFolders.baab
      : request.mode === 'BAVO'
        ? settings.outputFolders.bavo
        : settings.outputFolders.quittung;

  const targetOutputDir = path.join(baseOutputRoot, modeSubdir);

  const desiredBase = buildDefaultOutputBaseName(request, now);
  const outputBaseName = await resolveUniqueOutputBaseName(targetOutputDir, desiredBase);
  const pdfFileName = `${outputBaseName}.pdf`;
  const pdfPath = path.join(targetOutputDir, pdfFileName);

  // Unterschrift-PNG laden falls vorhanden
  let signaturePngBytes: Uint8Array | undefined;
  if (settings.profile.signatureFilePath) {
    try {
      const buf = await fs.readFile(settings.profile.signatureFilePath);
      signaturePngBytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    } catch {
      signaturePngBytes = undefined;
    }
  }

  const totalAmount =
    Math.round(
      request.receipts.reduce((sum, r) => sum + (r.amount ?? 0), 0) * 100,
    ) / 100;

  const coverDoc: CoverSheetDocument = {
    mode: request.mode,
    parishName: settings.profile.parishName || 'Leverkusen-Schlebusch',
    recipientName: settings.profile.fullName,
    recipientAddress: settings.profile.address,
    bankDetails: [settings.profile.iban, settings.profile.bic].filter(Boolean).join(', '),
    city: settings.profile.city || 'Leverkusen',
    exportDateGerman: dateGerman,
    signatureDataUrl: settings.profile.signatureDataUrl,
    projectTitle: request.projectDisplayName,
    year: request.year,
    rows: request.receipts.map((r, idx) => ({
      receiptDate: r.receiptDate,
      index: idx + 1,
      purpose: r.purpose,
      amount: r.amount ?? 0,
      costCenter: r.costCenter,
    })),
    totalAmount,
  };

  // 1. Optionales Deckblatt rendern & Gesamt-PDF zusammenbauen
  const shouldSkipCover = Boolean(request.skipCoverSheet) && request.receipts.length === 1;
  const coverPdfBytes = shouldSkipCover ? undefined : await coverSheetPdfRenderer(coverDoc);
  const applyStamp =
    request.mode !== 'QUITTUNG' || settings.behavior.stampOnQuittung;

  const finalPdfBytes = await assembleBillingPdf({
    coverSheetPdfBytes: coverPdfBytes,
    receipts: request.receipts,
    applyStamp,
    signaturePngBytes,
    title: outputBaseName,
    mediaLoader,
  });

  await fs.writeFile(pdfPath, Buffer.from(finalPdfBytes));

  // 2. Optionaler Excel-Export
  let excelPath: string | undefined;
  if (request.exportExcel) {
    const xlsxBytes = await generateCoverSheetWorkbookBuffer(
      coverDoc,
      request.mode === 'QUITTUNG' ? undefined : signaturePngBytes,
    );
    excelPath = path.join(targetOutputDir, `${outputBaseName}.xlsx`);
    await fs.writeFile(excelPath, Buffer.from(xlsxBytes));
  }

  // 3. Metadaten aktualisieren & Originaldateien optional mit erledigt_-Präfix umbenennen
  const grouped = new Map<string, BillingExportRequest['receipts']>();
  for (const r of request.receipts) {
    const list = grouped.get(r.yearDirPath);
    if (list) list.push(r);
    else grouped.set(r.yearDirPath, [r]);
  }

  let renamedCount = 0;
  const nowIso = now.toISOString();
  const historyRecords: BillingHistoryReceiptRecord[] = [];
  const updatedReceipts: RenamedReceiptPathInfo[] = [];
  let previousQuittungMeta: BillingHistoryEntry['previousQuittungMeta'];

  for (const [yearDirPath, yearReceipts] of grouped.entries()) {
    const meta = await readYearMeta(yearDirPath);

    if (request.mode === 'QUITTUNG' && (!request.yearDirPath || request.yearDirPath === yearDirPath)) {
      if (!previousQuittungMeta) {
        previousQuittungMeta = {
          yearDirPath,
          quittungCreatedAt: meta.quittungCreatedAt,
          quittungOutputFile: meta.quittungOutputFile,
          quittungBilledCount: meta.quittungBilledCount,
        };
      }
      meta.quittungCreatedAt = nowIso;
      meta.quittungOutputFile = pdfFileName;
      meta.quittungBilledCount = request.receipts.length;
    }

    for (const r of yearReceipts) {
      const currentFullPath = r.filePath;
      const fileName = path.basename(currentFullPath);
      const sha256 = await computeFileSha256(currentFullPath);
      const bucket = inferBucketFromRelative(r.relativeToYear);
      const existing = findReceiptMeta(meta, r.relativeToYear, sha256, fileName, bucket);

      let finalRelative = r.relativeToYear;
      let wasRenamed = false;
      const shouldMarkDone =
        request.mode === 'BAAB' ||
        request.mode === 'BAVO' ||
        bucket === 'OTHER' ||
        bucket === 'LOOSE';

      if (
        shouldMarkDone &&
        settings.behavior.autoRenameDoneFiles &&
        !/^erledigt_/i.test(fileName)
      ) {
        const cleanOrig = stripDonePrefix(fileName);
        const targetPath = await resolveUniqueRenameTarget(
          path.dirname(currentFullPath),
          `erledigt_${dateIso}_${cleanOrig}`,
        );
        await fs.rename(currentFullPath, targetPath);
        finalRelative = path.relative(yearDirPath, targetPath).split(path.sep).join('/');
        renamedCount += 1;
        wasRenamed = true;
        updatedReceipts.push({
          oldFilePath: currentFullPath,
          newFilePath: targetPath,
          newFileName: path.basename(targetPath),
          newRelativeToYear: finalRelative,
        });
      }

      if (existing && existing.key !== finalRelative) {
        delete meta.receipts[existing.key];
      } else if (existing?.key === r.relativeToYear && finalRelative !== r.relativeToYear) {
        delete meta.receipts[r.relativeToYear];
      }

      const prevEntry: ReceiptMetaEntry = existing?.entry ?? {
        id: `${bucket.toLowerCase()}_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
        relativeToYear: finalRelative,
        originalFileName: stripDonePrefix(fileName),
        sha256,
        bucket,
        status: /^erledigt_/i.test(fileName) ? 'done' : 'open',
        updatedAt: nowIso,
      };

      historyRecords.push({
        yearDirPath,
        relativeToYearBefore: r.relativeToYear,
        relativeToYearAfter: finalRelative,
        originalFileName: stripDonePrefix(fileName),
        sha256: sha256 || prevEntry.sha256,
        bucket,
        wasRenamed,
        previousStatus: prevEntry.status,
        previousStatusExplicit: prevEntry.statusExplicit,
      });

      const billedIn = [...(prevEntry.billedIn ?? [])];
      billedIn.push({
        mode: request.mode,
        date: dateIso,
        outputFileName: pdfFileName,
      });

      meta.receipts[finalRelative] = {
        ...prevEntry,
        relativeToYear: finalRelative,
        bucket,
        sha256: sha256 || prevEntry.sha256,
        receiptDate: r.receiptDate,
        purpose: r.purpose,
        amount: r.amount,
        costCenter: r.costCenter,
        stampPosition: r.stampPosition,
        stampEnabled: r.stampEnabled ?? prevEntry.stampEnabled ?? true,
        extraStamps: r.extraStamps ?? prevEntry.extraStamps ?? [],
        coverBoxes: r.coverBoxes ?? prevEntry.coverBoxes ?? [],
        pageScaleMode: r.pageScaleMode ?? 'receipt',
        selectedPages: r.selectedPages,
        pageRotations: r.pageRotations,
        aiExtracted: r.aiExtracted,
        status: shouldMarkDone ? 'done' : prevEntry.status,
        statusExplicit: shouldMarkDone ? true : prevEntry.statusExplicit,
        billedIn,
        updatedAt: nowIso,
      };
    }

    await writeYearMeta(yearDirPath, meta);
  }

  const historyId = `hist_${Date.now()}_${Math.random().toString(16).slice(2, 7)}`;
  const historyEntry: BillingHistoryEntry = {
    id: historyId,
    createdAt: nowIso,
    mode: request.mode,
    projectDisplayName: request.projectDisplayName,
    year: request.year,
    yearDirPath: request.yearDirPath,
    pdfFileName,
    pdfPath,
    excelPath,
    billedCount: request.receipts.length,
    totalAmount,
    receipts: historyRecords,
    ...(previousQuittungMeta ? { previousQuittungMeta } : {}),
  };
  await appendBillingHistoryEntry(settings, historyEntry);

  return {
    historyId,
    pdfPath,
    excelPath,
    billedCount: request.receipts.length,
    renamedCount,
    updatedReceipts,
  };
}
