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
  FileType,
  MergeOptions,
  PageRotation,
  PdfPageAnnotations,
  PdfPageCoverBox,
  PdfPageStamp,
} from '../types/models';

export const A4_WIDTH_PT = 595.28;
export const A4_HEIGHT_PT = 841.89;
const IMAGE_MARGIN_PT = 24;

export interface MergePageSelection {
  /** 0-basierter Seitenindex innerhalb der Quelldatei */
  pageIndex: number;
  /** Zusätzliche benutzerdefinierte Drehung in Grad */
  rotation: PageRotation;
  /** Optionale Stempel & Abdeckfelder (nur im PDF-Werkzeug) */
  annotations?: PdfPageAnnotations;
}

export interface MergeDocumentInput {
  id: string;
  fileName: string;
  fileType: FileType;
  extension: string;
  bytes: Uint8Array;
  selectedPages: MergePageSelection[];
}

interface OutlineTarget {
  title: string;
  pageRef: PDFRef;
}

function normalizeRotation(angle: number): number {
  const mod = angle % 360;
  return mod < 0 ? mod + 360 : mod;
}

function hasPageAnnotations(annotations?: PdfPageAnnotations): boolean {
  if (!annotations) return false;
  return annotations.coverBoxes.length > 0 || annotations.stamps.length > 0;
}

function parseHexColor(hex: string): ReturnType<typeof rgb> {
  const match = /^#?([0-9a-f]{6})$/i.exec((hex ?? '').trim());
  if (!match) return rgb(1, 1, 1);
  const int = parseInt(match[1], 16);
  const r = ((int >> 16) & 255) / 255;
  const g = ((int >> 8) & 255) / 255;
  const b = (int & 255) / 255;
  return rgb(r, g, b);
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) return null;
    const base64 = dataUrl.slice(commaIdx + 1).trim();
    if (!base64) return null;
    if (typeof atob === 'function') {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return bytes;
    }
    return Uint8Array.from(Buffer.from(base64, 'base64'));
  } catch {
    return null;
  }
}

async function safeEmbedPage(
  targetDoc: PDFDocument,
  srcPage: PDFPage,
): Promise<PDFEmbeddedPage | null> {
  const { Contents } = srcPage.node.normalizedEntries();
  if (!Contents) {
    return null;
  }
  return targetDoc.embedPage(srcPage);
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

function drawCoverBoxOnPage(page: PDFPage, box: PdfPageCoverBox): void {
  const { width, height } = page.getSize();
  const rectW = Math.max(2, (Math.max(0.2, Math.min(100, box.widthPercent)) / 100) * width);
  const rectH = Math.max(2, (Math.max(0.2, Math.min(100, box.heightPercent)) / 100) * height);
  const x = Math.max(0, Math.min(width - rectW, (box.xPercent / 100) * width));
  const yFromTop = Math.max(0, Math.min(height - rectH, (box.yPercent / 100) * height));
  const y = height - yFromTop - rectH;

  page.drawRectangle({
    x,
    y,
    width: rectW,
    height: rectH,
    color: parseHexColor(box.color),
  });
}

function drawToolStampOnPage(params: {
  page: PDFPage;
  stamp: PdfPageStamp;
  boldFont: PDFFont;
  italicFont: PDFFont;
  signatureImage?: PDFImage;
}): void {
  const { page, stamp, boldFont, italicFont, signatureImage } = params;
  const { width, height } = page.getSize();
  const useSig = Boolean(stamp.includeSignature && signatureImage);
  const rawScale =
    typeof stamp.scale === 'number' && Number.isFinite(stamp.scale) ? stamp.scale : 1;
  const scale = Math.max(0.6, Math.min(2.0, rawScale));

  const baseBoxW = Math.min(118, width * 0.28);
  const boxW = Math.min(width - 8, baseBoxW * scale);
  const baseBoxH = useSig ? 44 : 24;
  const boxH = Math.min(height - 8, baseBoxH * scale);

  const x = Math.max(4, Math.min(width - boxW - 4, (stamp.xPercent / 100) * width));
  const yFromTop = Math.max(4, Math.min(height - boxH - 4, (stamp.yPercent / 100) * height));
  const y = height - yFromTop - boxH;

  page.drawRectangle({
    x,
    y,
    width: boxW,
    height: boxH,
    color: rgb(1, 1, 1),
    borderColor: rgb(0.32, 0.35, 0.4),
    borderWidth: Math.max(0.75, 0.85 * scale),
  });

  const label = stamp.costCenter.trim() || 'Kostenstelle';
  let fontSize = 9.5 * scale;
  const maxTextW = Math.max(20, boxW - 8 * scale);
  let textWidth = boldFont.widthOfTextAtSize(label, fontSize);
  if (textWidth > maxTextW) {
    fontSize = Math.max(6, fontSize * (maxTextW / textWidth));
    textWidth = boldFont.widthOfTextAtSize(label, fontSize);
  }
  const textX = x + Math.max(4 * scale, (boxW - textWidth) / 2);
  const textY = useSig ? y + boxH - 12.5 * scale : y + (boxH - fontSize) / 2 + 1.5 * scale;

  page.drawText(label, {
    x: textX,
    y: textY,
    size: fontSize,
    font: boldFont,
    color: rgb(0.08, 0.1, 0.15),
  });

  if (useSig && signatureImage) {
    const maxSigW = boxW - 10 * scale;
    const maxSigH = 25 * scale;
    const sigScale = Math.min(maxSigW / signatureImage.width, maxSigH / signatureImage.height);
    const sigW = signatureImage.width * sigScale;
    const sigH = signatureImage.height * sigScale;
    page.drawImage(signatureImage, {
      x: x + (boxW - sigW) / 2,
      y: y + 3 * scale + (maxSigH - sigH) / 2,
      width: sigW,
      height: sigH,
    });
  } else if (stamp.includeSignature) {
    const placeholder = 'Unterschrift';
    const phSize = Math.max(6, Math.round(7.4 * scale));
    const phW = italicFont.widthOfTextAtSize(placeholder, phSize);
    page.drawText(placeholder, {
      x: x + (boxW - phW) / 2,
      y: y + 4 * scale,
      size: phSize,
      font: italicFont,
      color: rgb(0.45, 0.48, 0.55),
    });
  }
}

interface AnnotationAssets {
  boldFont: PDFFont;
  italicFont: PDFFont;
  signatureImage?: PDFImage;
}

async function prepareAnnotationAssets(
  doc: PDFDocument,
  signatureDataUrl?: string,
): Promise<AnnotationAssets> {
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);
  const italicFont = await doc.embedFont(StandardFonts.HelveticaOblique);
  let signatureImage: PDFImage | undefined;
  if (signatureDataUrl) {
    const sigBytes = dataUrlToUint8Array(signatureDataUrl);
    if (sigBytes) {
      try {
        signatureImage = await doc.embedPng(sigBytes);
      } catch {
        try {
          signatureImage = await doc.embedJpg(sigBytes);
        } catch {
          signatureImage = undefined;
        }
      }
    }
  }
  return { boldFont, italicFont, signatureImage };
}

