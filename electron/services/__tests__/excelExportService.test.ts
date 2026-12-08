import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { generateCoverSheetWorkbookBuffer } from '../excelExportService';

const TINY_PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVQI12P8z8DwnxFIMDExMQAAJ+4E/12E4yMAAAAASUVORK5CYII=',
    'base64',
  ),
);

describe('excelExportService', () => {
  it('erstellt detailliertes BAAB/BAVO-Deckblatt exakt nach Vorlage mit SUM-Formel und Unterschrift', async () => {
    const bytes = await generateCoverSheetWorkbookBuffer(
      {
        mode: 'BAAB',
        parishName: 'Leverkusen-Schlebusch',
        recipientName: 'Florian Korb',
        recipientAddress: 'Quettinger Str. 131a, 51381 Leverkusen',
        bankDetails: 'DE82350601901010876075, GENODED1DKD',
        city: 'Leverkusen',
        exportDateGerman: '26.11.2026',
        rows: [
          {
            receiptDate: '16.10.2026',
            index: 1,
            purpose: 'Kostüme / Bastelmaterial (Deiters)',
            amount: 20.97,
            costCenter: '11706008',
          },
          {
            receiptDate: '15.10.2026',
            index: 2,
            purpose: 'Großeinkauf (METRO)',
            amount: 668.79,
            costCenter: '11706008',
          },
        ],
        totalAmount: 689.76,
      },
      TINY_PNG,
    );

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
    const sheet = wb.getWorksheet('Tabelle1')!;
    expect(sheet).toBeDefined();

    expect(sheet.getCell('A1').value).toBe('Abrechnung Auslagen für Kirchengemeinde:');
    expect(sheet.getCell('D1').value).toBe('Leverkusen-Schlebusch');
    expect(sheet.getCell('C2').value).toBe('Florian Korb');
    expect(sheet.getCell('A6').value).toBe('Belegdatum');
    expect(sheet.getCell('E6').value).toBe('Kontierung');
    expect(sheet.getCell('D7').value).toBe(20.97);
    expect(sheet.getCell('D8').value).toBe(668.79);

    const sumCell = sheet.getCell('D9').value as { formula?: string; result?: number };
    expect(sumCell.formula).toBe('SUM(D7:D8)');
    expect(sumCell.result).toBe(689.76);
    expect(sheet.getCell('B11').value).toBe('Leverkusen, 26.11.2026');
    expect(sheet.getImages().length).toBe(1);
  });

  it('erstellt kompaktes Quittungs-Deckblatt ohne Privat-/Bankdaten oder Unterschrift', async () => {
    const bytes = await generateCoverSheetWorkbookBuffer({
      mode: 'QUITTUNG',
      parishName: 'Leverkusen-Schlebusch',
      recipientName: 'Florian Korb',
      recipientAddress: 'Geheime Adresse',
      bankDetails: 'DE000000000000',
      city: 'Leverkusen',
      exportDateGerman: '26.11.2026',
      rows: [
        {
          receiptDate: '16.10.2026',
          index: 1,
          purpose: 'Brot',
          amount: 68.39,
          costCenter: '11706008',
        },
      ],
      totalAmount: 68.39,
    });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
    const sheet = wb.getWorksheet('Tabelle1')!;

    expect(sheet.getCell('A1').value).toBe('Belegdatum');
    expect(sheet.getCell('C2').value).toBe('Brot');
    const sumCell = sheet.getCell('D3').value as { formula?: string; result?: number };
    expect(sumCell.formula).toBe('SUM(D2:D2)');
    expect(sheet.getImages().length).toBe(0);
  });
});
