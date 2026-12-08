import type { CoverSheetDocument } from '../types';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatEuroCell(amount: number): string {
  return `${new Intl.NumberFormat('de-DE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)} €`;
}

export function buildCoverSheetHtml(doc: CoverSheetDocument): string {
  const isDetailed = doc.mode === 'BAAB' || doc.mode === 'BAVO';

  const rowHtml = doc.rows
    .map(
      (r) => `
      <tr>
        <td class="col-date">${escapeHtml(r.receiptDate || '–')}</td>
        <td class="col-idx">${r.index}</td>
        <td class="col-purpose">${escapeHtml(r.purpose || '–')}</td>
        <td class="col-amount">${formatEuroCell(r.amount)}</td>
        <td class="col-cc">${escapeHtml(r.costCenter || '')}</td>
      </tr>`,
    )
    .join('\n');

  // Bei Barauslagen-Vorlage mind. 3 Leerzeilen optisch wie im Original oder direkt Summe
  const emptyFillerCount = isDetailed && doc.rows.length < 15 ? Math.min(3, 18 - doc.rows.length) : 0;
  const fillerRows = Array.from({ length: emptyFillerCount })
    .map(
      () => `
      <tr class="filler-row">
        <td>&nbsp;</td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
      </tr>`,
    )
    .join('\n');

  const headerSection = isDetailed
    ? `
    <table class="header-table">
      <colgroup>
        <col style="width: 10.4%;" />
        <col style="width: 8.3%;" />
        <col style="width: 43.5%;" />
        <col style="width: 10.1%;" />
        <col style="width: 27.7%;" />
      </colgroup>
      <tbody>
        <tr class="hdr-row-lg">
          <td colspan="3" class="hdr-label border-top-med border-left-med">Abrechnung Auslagen für Kirchengemeinde:</td>
          <td colspan="2" class="hdr-val-center border-top-med border-right-med">${escapeHtml(doc.parishName)}</td>
        </tr>
        <tr class="hdr-row-lg">
          <td colspan="2" class="hdr-label border-left-med">Empfänger/in:</td>
          <td colspan="3" class="hdr-val-center border-right-med">${escapeHtml(doc.recipientName)}</td>
        </tr>
        <tr class="hdr-row-lg">
          <td colspan="2" class="hdr-label border-left-med">Anschrift:</td>
          <td colspan="3" class="hdr-val-center border-right-med">${escapeHtml(doc.recipientAddress)}</td>
        </tr>
        <tr class="hdr-row-lg">
          <td colspan="2" class="hdr-label border-left-med border-bottom-med">Kontoverbindung:</td>
          <td colspan="3" class="hdr-val-bank border-right-med border-bottom-med">${escapeHtml(doc.bankDetails)}</td>
        </tr>
        <tr class="spacer-row">
          <td colspan="5"></td>
        </tr>
      </tbody>
    </table>`
    : doc.projectTitle
      ? `
    <div class="compact-title">
      <span>Gesamtabrechnung: ${escapeHtml(doc.projectTitle)}${doc.year ? ` (${escapeHtml(doc.year)})` : ''}</span>
    </div>`
      : '';

  const footerSection = isDetailed
    ? `
    <table class="footer-table">
      <colgroup>
        <col style="width: 10.4%;" />
        <col style="width: 8.3%;" />
        <col style="width: 43.5%;" />
        <col style="width: 10.1%;" />
        <col style="width: 27.7%;" />
      </colgroup>
      <tbody>
        <tr class="spacer-sm">
          <td colspan="5"></td>
        </tr>
        <tr>
          <td class="ftr-label">Ort, Datum:</td>
          <td colspan="2" class="ftr-date">${escapeHtml(`${doc.city}, ${doc.exportDateGerman}`)}</td>
          <td></td>
          <td></td>
        </tr>
        <tr>
          <td colspan="2" class="ftr-label">für die Richtigkeit:</td>
          <td></td>
          <td></td>
          <td></td>
        </tr>
        <tr>
          <td colspan="2" class="sig-box">
            ${
              doc.signatureDataUrl
                ? `<img src="${doc.signatureDataUrl}" alt="Unterschrift" class="sig-img" />`
                : '&nbsp;'
            }
          </td>
          <td></td>
          <td></td>
          <td></td>
        </tr>
        <tr>
          <td class="ftr-label">Unterschrift</td>
          <td colspan="4"></td>
        </tr>
      </tbody>
    </table>`
    : '';

  return `<!doctype html>
<html lang="de">
<head>
  <meta charset="UTF-8" />
  <style>
    @page {
      size: A4 landscape;
      margin: 12mm 14mm;
    }
    * {
      box-sizing: border-box;
    }
    body {
      margin: 0;
      padding: 0;
      font-family: Calibri, "Segoe UI", Arial, sans-serif;
      color: #000000;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }
    td, th {
      overflow: hidden;
      text-overflow: ellipsis;
      vertical-align: middle;
    }
    .compact-title {
      font-size: 13pt;
      font-weight: 700;
      margin-bottom: 6pt;
    }
    .header-table td {
      border: 0.75pt solid #000000;
      padding: 3pt 6pt;
    }
    .hdr-row-lg td {
      font-size: 16pt;
      line-height: 1.2;
      height: 24pt;
    }
    .hdr-label {
      text-align: left;
      white-space: nowrap;
    }
    .hdr-val-center {
      text-align: center;
    }
    .hdr-val-bank {
      text-align: center;
      font-size: 13pt;
    }
    .border-top-med { border-top: 1.6pt solid #000000 !important; }
    .border-bottom-med { border-bottom: 1.6pt solid #000000 !important; }
    .border-left-med { border-left: 1.6pt solid #000000 !important; }
    .border-right-med { border-right: 1.6pt solid #000000 !important; }
    .spacer-row td {
      border-left: none !important;
      border-right: none !important;
      border-top: 1.6pt solid #000000 !important;
      border-bottom: 0.75pt solid #000000 !important;
      height: 14pt;
      padding: 0;
    }
    .items-table thead {
      display: table-header-group;
    }
    .items-table th {
      border: 0.75pt solid #000000;
      font-size: 10.5pt;
      font-weight: 700;
      padding: 3pt 5pt;
      text-align: left;
      background: #ffffff;
    }
    .items-table td {
      border: 0.75pt solid #000000;
      font-size: 10pt;
      padding: 2.5pt 5pt;
      height: 15pt;
    }
    .col-date { text-align: left; white-space: nowrap; }
    .col-idx { text-align: center; }
    .col-purpose { text-align: left; word-wrap: break-word; }
    .col-amount { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .col-cc { text-align: left; white-space: nowrap; }
    .sum-row td {
      border: 0.75pt solid #000000;
      height: 19pt;
      font-size: 13pt;
      font-weight: 700;
      padding: 3pt 5pt;
    }
    .sum-amount {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .footer-table {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .footer-table td {
      border: 0.75pt solid #000000;
      padding: 2.5pt 5pt;
      font-size: 10.5pt;
      height: 15pt;
    }
    .spacer-sm td {
      height: 12pt;
    }
    .ftr-date {
      text-align: center;
    }
    .sig-box {
      height: 44pt !important;
      text-align: center;
      vertical-align: middle;
    }
    .sig-img {
      max-height: 38pt;
      max-width: 145pt;
      object-fit: contain;
    }
  </style>
</head>
<body>
  ${headerSection}

  <table class="items-table">
    <colgroup>
      <col style="width: 10.4%;" />
      <col style="width: 8.3%;" />
      <col style="width: 43.5%;" />
      <col style="width: 10.1%;" />
      <col style="width: 27.7%;" />
    </colgroup>
    <thead>
      <tr>
        <th>Belegdatum</th>
        <th style="text-align: center;">lfd.Nr.</th>
        <th>Zweck</th>
        <th>Ausgabe</th>
        <th>Kontierung</th>
      </tr>
    </thead>
    <tbody>
      ${rowHtml}
      ${fillerRows}
      <tr class="sum-row">
        <td>Summe</td>
        <td></td>
        <td></td>
        <td class="sum-amount">${formatEuroCell(doc.totalAmount)}</td>
        <td></td>
      </tr>
    </tbody>
  </table>

  ${footerSection}
</body>
</html>`;
}
