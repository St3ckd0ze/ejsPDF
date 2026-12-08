import { describe, expect, it } from 'vitest';
import { parseGermanReceiptTextLocally } from '../localReceiptParser';

describe('localReceiptParser', () => {
  it('erkennt Gesamtbetrag, Endbetrag und Rechnungsdatum aus mehrseitiger METRO-Rechnung ohne Zwischensummen', () => {
    const sampleMetro = [
      '--- Seite 1 von 4 ---',
      'METRO Deutschland GmbH',
      'Rechnungsdatum: 15.10.2026',
      'Zwischensumme Seite 1   120,00 EUR',
      '--- Seite 3 von 4 ---',
      'Summe Netto            590,00 EUR',
      'MwSt 7%                 41,30 EUR',
      'MwSt 19%                37,49 EUR',
      'Gesamtbetrag EUR       668,79',
      'Gegeben Bar            700,00 EUR',
      'Rückgeld                31,21 EUR',
    ].join('\n');

    const res = parseGermanReceiptTextLocally(sampleMetro, 'metro_herbst.pdf');
    expect(res.amount).toBe(668.79);
    expect(res.receiptDate).toBe('15.10.2026');
    expect(res.purpose).toContain('METRO');
  });

  it('liest Beträge auch wenn Zahl erst in der Folgezeile steht und nutzt zweistellige Jahreszahlen', () => {
    const sampleBon = [
      'ALDI SÜD',
      'Datum 04.12.26',
      'Zu zahlen EUR',
      '42,50',
      'EC-Cash',
    ].join('\n');

    const res = parseGermanReceiptTextLocally(sampleBon, 'aldi_einkauf.pdf');
    expect(res.amount).toBe(42.5);
    expect(res.receiptDate).toBe('04.12.2026');
    expect(res.purpose).toContain('ALDI');
  });
});
