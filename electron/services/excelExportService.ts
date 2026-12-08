import ExcelJS from 'exceljs';
import type { CoverSheetDocument } from '../types';

const THIN_BORDER: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FF000000' } };
const MEDIUM_BORDER: Partial<ExcelJS.Border> = { style: 'medium', color: { argb: 'FF000000' } };

function parseGermanDateToExcelDate(raw: string): Date | string {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(raw.trim());
  if (!match) return raw;
  const day = Number(match[1]);
  const month = Number(match[2]) - 1;
  const year = Number(match[3]);
  const d = new Date(Date.UTC(year, month, day));
  return Number.isNaN(d.getTime()) ? raw : d;
}

function applyBoxBorder(
  row: ExcelJS.Row,
  startCol: number,
  endCol: number,
  borders: {
    top?: Partial<ExcelJS.Border>;
    bottom?: Partial<ExcelJS.Border>;
    left?: Partial<ExcelJS.Border>;
    right?: Partial<ExcelJS.Border>;
    inner?: Partial<ExcelJS.Border>;
  },
): void {
  for (let c = startCol; c <= endCol; c++) {
    const cell = row.getCell(c);
    cell.border = {
      top: borders.top ?? borders.inner,
      bottom: borders.bottom ?? borders.inner,
      left: c === startCol ? (borders.left ?? borders.inner) : borders.inner,
      right: c === endCol ? (borders.right ?? borders.inner) : borders.inner,
    };
  }
}