function applyAnnotationsToPage(
  page: PDFPage,
  annotations: PdfPageAnnotations | undefined,
  assets: AnnotationAssets | null,
): void {
  if (!annotations || !hasPageAnnotations(annotations)) return;
  for (const box of annotations.coverBoxes) {
    drawCoverBoxOnPage(page, box);
  }
  if (assets) {
    for (const stamp of annotations.stamps) {
      drawToolStampOnPage({
        page,
        stamp,
        boldFont: assets.boldFont,
        italicFont: assets.italicFont,
        signatureImage: assets.signatureImage,
      });
    }
  }
}

async function addUprightAnnotatedPdfPage(
  targetDoc: PDFDocument,
  sourcePdf: PDFDocument,
  pageIndex: number,
  extraRotation: PageRotation,
): Promise<PDFPage> {
  const srcPage = sourcePdf.getPage(pageIndex);
  const totalRotation = normalizeRotation(srcPage.getRotation().angle + extraRotation);
  const isQuarter = totalRotation === 90 || totalRotation === 270;
  const embedded = await safeEmbedPage(targetDoc, srcPage);
  if (!embedded) {
    const { width, height } = srcPage.getSize();
    return targetDoc.addPage(isQuarter ? [height, width] : [width, height]);
  }
  const page = targetDoc.addPage(
    isQuarter ? [embedded.height, embedded.width] : [embedded.width, embedded.height],
  );
  drawEmbeddedPageClockwise(page, embedded, 0, 0, totalRotation);
  return page;
}

