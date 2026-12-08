import { describe, expect, it } from 'vitest';
import { formatEuro, formatIsoDateToGerman, parseGermanAmount } from '../currency';

describe('currency & date utils', () => {
  it('parst deutsche und englische Beträge zuverlässig', () => {
    expect(parseGermanAmount('48,90')).toBe(48.9);
    expect(parseGermanAmount('1.712,96 €')).toBe(1712.96);
    expect(parseGermanAmount('42.51')).toBe(42.51);
    expect(parseGermanAmount('')).toBeNull();
    expect(parseGermanAmount('abc')).toBeNull();
  });

  it('formatiert Euro-Beträge und ISO-Daten deutsch', () => {
    expect(formatEuro(null)).toBe('–');
    expect(formatEuro(12.5)).toContain('12,50');
    expect(formatIsoDateToGerman('2026-10-16')).toBe('16.10.2026');
    expect(formatIsoDateToGerman('16.10.2026')).toBe('16.10.2026');
  });
});
