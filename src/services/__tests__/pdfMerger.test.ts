import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, StandardFonts, degrees } from 'pdf-lib';
import {
  A4_HEIGHT_PT,
  A4_WIDTH_PT,
  extractIndividualPagesAsPdfs,
  mergeDocumentsToPdf,
  mergeFlatPagesToPdf,
} from '../pdfMerger';

async function createSamplePdf(pageTexts: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (const text of pageTexts) {
    const page = doc.addPage([400, 600]);
    page.drawText(text, { x: 40, y: 500, size: 18, font });
  }

  return doc.save();
}

// Minimales gültiges 2x2 PNG (RGBA)
const TINY_PNG_BYTES = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVQI12P8z8DwnxFIMDExMQAAJ+4E/12E4yMAAAAASUVORK5CYII=',
    'base64',
  ),
);

describe('mergeDocumentsToPdf', () => {
  it('führt mehrere PDFs in gewünschter Reihenfolge zusammen und filtert abgewählte Seiten heraus', async () => {
    const pdfA = await createSamplePdf(['A1', 'A2', 'A3']);
    const pdfB = await createSamplePdf(['B1', 'B2']);

    const mergedBytes = await mergeDocumentsToPdf(
      [
        {
          id: 'doc-b',
          fileName: 'Rechnung_B.pdf',
          fileType: 'pdf',
          extension: '.pdf',
          bytes: pdfB,
          selectedPages: [{ pageIndex: 1, rotation: 0 }],
        },
        {
          id: 'doc-a',
          fileName: 'Quittung_A.pdf',
          fileType: 'pdf',
          extension: '.pdf',
          bytes: pdfA,
          selectedPages: [
            { pageIndex: 0, rotation: 0 },
            { pageIndex: 2, rotation: 0 },
          ],
        },
      ],
      { createBookmarks: true, title: 'Test Zusammenfassung' },
    );

    const loaded = await PDFDocument.load(mergedBytes);
    expect(loaded.getPageCount()).toBe(3);
    expect(loaded.getTitle()).toBe('Test Zusammenfassung');
  });

  it('wendet benutzerdefinierte Seitenrotationen modulo 360 an', async () => {
    const doc = await PDFDocument.create();
    const p1 = doc.addPage([400, 600]);
    p1.setRotation(degrees(90));
    doc.addPage([400, 600]);
    const sourceBytes = await doc.save();

    const mergedBytes = await mergeDocumentsToPdf(
      [
        {
          id: 'rot-doc',
          fileName: 'Gedreht.pdf',
          fileType: 'pdf',
          extension: '.pdf',
          bytes: sourceBytes,
          selectedPages: [
            { pageIndex: 0, rotation: 90 }, // 90 + 90 = 180
            { pageIndex: 1, rotation: 270 }, // 0 + 270 = 270
          ],
        },
      ],
      { createBookmarks: false },
    );

    const loaded = await PDFDocument.load(mergedBytes);
    expect(loaded.getPage(0).getRotation().angle).toBe(180);
    expect(loaded.getPage(1).getRotation().angle).toBe(270);
  });

  it('bettet Bilder sauber auf einer DIN-A4-Seite ein (Hoch- und Querformat bei Drehung)', async () => {
    const mergedBytes = await mergeDocumentsToPdf(
      [
        {
          id: 'img-1',
          fileName: 'Bon_01.png',
          fileType: 'image',
          extension: '.png',
          bytes: TINY_PNG_BYTES,
          selectedPages: [{ pageIndex: 0, rotation: 0 }],
        },
        {
          id: 'img-2',
          fileName: 'Bon_02_quer.png',
          fileType: 'image',
          extension: '.png',
          bytes: TINY_PNG_BYTES,
          selectedPages: [{ pageIndex: 0, rotation: 90 }],
        },
      ],
      { createBookmarks: true },
    );

    const loaded = await PDFDocument.load(mergedBytes);
    expect(loaded.getPageCount()).toBe(2);

    const p0Size = loaded.getPage(0).getSize();
    expect(p0Size.width).toBeCloseTo(A4_WIDTH_PT, 1);
    expect(p0Size.height).toBeCloseTo(A4_HEIGHT_PT, 1);

    const p1Size = loaded.getPage(1).getSize();
    expect(p1Size.width).toBeCloseTo(A4_HEIGHT_PT, 1);
    expect(p1Size.height).toBeCloseTo(A4_WIDTH_PT, 1);
  });

  it('erzeugt ein Outlines-Lesezeichenverzeichnis im PDF-Katalog wenn aktiviert', async () => {
    const pdf1 = await createSamplePdf(['Seite 1']);
    const pdf2 = await createSamplePdf(['Seite 1', 'Seite 2']);

    const mergedBytes = await mergeDocumentsToPdf(
      [
        {
          id: '1',
          fileName: 'Bäckerei_Rechnung.pdf',
          fileType: 'pdf',
          extension: '.pdf',
          bytes: pdf1,
          selectedPages: [{ pageIndex: 0, rotation: 0 }],
        },
        {
          id: '2',
          fileName: 'Bürobedarf_Quittung.pdf',
          fileType: 'pdf',
          extension: '.pdf',
          bytes: pdf2,
          selectedPages: [{ pageIndex: 0, rotation: 0 }],
        },
      ],
      { createBookmarks: true },
    );

    const loaded = await PDFDocument.load(mergedBytes);
    const outlines = loaded.catalog.get(PDFName.of('Outlines'));
    expect(outlines).toBeDefined();
    expect(loaded.catalog.get(PDFName.of('PageMode'))).toEqual(PDFName.of('UseOutlines'));
  });

  it('wirft einen Fehler, wenn keine aktive Seite ausgewählt ist', async () => {
    const pdf1 = await createSamplePdf(['Leer']);
    await expect(
      mergeDocumentsToPdf(
        [
          {
            id: '1',
            fileName: 'Abgewaehlt.pdf',
            fileType: 'pdf',
            extension: '.pdf',
            bytes: pdf1,
            selectedPages: [],
          },
        ],
        { createBookmarks: true },
      ),
    ).rejects.toThrow('Keine aktiven Seiten');
  });

  it('führt frei sortierte Einzelseiten über mehrere PDFs hinweg zusammen und teilt sie einzeln auf', async () => {
    const pdfA = await createSamplePdf(['A1', 'A2']);
    const pdfB = await createSamplePdf(['B1', 'B2']);

    const flatInputs = [
      {
        docId: 'b',
        fileName: 'Beta.pdf',
        fileType: 'pdf' as const,
        extension: '.pdf',
        bytes: pdfB,
        pageIndex: 1,
        rotation: 90 as const,
      },
      {
        docId: 'a',
        fileName: 'Alpha.pdf',
        fileType: 'pdf' as const,
        extension: '.pdf',
        bytes: pdfA,
        pageIndex: 0,
        rotation: 0 as const,
      },
    ];

    const mergedFlat = await mergeFlatPagesToPdf(flatInputs, {
      createBookmarks: true,
      title: 'Freie Seitenfolge',
    });
    const loaded = await PDFDocument.load(mergedFlat);
    expect(loaded.getPageCount()).toBe(2);
    expect(loaded.getPage(0).getRotation().angle).toBe(90);

    const splitFiles = await extractIndividualPagesAsPdfs(flatInputs);
    expect(splitFiles).toHaveLength(2);
    expect(splitFiles[0].fileName).toBe('01_Beta_S2.pdf');
    expect(splitFiles[1].fileName).toBe('02_Alpha_S1.pdf');

    const firstSplitPdf = await PDFDocument.load(splitFiles[0].data);
    expect(firstSplitPdf.getPageCount()).toBe(1);
    expect(firstSplitPdf.getPage(0).getRotation().angle).toBe(90);
  });

  it('rendert Abdeckfelder und Stempel inkl. Unterschrift auch auf gedrehten PDF-Seiten aufrecht (0°)', async () => {
    const doc = await PDFDocument.create();
    const p1 = doc.addPage([400, 600]);
    p1.setRotation(degrees(90));
    const font = await doc.embedFont(StandardFonts.Helvetica);
    p1.drawText('Testbeleg', { x: 40, y: 500, size: 18, font });
    const sourceBytes = await doc.save();

    const sigDataUrl = `data:image/png;base64,${Buffer.from(TINY_PNG_BYTES).toString('base64')}`;
    const annotations = {
      coverBoxes: [
        {
          id: 'cov-1',
          xPercent: 10,
          yPercent: 20,
          widthPercent: 25,
          heightPercent: 8,
          color: '#f3f4f6',
        },
      ],
      stamps: [
        {
          id: 'st-1',
          costCenter: '11706005',
          includeSignature: true,
          xPercent: 68,
          yPercent: 5,
          scale: 1.1,
        },
      ],
    };

    const mergedDocBytes = await mergeDocumentsToPdf(
      [
        {
          id: 'ann-doc',
          fileName: 'Spezial.pdf',
          fileType: 'pdf',
          extension: '.pdf',
          bytes: sourceBytes,
          selectedPages: [{ pageIndex: 0, rotation: 0, annotations }],
        },
      ],
      { createBookmarks: false, title: 'Annotiert', signatureDataUrl: sigDataUrl },
    );

    const loadedDoc = await PDFDocument.load(mergedDocBytes);
    expect(loadedDoc.getPageCount()).toBe(1);
    expect(loadedDoc.getPage(0).getRotation().angle).toBe(0);
    expect(mergedDocBytes.byteLength).toBeGreaterThan(sourceBytes.byteLength);

    const mergedFlatBytes = await mergeFlatPagesToPdf(
      [
        {
          docId: 'ann-doc',
          fileName: 'Spezial.pdf',
          fileType: 'pdf',
          extension: '.pdf',
          bytes: sourceBytes,
          pageIndex: 0,
          rotation: 0,
          annotations,
        },
      ],
      { createBookmarks: false, title: 'Annotiert Flat', signatureDataUrl: sigDataUrl },
    );
    const loadedFlat = await PDFDocument.load(mergedFlatBytes);
    expect(loadedFlat.getPageCount()).toBe(1);
    expect(loadedFlat.getPage(0).getRotation().angle).toBe(0);
  });
});