function attachBookmarks(pdfDoc: PDFDocument, targets: OutlineTarget[]): void {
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

    if (idx > 0) {
      itemDict.set(PDFName.of('Prev'), itemRefs[idx - 1]);
    }
    if (idx < targets.length - 1) {
      itemDict.set(PDFName.of('Next'), itemRefs[idx + 1]);
    }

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
  image: Awaited<ReturnType<PDFDocument['embedPng']>>,
  rotation: PageRotation,
): PDFPage {
  const isQuarterTurn = rotation === 90 || rotation === 270;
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

export async function mergeDocumentsToPdf(
  items: MergeDocumentInput[],
  options: MergeOptions,
): Promise<Uint8Array> {
  const mergedPdf = await PDFDocument.create();
  mergedPdf.setTitle(options.title || 'ejsPDF Zusammenfassung');
  mergedPdf.setProducer('ejsPDF');
  mergedPdf.setCreator('ejsPDF');
  mergedPdf.setCreationDate(new Date());

  const anyStamps = items.some((item) =>
    item.selectedPages.some((p) => (p.annotations?.stamps.length ?? 0) > 0),
  );
  const assets = anyStamps
    ? await prepareAnnotationAssets(mergedPdf, options.signatureDataUrl)
    : null;

  const outlineTargets: OutlineTarget[] = [];

  for (const item of items) {
    if (item.selectedPages.length === 0) {
      continue;
    }

    let firstPageRefForDoc: PDFRef | null = null;

    if (item.fileType === 'pdf') {
      const sourcePdf = await PDFDocument.load(item.bytes, { ignoreEncryption: true });
      const totalSourcePages = sourcePdf.getPageCount();
      const validSelections = item.selectedPages.filter(
        (p) => p.pageIndex >= 0 && p.pageIndex < totalSourcePages,
      );

      if (validSelections.length === 0) {
        continue;
      }

      for (const sel of validSelections) {
        let addedPage: PDFPage;
        if (hasPageAnnotations(sel.annotations)) {
          addedPage = await addUprightAnnotatedPdfPage(
            mergedPdf,
            sourcePdf,
            sel.pageIndex,
            sel.rotation,
          );
          applyAnnotationsToPage(addedPage, sel.annotations, assets);
        } else {
          const [copiedPage] = await mergedPdf.copyPages(sourcePdf, [sel.pageIndex]);
          if (sel.rotation !== 0) {
            const currentAngle = copiedPage.getRotation().angle;
            copiedPage.setRotation(degrees(normalizeRotation(currentAngle + sel.rotation)));
          }
          addedPage = mergedPdf.addPage(copiedPage);
        }
        if (!firstPageRefForDoc) {
          firstPageRefForDoc = addedPage.ref;
        }
      }
    } else {
      const ext = item.extension.toLowerCase();
      const embeddedImage =
        ext === '.png'
          ? await mergedPdf.embedPng(item.bytes)
          : await mergedPdf.embedJpg(item.bytes);

      const firstSel = item.selectedPages[0];
      const page = addImagePageToA4(mergedPdf, embeddedImage, firstSel.rotation);
      applyAnnotationsToPage(page, firstSel.annotations, assets);
      firstPageRefForDoc = page.ref;
    }

    if (firstPageRefForDoc) {
      const cleanLabel = item.fileName.replace(/\.[^.]+$/, '');
      outlineTargets.push({
        title: cleanLabel,
        pageRef: firstPageRefForDoc,
      });
    }
  }

  if (mergedPdf.getPageCount() === 0) {
    throw new Error('Keine aktiven Seiten zum Zusammenführen ausgewählt.');
  }

  if (options.createBookmarks) {
    attachBookmarks(mergedPdf, outlineTargets);
  }

  return mergedPdf.save();
}

export interface FlatPageMergeInput {
  docId: string;
  fileName: string;
  fileType: FileType;
  extension: string;
  bytes: Uint8Array;
  /** 0-basierter Seitenindex innerhalb der Quelldatei */
  pageIndex: number;
  rotation: PageRotation;
  /** Optionale Stempel & Abdeckfelder (nur im PDF-Werkzeug) */
  annotations?: PdfPageAnnotations;
}

export async function mergeFlatPagesToPdf(
  pages: FlatPageMergeInput[],
  options: MergeOptions,
): Promise<Uint8Array> {
  if (pages.length === 0) {
    throw new Error('Keine aktiven Seiten zum Zusammenführen ausgewählt.');
  }

  const mergedPdf = await PDFDocument.create();
  mergedPdf.setTitle(options.title || 'ejsPDF Zusammenfassung');
  mergedPdf.setProducer('ejsPDF');
  mergedPdf.setCreator('ejsPDF');
  mergedPdf.setCreationDate(new Date());

  const anyStamps = pages.some((p) => (p.annotations?.stamps.length ?? 0) > 0);
  const assets = anyStamps
    ? await prepareAnnotationAssets(mergedPdf, options.signatureDataUrl)
    : null;

  const loadedPdfCache = new Map<string, PDFDocument>();
  const outlineTargets: OutlineTarget[] = [];
  let lastDocId: string | null = null;

  for (const item of pages) {
    let addedPageRef: PDFRef | null = null;

    if (item.fileType === 'pdf') {
      let sourcePdf = loadedPdfCache.get(item.docId);
      if (!sourcePdf) {
        sourcePdf = await PDFDocument.load(item.bytes, { ignoreEncryption: true });
        loadedPdfCache.set(item.docId, sourcePdf);
      }
      if (item.pageIndex < 0 || item.pageIndex >= sourcePdf.getPageCount()) {
        continue;
      }
      let added: PDFPage;
      if (hasPageAnnotations(item.annotations)) {
        added = await addUprightAnnotatedPdfPage(
          mergedPdf,
          sourcePdf,
          item.pageIndex,
          item.rotation,
        );
        applyAnnotationsToPage(added, item.annotations, assets);
      } else {
        const [copiedPage] = await mergedPdf.copyPages(sourcePdf, [item.pageIndex]);
        if (item.rotation !== 0) {
          const currentAngle = copiedPage.getRotation().angle;
          copiedPage.setRotation(degrees(normalizeRotation(currentAngle + item.rotation)));
        }
        added = mergedPdf.addPage(copiedPage);
      }
      addedPageRef = added.ref;
    } else {
      const ext = item.extension.toLowerCase();
      const embeddedImage =
        ext === '.png'
          ? await mergedPdf.embedPng(item.bytes)
          : await mergedPdf.embedJpg(item.bytes);
      const page = addImagePageToA4(mergedPdf, embeddedImage, item.rotation);
      applyAnnotationsToPage(page, item.annotations, assets);
      addedPageRef = page.ref;
    }

    if (addedPageRef && item.docId !== lastDocId) {
      lastDocId = item.docId;
      outlineTargets.push({
        title: item.fileName.replace(/\.[^.]+$/, ''),
        pageRef: addedPageRef,
      });
    }
  }

  if (mergedPdf.getPageCount() === 0) {
    throw new Error('Keine aktiven Seiten zum Zusammenführen ausgewählt.');
  }

  if (options.createBookmarks) {
    attachBookmarks(mergedPdf, outlineTargets);
  }

  return mergedPdf.save();
}

export async function extractIndividualPagesAsPdfs(
  pages: FlatPageMergeInput[],
  options?: { signatureDataUrl?: string },
): Promise<Array<{ fileName: string; data: Uint8Array }>> {
  if (pages.length === 0) {
    throw new Error('Keine aktiven Seiten zum Aufteilen ausgewählt.');
  }

  const results: Array<{ fileName: string; data: Uint8Array }> = [];
  const loadedPdfCache = new Map<string, PDFDocument>();

  for (let idx = 0; idx < pages.length; idx++) {
    const item = pages[idx];
    const singlePdf = await PDFDocument.create();
    singlePdf.setProducer('ejsPDF');
    singlePdf.setCreator('ejsPDF');

    const hasStamps = (item.annotations?.stamps.length ?? 0) > 0;
    const assets = hasStamps
      ? await prepareAnnotationAssets(singlePdf, options?.signatureDataUrl)
      : null;

    if (item.fileType === 'pdf') {
      let sourcePdf = loadedPdfCache.get(item.docId);
      if (!sourcePdf) {
        sourcePdf = await PDFDocument.load(item.bytes, { ignoreEncryption: true });
        loadedPdfCache.set(item.docId, sourcePdf);
      }
      if (item.pageIndex < 0 || item.pageIndex >= sourcePdf.getPageCount()) {
        continue;
      }
      if (hasPageAnnotations(item.annotations)) {
        const page = await addUprightAnnotatedPdfPage(
          singlePdf,
          sourcePdf,
          item.pageIndex,
          item.rotation,
        );
        applyAnnotationsToPage(page, item.annotations, assets);
      } else {
        const [copiedPage] = await singlePdf.copyPages(sourcePdf, [item.pageIndex]);
        if (item.rotation !== 0) {
          const currentAngle = copiedPage.getRotation().angle;
          copiedPage.setRotation(degrees(normalizeRotation(currentAngle + item.rotation)));
        }
        singlePdf.addPage(copiedPage);
      }
    } else {
      const ext = item.extension.toLowerCase();
      const embeddedImage =
        ext === '.png'
          ? await singlePdf.embedPng(item.bytes)
          : await singlePdf.embedJpg(item.bytes);
      const page = addImagePageToA4(singlePdf, embeddedImage, item.rotation);
      applyAnnotationsToPage(page, item.annotations, assets);
    }

    const baseName = item.fileName.replace(/\.[^.]+$/, '');
    const seq = String(idx + 1).padStart(2, '0');
    const outName = `${seq}_${baseName}_S${item.pageIndex + 1}.pdf`;
    results.push({
      fileName: outName,
      data: await singlePdf.save(),
    });
  }

  return results;
}
