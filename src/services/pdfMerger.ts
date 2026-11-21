import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFRef,
  degrees,
} from 'pdf-lib';
import type { FileType, MergeOptions, PageRotation } from '../types/models';

export const A4_WIDTH_PT = 595.28;
export const A4_HEIGHT_PT = 841.89;
const IMAGE_MARGIN_PT = 24;

export interface MergePageSelection {
  /** 0-basierter Seitenindex innerhalb der Quelldatei */
  pageIndex: number;
  /** Zusätzliche benutzerdefinierte Drehung in Grad */
  rotation: PageRotation;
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
): PDFRef {
  const isQuarterTurn = rotation === 90 || rotation === 270;
  const pageWidth = isQuarterTurn ? A4_HEIGHT_PT : A4_WIDTH_PT;
  const pageHeight = isQuarterTurn ? A4_WIDTH_PT : A4_HEIGHT_PT;

  const page = mergedPdf.addPage([pageWidth, pageHeight]);

  // Ziel-Abmessungen nach Drehung auf DIN A4 berechnen
  const usableWidth = A4_WIDTH_PT - IMAGE_MARGIN_PT * 2;
  const usableHeight = A4_HEIGHT_PT - IMAGE_MARGIN_PT * 2;
  const scale = Math.min(usableWidth / image.width, usableHeight / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;

  // Mittelpunkt-Transformation je nach Rotation so wählen, dass das Bild sauber zentriert auf der Seite liegt
  if (rotation === 0) {
    page.drawImage(image, {
      x: (pageWidth - drawWidth) / 2,
      y: (pageHeight - drawHeight) / 2,
      width: drawWidth,
      height: drawHeight,
    });
  } else if (rotation === 90) {
    page.drawImage(image, {
      x: (pageWidth - drawHeight) / 2 + drawHeight,
      y: (pageHeight - drawWidth) / 2,
      width: drawWidth,
      height: drawHeight,
      rotate: degrees(90),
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
    // 270 Grad
    page.drawImage(image, {
      x: (pageWidth - drawHeight) / 2,
      y: (pageHeight + drawWidth) / 2,
      width: drawWidth,
      height: drawHeight,
      rotate: degrees(270),
    });
  }

  return page.ref;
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

      const copiedPages = await mergedPdf.copyPages(
        sourcePdf,
        validSelections.map((p) => p.pageIndex),
      );

      copiedPages.forEach((copiedPage, idx) => {
        const extraRotation = validSelections[idx].rotation;
        if (extraRotation !== 0) {
          const currentAngle = copiedPage.getRotation().angle;
          copiedPage.setRotation(degrees(normalizeRotation(currentAngle + extraRotation)));
        }
        const addedPage = mergedPdf.addPage(copiedPage);
        if (!firstPageRefForDoc) {
          firstPageRefForDoc = addedPage.ref;
        }
      });
    } else {
      const ext = item.extension.toLowerCase();
      const embeddedImage =
        ext === '.png'
          ? await mergedPdf.embedPng(item.bytes)
          : await mergedPdf.embedJpg(item.bytes);

      const rotation = item.selectedPages[0].rotation;
      firstPageRefForDoc = addImagePageToA4(mergedPdf, embeddedImage, rotation);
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
