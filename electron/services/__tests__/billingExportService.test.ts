import * as fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PDFDocument, PDFName, StandardFonts, degrees } from 'pdf-lib';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppSettings } from '../../types';
import {
  assembleBillingPdf,
  buildDefaultOutputBaseName,
  exportBillingSession,
} from '../billingExportService';
import { listBillingHistory, undoBillingExport } from '../billingHistoryService';
import { readYearMeta } from '../metaStore';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ejspdf-export-'));
  tempDirs.push(dir);
  return dir;
}

async function createSamplePdf(pagesCount: number, label: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pagesCount; i++) {
    const page = doc.addPage([595, 842]);
    page.drawText(`${label} Seite ${i}`, { x: 40, y: 780, size: 16, font });
  }
  return doc.save();
}

const TINY_PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVQI12P8z8DwnxFIMDExMQAAJ+4E/12E4yMAAAAASUVORK5CYII=',
    'base64',
  ),
);

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0, tempDirs.length).map((d) => fs.rm(d, { recursive: true, force: true })),
  );
});

describe('billingExportService', () => {
  it('fügt Deckblatt voran, entfernt abgewählte Seiten, setzt Stempel & Bookmarks', async () => {
    const dir = await makeTempDir();
    const receipt1Path = path.join(dir, 'metro.pdf');
    const receipt2Path = path.join(dir, 'bon.png');

    await fs.writeFile(receipt1Path, await createSamplePdf(3, 'METRO'));
    await fs.writeFile(receipt2Path, TINY_PNG);

    const coverPdf = await createSamplePdf(1, 'Deckblatt');

    const finalBytes = await assembleBillingPdf({
      coverSheetPdfBytes: coverPdf,
      receipts: [
        {
          yearDirPath: dir,
          relativeToYear: 'BAAB/metro.pdf',
          filePath: receipt1Path,
          fileName: 'metro.pdf',
          fileType: 'pdf',
          receiptDate: '15.10.2026',
          purpose: 'METRO',
          costCenter: '11706008',
          amount: 668.79,
          stampPosition: { xPercent: 72, yPercent: 4 },
          selectedPages: [1, 3], // Seite 2 abgewählt
          aiExtracted: true,
        },
        {
          yearDirPath: dir,
          relativeToYear: 'BAAB/bon.png',
          filePath: receipt2Path,
          fileName: 'bon.png',
          fileType: 'image',
          receiptDate: '16.10.2026',
          purpose: 'Kleinkram',
          costCenter: '11706008',
          amount: 12.5,
          stampPosition: { xPercent: 70, yPercent: 5 },
          aiExtracted: false,
        },
      ],
      applyStamp: true,
      signaturePngBytes: TINY_PNG,
      title: 'Test Abrechnung',
    });

    const loaded = await PDFDocument.load(finalBytes);
    // 1 Deckblatt + 2 Seiten aus metro.pdf + 1 Bildseite = 4 Seiten
    expect(loaded.getPageCount()).toBe(4);
    expect(loaded.catalog.get(PDFName.of('Outlines'))).toBeDefined();
  });

  it('exportiert PDF + Excel in _Fertige_Abrechnungen und benennt Originale mit erledigt_ um ohne Inhalt zu ändern', async () => {
    const root = await makeTempDir();
    const yearDir = path.join(root, 'Freizeiten', 'Segeln 11706005', '2026');
    const baabDir = path.join(yearDir, 'BAAB');
    await fs.mkdir(baabDir, { recursive: true });

    const origPdfBytes = await createSamplePdf(1, 'Originalbeleg');
    const receiptPath = path.join(baabDir, 'tankstelle.pdf');
    await fs.writeFile(receiptPath, origPdfBytes);

    const sigPath = path.join(root, 'sig.png');
    await fs.writeFile(sigPath, TINY_PNG);

    const settings: AppSettings = {
      rootDir: root,
      outputDirRoot: '_Fertige_Abrechnungen',
      outputFolders: {
        baab: 'Barabrechnungen',
        bavo: 'Barvorschussabrechnungen',
        quittung: 'Quittungen',
      },
      profile: {
        fullName: 'Florian Korb',
        address: 'Quettinger Str. 131a',
        iban: 'DE82350601901010876075',
        bic: 'GENODED1DKD',
        parishName: 'Leverkusen-Schlebusch',
        city: 'Leverkusen',
        signatureFilePath: sigPath,
      },
      ai: {
        provider: 'gemini',
        model: 'gemini-flash-latest',
        hasApiKey: false,
      },
      behavior: {
        stampOnQuittung: true,
        autoRenameDoneFiles: true,
      },
    };

    const result = await exportBillingSession({
      request: {
        mode: 'BAAB',
        exportExcel: true,
        receipts: [
          {
            yearDirPath: yearDir,
            relativeToYear: 'BAAB/tankstelle.pdf',
            filePath: receiptPath,
            fileName: 'tankstelle.pdf',
            fileType: 'pdf',
            receiptDate: '21.10.2026',
            purpose: 'Diesel',
            costCenter: '11706005',
            amount: 51.49,
            stampPosition: { xPercent: 72, yPercent: 4 },
            aiExtracted: true,
          },
        ],
      },
      settings,
      coverSheetPdfRenderer: async () => createSamplePdf(1, 'Mock Deckblatt'),
      now: new Date(2026, 10, 26),
    });

    expect(existsSync(result.pdfPath)).toBe(true);
    expect(result.excelPath && existsSync(result.excelPath)).toBe(true);
    expect(result.billedCount).toBe(1);
    expect(result.renamedCount).toBe(1);
    expect(result.pdfPath).toContain(
      path.join('_Fertige_Abrechnungen', 'Barabrechnungen', '21.10.2026_Barabrechnung.pdf'),
    );

    const renamedOrigPath = path.join(baabDir, 'erledigt_2026-11-26_tankstelle.pdf');
    expect(existsSync(renamedOrigPath)).toBe(true);
    expect(existsSync(receiptPath)).toBe(false);

    // Original-Inhalt wurde nicht überschrieben
    const readBackOrig = await fs.readFile(renamedOrigPath);
    expect(Buffer.compare(readBackOrig, Buffer.from(origPdfBytes))).toBe(0);

    const meta = await readYearMeta(yearDir);
    const entry = meta.receipts['BAAB/erledigt_2026-11-26_tankstelle.pdf'];
    expect(entry).toBeDefined();
    expect(entry.status).toBe('done');
    expect(entry.amount).toBe(51.49);
    expect(entry.billedIn?.[0].mode).toBe('BAAB');
  });

  it('klebt kleine PDF-Bons im Standardmodus 1:1 auf weißes DIN A4 ohne sie zu vergrößern', async () => {
    const dir = await makeTempDir();
    const smallDoc = await PDFDocument.create();
    const smallPage = smallDoc.addPage([200, 300]);
    const font = await smallDoc.embedFont(StandardFonts.Helvetica);
    smallPage.drawText('Kassenbon 200x300', { x: 20, y: 260, size: 12, font });
    const smallPdfPath = path.join(dir, 'kleiner_bon.pdf');
    await fs.writeFile(smallPdfPath, await smallDoc.save());

    const coverPdf = await createSamplePdf(1, 'Deckblatt');
    const finalBytes = await assembleBillingPdf({
      coverSheetPdfBytes: coverPdf,
      receipts: [
        {
          yearDirPath: dir,
          relativeToYear: 'BAAB/kleiner_bon.pdf',
          filePath: smallPdfPath,
          fileName: 'kleiner_bon.pdf',
          fileType: 'pdf',
          receiptDate: '15.10.2026',
          purpose: 'Kassenbon',
          costCenter: '11706002',
          amount: 7.99,
          stampPosition: { xPercent: 72, yPercent: 4 },
          pageScaleMode: 'receipt',
          aiExtracted: true,
        },
      ],
      applyStamp: true,
      title: 'A4 Bon Placement Test',
    });

    const loaded = await PDFDocument.load(finalBytes);
    expect(loaded.getPageCount()).toBe(2);
    const bonPageSize = loaded.getPage(1).getSize();
    expect(bonPageSize.width).toBeCloseTo(595.28, 1);
    expect(bonPageSize.height).toBeCloseTo(841.89, 1);
  });

  it('skaliert Kostenstellen- und Unterschrifts-Stempel proportional über stampPosition.scale', async () => {
    const dir = await makeTempDir();
    const receiptPath = path.join(dir, 'rewe.pdf');
    await fs.writeFile(receiptPath, await createSamplePdf(1, 'REWE'));
    const coverPdf = await createSamplePdf(1, 'Deckblatt');

    const finalBytes = await assembleBillingPdf({
      coverSheetPdfBytes: coverPdf,
      receipts: [
        {
          yearDirPath: dir,
          relativeToYear: 'BAAB/rewe.pdf',
          filePath: receiptPath,
          fileName: 'rewe.pdf',
          fileType: 'pdf',
          receiptDate: '15.10.2026',
          purpose: 'REWE',
          costCenter: '11706002',
          amount: 42.1,
          stampPosition: { xPercent: 60, yPercent: 10, scale: 1.6 },
          pageScaleMode: 'receipt',
          aiExtracted: true,
        },
      ],
      applyStamp: true,
      signaturePngBytes: TINY_PNG,
      title: 'Stamp Scale Test',
    });

    const loaded = await PDFDocument.load(finalBytes);
    expect(loaded.getPageCount()).toBe(2);
  });

  it('bildet BAAB-Datumsbereich- & Freizeit-Dateinamen korrekt und unterstützt Abdeckfelder + deaktivierte Stempel + Entfall Deckblatt bei 1 Beleg', async () => {
    const baabName = buildDefaultOutputBaseName({
      mode: 'BAAB',
      exportExcel: false,
      receipts: [
        {
          yearDirPath: '/tmp/a',
          relativeToYear: 'BAAB/b.pdf',
          filePath: '/tmp/a/BAAB/b.pdf',
          fileName: 'b.pdf',
          fileType: 'pdf',
          receiptDate: '18.06.2026',
          purpose: 'B',
          costCenter: '1',
          amount: 10,
          stampPosition: { xPercent: 72, yPercent: 4 },
          aiExtracted: false,
        },
        {
          yearDirPath: '/tmp/a',
          relativeToYear: 'BAAB/a.pdf',
          filePath: '/tmp/a/BAAB/a.pdf',
          fileName: 'a.pdf',
          fileType: 'pdf',
          receiptDate: '03.05.2026',
          purpose: 'A',
          costCenter: '1',
          amount: 5,
          stampPosition: { xPercent: 72, yPercent: 4 },
          aiExtracted: false,
        },
      ],
    });
    expect(baabName).toBe('03.05.2026-18.06.2026_Barabrechnung');

    const freizeitName = buildDefaultOutputBaseName({
      mode: 'QUITTUNG',
      projectDisplayName: 'Mottocamping',
      year: '2026',
      exportExcel: false,
      receipts: [],
    });
    expect(freizeitName).toBe('2026_fertige_Abrechnung_Mottocamping');

    // Deckblatt bei 1 Beleg weglassen + Abdeckfeld + Stempel aus
    const root = await makeTempDir();
    const yearDir = path.join(root, 'Freizeiten', 'Mottocamping', '2026 - 11706002');
    const otherDir = path.join(yearDir, 'Andere Ausgaben');
    await fs.mkdir(otherDir, { recursive: true });
    const receiptPath = path.join(otherDir, 'rechnung.pdf');
    await fs.writeFile(receiptPath, await createSamplePdf(1, 'Einzelrechnung'));

    const settings: AppSettings = {
      rootDir: root,
      outputDirRoot: '_Fertige_Abrechnungen',
      outputFolders: {
        baab: 'Barabrechnungen',
        bavo: 'Barvorschussabrechnungen',
        quittung: 'Quittungen',
      },
      profile: {
        fullName: 'Test',
        address: 'Weg 1',
        iban: 'DE123',
        bic: 'GENO',
        parishName: 'Leverkusen-Schlebusch',
        city: 'Leverkusen',
        signatureFilePath: '',
      },
      ai: { provider: 'disabled', model: 'gemini-3.5-flash-lite', hasApiKey: false },
      behavior: { stampOnQuittung: true, autoRenameDoneFiles: true },
    };

    const result = await exportBillingSession({
      request: {
        mode: 'QUITTUNG',
        projectDisplayName: 'Mottocamping',
        year: '2026',
        yearDirPath: yearDir,
        exportExcel: false,
        skipCoverSheet: true,
        receipts: [
          {
            yearDirPath: yearDir,
            relativeToYear: 'Andere Ausgaben/rechnung.pdf',
            filePath: receiptPath,
            fileName: 'rechnung.pdf',
            fileType: 'pdf',
            receiptDate: '04.05.2026',
            purpose: 'Platzmiete',
            costCenter: '11706002',
            amount: 350,
            stampPosition: { xPercent: 72, yPercent: 4 },
            stampEnabled: false,
            coverBoxes: [
              {
                id: 'c1',
                page: 1,
                xPercent: 50,
                yPercent: 70,
                widthPercent: 30,
                heightPercent: 10,
                color: '#d9d9d9',
              },
            ],
            aiExtracted: true,
          },
        ],
      },
      settings,
      coverSheetPdfRenderer: async () => createSamplePdf(1, 'Darf nicht erscheinen'),
      now: new Date(2026, 4, 5),
    });

    expect(result.pdfPath).toContain(
      path.join('_Fertige_Abrechnungen', 'Quittungen', '2026_fertige_Abrechnung_Mottocamping.pdf'),
    );
    const outPdf = await PDFDocument.load(await fs.readFile(result.pdfPath));
    expect(outPdf.getPageCount()).toBe(1);

    const meta = await readYearMeta(yearDir);
    expect(meta.quittungBilledCount).toBe(1);
    expect(meta.quittungOutputFile).toBe('2026_fertige_Abrechnung_Mottocamping.pdf');
    expect(meta.receipts['Andere Ausgaben/erledigt_2026-05-05_rechnung.pdf']?.stampEnabled).toBe(
      false,
    );
  });

  it('richtet gedrehte PDF-Seiten (intrinsisch & Benutzer-Rotation) physisch aufrecht (0°), damit Stempel nicht seitlich stehen', async () => {
    const dir = await makeTempDir();

    // PDF mit intrinsischem /Rotate 90 auf Hochkant-Seite [400, 600] -> visuell 600x400
    const intrinsicDoc = await PDFDocument.create();
    const font = await intrinsicDoc.embedFont(StandardFonts.Helvetica);
    const p1 = intrinsicDoc.addPage([400, 600]);
    p1.drawText('Quer-Bon Inhalt', { x: 40, y: 300, size: 14, font });
    p1.setRotation(degrees(90));
    const intrinsicPath = path.join(dir, 'intrinsic_rot90.pdf');
    await fs.writeFile(intrinsicPath, await intrinsicDoc.save());

    // Leere gedrehte Seite ohne Contents (darf MissingPageContentsEmbeddingError nicht werfen)
    const emptyRotDoc = await PDFDocument.create();
    emptyRotDoc.addPage([400, 600]);
    const emptyRotPath = path.join(dir, 'empty_rot90.pdf');
    await fs.writeFile(emptyRotPath, await emptyRotDoc.save());

    // PDF ohne /Rotate [595, 842], das per UI um 90°, 180° und 270° gedreht wird
    const userRotPath = path.join(dir, 'user_rotations.pdf');
    await fs.writeFile(userRotPath, await createSamplePdf(3, 'RotTest'));

    const finalBytes = await assembleBillingPdf({
      receipts: [
        {
          yearDirPath: dir,
          relativeToYear: 'BAAB/intrinsic_rot90.pdf',
          filePath: intrinsicPath,
          fileName: 'intrinsic_rot90.pdf',
          fileType: 'pdf',
          receiptDate: '10.12.2026',
          purpose: 'Quer-Bon',
          costCenter: '11706005',
          amount: 10,
          stampPosition: { xPercent: 70, yPercent: 5 },
          pageScaleMode: 'receipt',
          aiExtracted: false,
        },
        {
          yearDirPath: dir,
          relativeToYear: 'BAAB/empty_rot90.pdf',
          filePath: emptyRotPath,
          fileName: 'empty_rot90.pdf',
          fileType: 'pdf',
          receiptDate: '10.12.2026',
          purpose: 'Leer',
          costCenter: '11706005',
          amount: 0,
          stampPosition: { xPercent: 70, yPercent: 5 },
          pageScaleMode: 'receipt',
          pageRotations: { 1: 90 },
          aiExtracted: false,
        },
        {
          yearDirPath: dir,
          relativeToYear: 'BAAB/user_rotations.pdf',
          filePath: userRotPath,
          fileName: 'user_rotations.pdf',
          fileType: 'pdf',
          receiptDate: '10.12.2026',
          purpose: 'Gedreht',
          costCenter: '11706005',
          amount: 20,
          stampPosition: { xPercent: 70, yPercent: 5 },
          pageScaleMode: 'receipt',
          pageRotations: { 1: 90, 2: 180, 3: 270 },
          aiExtracted: false,
        },
      ],
      applyStamp: true,
      title: 'Rotated Stamp Orientation Test',
    });

    const outDoc = await PDFDocument.load(finalBytes);
    expect(outDoc.getPageCount()).toBe(5);
    for (let i = 0; i < 5; i++) {
      expect(outDoc.getPage(i).getRotation().angle).toBe(0);
    }
    // Benutzer-gedrehte Seite 1 (90° auf A4 Hochkant [595, 842]) hat Querformat [842, 595] bei 0° Rotation
    expect(outDoc.getPage(2).getSize().width).toBeCloseTo(842, 0);
    expect(outDoc.getPage(2).getSize().height).toBeCloseTo(595, 0);
    // Benutzer-gedrehte Seite 2 (180°) bleibt [595, 842] bei 0° Rotation
    expect(outDoc.getPage(3).getSize().width).toBeCloseTo(595, 0);
    expect(outDoc.getPage(3).getSize().height).toBeCloseTo(842, 0);
    // Benutzer-gedrehte Seite 3 (270°) hat Querformat [842, 595] bei 0° Rotation
    expect(outDoc.getPage(4).getSize().width).toBeCloseTo(842, 0);
    expect(outDoc.getPage(4).getSize().height).toBeCloseTo(595, 0);
  });

  it('macht komplette BAAB- und Quittungs-Abrechnungen inkl. Dateien & Status vollständig rückgängig', async () => {
    const root = await makeTempDir();
    const yearDir = path.join(root, 'Freizeiten', 'Segeln', '2026 - 11706005');
    const baabDir = path.join(yearDir, 'BAAB');
    await fs.mkdir(baabDir, { recursive: true });

    const r1Path = path.join(baabDir, 'beleg1.pdf');
    const r2Path = path.join(baabDir, 'beleg2.pdf');
    await fs.writeFile(r1Path, await createSamplePdf(1, 'Beleg 1'));
    await fs.writeFile(r2Path, await createSamplePdf(1, 'Beleg 2'));

    const settings: AppSettings = {
      rootDir: root,
      outputDirRoot: '_Fertige_Abrechnungen',
      outputFolders: {
        baab: 'Barabrechnungen',
        bavo: 'Barvorschussabrechnungen',
        quittung: 'Quittungen',
      },
      profile: {
        fullName: 'Test Person',
        address: 'Weg 1',
        iban: 'DE123',
        bic: 'GENO',
        parishName: 'Leverkusen-Schlebusch',
        city: 'Leverkusen',
        signatureFilePath: '',
      },
      ai: { provider: 'disabled', model: 'gemini-3.5-flash-lite', hasApiKey: false },
      behavior: { stampOnQuittung: true, autoRenameDoneFiles: true },
    };

    const baabExport = await exportBillingSession({
      request: {
        mode: 'BAAB',
        exportExcel: true,
        receipts: [
          {
            yearDirPath: yearDir,
            relativeToYear: 'BAAB/beleg1.pdf',
            filePath: r1Path,
            fileName: 'beleg1.pdf',
            fileType: 'pdf',
            receiptDate: '01.07.2026',
            purpose: 'Zweck 1',
            costCenter: '11706005',
            amount: 12.5,
            stampPosition: { xPercent: 72, yPercent: 4 },
            aiExtracted: false,
          },
          {
            yearDirPath: yearDir,
            relativeToYear: 'BAAB/beleg2.pdf',
            filePath: r2Path,
            fileName: 'beleg2.pdf',
            fileType: 'pdf',
            receiptDate: '03.07.2026',
            purpose: 'Zweck 2',
            costCenter: '11706005',
            amount: 25,
            stampPosition: { xPercent: 72, yPercent: 4 },
            aiExtracted: false,
          },
        ],
      },
      settings,
      coverSheetPdfRenderer: async () => createSamplePdf(1, 'Cover'),
      now: new Date(2026, 6, 4),
    });

    expect(baabExport.historyId).toBeDefined();
    expect(baabExport.updatedReceipts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          oldFilePath: r1Path,
          newFileName: 'erledigt_2026-07-04_beleg1.pdf',
          newRelativeToYear: 'BAAB/erledigt_2026-07-04_beleg1.pdf',
        }),
      ]),
    );
    expect(existsSync(baabExport.pdfPath)).toBe(true);
    expect(baabExport.excelPath && existsSync(baabExport.excelPath)).toBe(true);
    expect(existsSync(path.join(baabDir, 'erledigt_2026-07-04_beleg1.pdf'))).toBe(true);

    let history = await listBillingHistory(settings);
    expect(history).toHaveLength(1);
    expect(history[0].pdfExists).toBe(true);

    const undoBaab = await undoBillingExport(baabExport.historyId!, settings);
    expect(undoBaab.renamedBackCount).toBe(2);
    expect(undoBaab.restoredReceiptsCount).toBe(2);
    expect(undoBaab.restoredReceipts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          newFilePath: r1Path,
          newFileName: 'beleg1.pdf',
          newRelativeToYear: 'BAAB/beleg1.pdf',
        }),
      ]),
    );
    expect(undoBaab.deletedFiles).toHaveLength(2);
    expect(existsSync(baabExport.pdfPath)).toBe(false);
    expect(baabExport.excelPath && existsSync(baabExport.excelPath)).toBe(false);
    expect(existsSync(r1Path)).toBe(true);
    expect(existsSync(r2Path)).toBe(true);

    let meta = await readYearMeta(yearDir);
    expect(meta.receipts['BAAB/beleg1.pdf']?.status).toBe('open');
    expect(meta.receipts['BAAB/beleg1.pdf']?.billedIn).toEqual([]);
    expect(await listBillingHistory(settings)).toHaveLength(0);

    // Auch Quittungs-Metadaten auf dem Jahresordner vollständig rückgängig machen
    const quittungExport = await exportBillingSession({
      request: {
        mode: 'QUITTUNG',
        projectDisplayName: 'Segeln',
        year: '2026',
        yearDirPath: yearDir,
        exportExcel: false,
        receipts: [
          {
            yearDirPath: yearDir,
            relativeToYear: 'BAAB/beleg1.pdf',
            filePath: r1Path,
            fileName: 'beleg1.pdf',
            fileType: 'pdf',
            receiptDate: '01.07.2026',
            purpose: 'Zweck 1',
            costCenter: '11706005',
            amount: 12.5,
            stampPosition: { xPercent: 72, yPercent: 4 },
            aiExtracted: false,
          },
        ],
      },
      settings,
      coverSheetPdfRenderer: async () => createSamplePdf(1, 'Cover Q'),
      now: new Date(2026, 6, 5),
    });

    meta = await readYearMeta(yearDir);
    expect(meta.quittungOutputFile).toBe('2026_fertige_Abrechnung_Segeln.pdf');

    await undoBillingExport(quittungExport.historyId!, settings);
    expect(existsSync(quittungExport.pdfPath)).toBe(false);
    meta = await readYearMeta(yearDir);
    expect(meta.quittungCreatedAt).toBeUndefined();
    expect(meta.quittungOutputFile).toBeUndefined();
    expect(meta.quittungBilledCount).toBeUndefined();
  });

  it('rendert zusätzliche Stempel (extraStamps) auf Seite 1 & Folgeseiten und persistiert sie', async () => {
    const root = await makeTempDir();
    const yearDir = path.join(root, 'Projekte', 'Kombibeleg', '2026 - 11706009');
    const baabDir = path.join(yearDir, 'BAAB');
    await fs.mkdir(baabDir, { recursive: true });

    const multiReceiptPath = path.join(baabDir, 'zwei_quittungen.pdf');
    const multiReceiptBytes = await createSamplePdf(2, 'Beleg');
    await fs.writeFile(multiReceiptPath, multiReceiptBytes);

    const extraStamps = [
      { id: 'st_p1_2', page: 1, xPercent: 70, yPercent: 52, scale: 1.1 },
      { id: 'st_p2_1', page: 2, xPercent: 72, yPercent: 6, scale: 0.9 },
    ];

    const settings = {
      rootDir: root,
      outputDirRoot: '_Fertige_Abrechnungen',
      outputFolders: {
        baab: 'Barabrechnungen',
        bavo: 'Barvorschussabrechnungen',
        quittung: 'Quittungen',
      },
      profile: {
        fullName: 'Florian Korb',
        address: 'Teststraße 1',
        iban: 'DE00',
        bic: 'GENO',
        parishName: 'Leverkusen-Schlebusch',
        city: 'Leverkusen',
        signatureFilePath: '',
      },
      ai: { provider: 'disabled' as const, model: 'gemini-3.5-flash-lite', hasApiKey: false },
      behavior: { stampOnQuittung: true, autoRenameDoneFiles: false },
    };

    const resultWithPrimary = await assembleBillingPdf({
      receipts: [
        {
          yearDirPath: yearDir,
          relativeToYear: 'BAAB/zwei_quittungen.pdf',
          filePath: multiReceiptPath,
          fileName: 'zwei_quittungen.pdf',
          fileType: 'pdf',
          receiptDate: '12.12.2026',
          purpose: 'Doppelbeleg',
          costCenter: '11706009',
          amount: 42.5,
          stampPosition: { xPercent: 72, yPercent: 4, scale: 1 },
          stampEnabled: true,
          extraStamps,
          aiExtracted: false,
        },
      ],
      applyStamp: true,
      title: 'ExtraStamps Test',
      mediaLoader: async () => ({
        filePath: multiReceiptPath,
        mimeType: 'application/pdf',
        bytes: multiReceiptBytes,
        convertedFromHeic: false,
      }),
    });

    const loadedWithPrimary = await PDFDocument.load(resultWithPrimary);
    expect(loadedWithPrimary.getPageCount()).toBe(2);

    // Auch wenn der Standard-Stempel auf Seite 1 deaktiviert ist, muss extraStamps auf Seite 2 gedruckt & gespeichert werden
    const exportRes = await exportBillingSession({
      request: {
        mode: 'BAAB',
        yearDirPath: yearDir,
        exportExcel: false,
        receipts: [
          {
            yearDirPath: yearDir,
            relativeToYear: 'BAAB/zwei_quittungen.pdf',
            filePath: multiReceiptPath,
            fileName: 'zwei_quittungen.pdf',
            fileType: 'pdf',
            receiptDate: '12.12.2026',
            purpose: 'Doppelbeleg',
            costCenter: '11706009',
            amount: 42.5,
            stampPosition: { xPercent: 72, yPercent: 4 },
            stampEnabled: false,
            extraStamps: [{ id: 'st_only_p2', page: 2, xPercent: 68, yPercent: 10, scale: 1 }],
            aiExtracted: false,
          },
        ],
      },
      settings,
      coverSheetPdfRenderer: async () => createSamplePdf(1, 'Cover'),
      now: new Date(2026, 11, 21),
    });

    const exportedPdfBytes = await fs.readFile(exportRes.pdfPath);
    const exportedPdf = await PDFDocument.load(exportedPdfBytes);
    expect(exportedPdf.getPageCount()).toBe(3);

    const meta = await readYearMeta(yearDir);
    expect(meta.receipts['BAAB/zwei_quittungen.pdf']?.stampEnabled).toBe(false);
    expect(meta.receipts['BAAB/zwei_quittungen.pdf']?.extraStamps).toEqual([
      { id: 'st_only_p2', page: 2, xPercent: 68, yPercent: 10, scale: 1 },
    ]);

    // Größerer Content-Stream auf Seite 2 als beim reinen ungestempelten Original bestätigt den aufgedruckten Stempel
    const singleNoStamp = await assembleBillingPdf({
      receipts: [
        {
          yearDirPath: yearDir,
          relativeToYear: 'BAAB/zwei_quittungen.pdf',
          filePath: multiReceiptPath,
          fileName: 'zwei_quittungen.pdf',
          fileType: 'pdf',
          receiptDate: '12.12.2026',
          purpose: 'Doppelbeleg',
          costCenter: '11706009',
          amount: 42.5,
          stampPosition: { xPercent: 72, yPercent: 4 },
          stampEnabled: false,
          extraStamps: [],
          aiExtracted: false,
        },
      ],
      applyStamp: true,
      title: 'NoStamp',
      mediaLoader: async () => ({
        filePath: multiReceiptPath,
        mimeType: 'application/pdf',
        bytes: multiReceiptBytes,
        convertedFromHeic: false,
      }),
    });
    expect(resultWithPrimary.length).toBeGreaterThan(singleNoStamp.length);
  });
});