export async function generateCoverSheetWorkbookBuffer(
  doc: CoverSheetDocument,
  signaturePngBytes?: Uint8Array,
): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ejsPDF';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Tabelle1', {
    pageSetup: {
      paperSize: 9, // DIN A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      margins: {
        left: 0.7,
        right: 0.7,
        top: 0.75,
        bottom: 0.75,
        header: 0.3,
        footer: 0.3,
      },
    },
  });

  // Exakte Spaltenbreiten wie Barauslagen_Herbst_ Korb.xlsx
  sheet.columns = [
    { width: 14.51 },
    { width: 11.5 },
    { width: 60.5 },
    { width: 14.0 },
    { width: 38.51 },
  ];

  const isDetailed = doc.mode === 'BAAB' || doc.mode === 'BAVO';
  let currentRowIndex = 1;

  if (isDetailed) {
    // Zeile 1: Kirchengemeinde
    const r1 = sheet.getRow(1);
    r1.height = 23.25;
    r1.getCell(1).value = 'Abrechnung Auslagen für Kirchengemeinde:';
    r1.getCell(4).value = doc.parishName;
    sheet.mergeCells('D1:E1');
    for (let c = 1; c <= 5; c++) {
      r1.getCell(c).font = { name: 'Calibri', size: 18 };
    }
    r1.getCell(4).alignment = { horizontal: 'center', vertical: 'bottom' };
    applyBoxBorder(r1, 1, 5, {
      top: MEDIUM_BORDER,
      left: MEDIUM_BORDER,
      right: THIN_BORDER,
      bottom: THIN_BORDER,
      inner: THIN_BORDER,
    });

    // Zeile 2: Empfänger/in
    const r2 = sheet.getRow(2);
    r2.height = 23.25;
    r2.getCell(1).value = 'Empfänger/in:';
    r2.getCell(3).value = doc.recipientName;
    sheet.mergeCells('C2:E2');
    for (let c = 1; c <= 5; c++) {
      r2.getCell(c).font = { name: 'Calibri', size: 18 };
    }
    r2.getCell(3).alignment = { horizontal: 'center', vertical: 'bottom' };
    applyBoxBorder(r2, 1, 5, {
      left: MEDIUM_BORDER,
      inner: THIN_BORDER,
    });

    // Zeile 3: Anschrift
    const r3 = sheet.getRow(3);
    r3.height = 23.25;
    r3.getCell(1).value = 'Anschrift:';
    r3.getCell(3).value = doc.recipientAddress;
    sheet.mergeCells('C3:E3');
    for (let c = 1; c <= 5; c++) {
      r3.getCell(c).font = { name: 'Calibri', size: 18 };
    }
    r3.getCell(3).alignment = { horizontal: 'center', vertical: 'bottom' };
    applyBoxBorder(r3, 1, 5, {
      left: MEDIUM_BORDER,
      inner: THIN_BORDER,
    });

    // Zeile 4: Kontoverbindung
    const r4 = sheet.getRow(4);
    r4.height = 24;
    r4.getCell(1).value = 'Kontoverbindung:';
    r4.getCell(3).value = doc.bankDetails;
    sheet.mergeCells('C4:E4');
    r4.getCell(1).font = { name: 'Calibri', size: 18 };
    for (let c = 2; c <= 5; c++) {
      r4.getCell(c).font = { name: 'Calibri', size: 14 };
    }
    r4.getCell(3).alignment = { horizontal: 'center', vertical: 'bottom' };
    applyBoxBorder(r4, 1, 5, {
      left: MEDIUM_BORDER,
      bottom: MEDIUM_BORDER,
      inner: THIN_BORDER,
    });

    // Zeile 5: Trennzeile
    const r5 = sheet.getRow(5);
    r5.height = 18.75;
    applyBoxBorder(r5, 1, 5, {
      top: MEDIUM_BORDER,
      bottom: THIN_BORDER,
      inner: THIN_BORDER,
    });

    currentRowIndex = 6;
  }

  // Tabellenkopf
  const headerRow = sheet.getRow(currentRowIndex);
  headerRow.height = 13.5;
  const headers = ['Belegdatum', 'lfd.Nr.', 'Zweck', 'Ausgabe', 'Kontierung'];
  headers.forEach((title, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = title;
    cell.font = { name: 'Calibri', size: 11, bold: true };
    if (idx === 1) {
      cell.alignment = { horizontal: 'center' };
    }
  });
  applyBoxBorder(headerRow, 1, 5, { inner: THIN_BORDER });

  const dataStartRow = currentRowIndex + 1;
  let dataEndRow = dataStartRow - 1;

  doc.rows.forEach((item, idx) => {
    const rowIdx = dataStartRow + idx;
    dataEndRow = rowIdx;
    const row = sheet.getRow(rowIdx);
    row.height = 13.5;

    const cDate = row.getCell(1);
    cDate.value = parseGermanDateToExcelDate(item.receiptDate);
    cDate.numFmt = 'dd.mm.yyyy';
    cDate.font = { name: 'Calibri', size: 11 };

    const cNum = row.getCell(2);
    cNum.value = item.index;
    cNum.font = { name: 'Calibri', size: 11 };
    cNum.alignment = { horizontal: 'center' };

    const cPurpose = row.getCell(3);
    cPurpose.value = item.purpose;
    cPurpose.font = { name: 'Calibri', size: 11 };

    const cAmount = row.getCell(4);
    cAmount.value = item.amount;
    cAmount.numFmt = '#,##0.00" €"';
    cAmount.font = { name: 'Calibri', size: 11 };

    const cCc = row.getCell(5);
    cCc.value = item.costCenter;
    cCc.font = { name: 'Calibri', size: 11 };

    applyBoxBorder(row, 1, 5, { inner: THIN_BORDER });
  });

  // Summenzeile
  const sumRowIndex = Math.max(dataEndRow + 1, dataStartRow);
  const sumRow = sheet.getRow(sumRowIndex);
  sumRow.height = 18.75;
  sumRow.getCell(1).value = 'Summe';
  sumRow.getCell(1).font = { name: 'Calibri', size: 14, bold: true };

  const sumCell = sumRow.getCell(4);
  if (dataEndRow >= dataStartRow) {
    sumCell.value = {
      formula: `SUM(D${dataStartRow}:D${dataEndRow})`,
      result: doc.totalAmount,
    };
  } else {
    sumCell.value = 0;
  }
  sumCell.numFmt = '#,##0.00" €"';
  sumCell.font = { name: 'Calibri', size: 14, bold: true };
  applyBoxBorder(sumRow, 1, 5, { inner: THIN_BORDER });

  if (isDetailed) {
    const spacerAfterSum = sumRowIndex + 1;
    sheet.getRow(spacerAfterSum).height = 13.5;
    applyBoxBorder(sheet.getRow(spacerAfterSum), 1, 5, { inner: THIN_BORDER });

    const dateRowIdx = spacerAfterSum + 1;
    const dateRow = sheet.getRow(dateRowIdx);
    dateRow.height = 13.5;
    dateRow.getCell(1).value = 'Ort, Datum:';
    dateRow.getCell(1).font = { name: 'Calibri', size: 11 };
    dateRow.getCell(2).value = `${doc.city}, ${doc.exportDateGerman}`;
    dateRow.getCell(2).font = { name: 'Calibri', size: 11 };
    dateRow.getCell(2).alignment = { horizontal: 'center' };
    sheet.mergeCells(`B${dateRowIdx}:C${dateRowIdx}`);
    applyBoxBorder(dateRow, 1, 5, { inner: THIN_BORDER });

    const truthRowIdx = dateRowIdx + 1;
    const truthRow = sheet.getRow(truthRowIdx);
    truthRow.height = 13.5;
    truthRow.getCell(1).value = 'für die Richtigkeit:';
    truthRow.getCell(1).font = { name: 'Calibri', size: 11 };
    sheet.mergeCells(`A${truthRowIdx}:B${truthRowIdx}`);
    applyBoxBorder(truthRow, 1, 5, { inner: THIN_BORDER });

    const sigTopIdx = truthRowIdx + 1;
    const sigBotIdx = sigTopIdx + 1;
    sheet.getRow(sigTopIdx).height = 18;
    sheet.getRow(sigBotIdx).height = 18;
    sheet.mergeCells(`A${sigTopIdx}:B${sigBotIdx}`);
    applyBoxBorder(sheet.getRow(sigTopIdx), 1, 5, { inner: THIN_BORDER });
    applyBoxBorder(sheet.getRow(sigBotIdx), 1, 5, { inner: THIN_BORDER });

    const sigLabelIdx = sigBotIdx + 1;
    const sigLabelRow = sheet.getRow(sigLabelIdx);
    sigLabelRow.height = 13.5;
    sigLabelRow.getCell(1).value = 'Unterschrift';
    sigLabelRow.getCell(1).font = { name: 'Calibri', size: 11 };
    applyBoxBorder(sigLabelRow, 1, 5, { inner: THIN_BORDER });

    if (signaturePngBytes && signaturePngBytes.length > 0) {
      const imageId = workbook.addImage({
        buffer: Buffer.from(signaturePngBytes) as unknown as ExcelJS.Buffer,
        extension: 'png',
      });
      sheet.addImage(imageId, {
        tl: { col: 0.1, row: sigTopIdx - 0.9 },
        ext: { width: 140, height: 42 },
      });
    }
  }

  const outBuffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(outBuffer);
}
