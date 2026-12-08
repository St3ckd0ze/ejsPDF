import { describe, expect, it } from 'vitest';
import {
  buildCalendarMonthGrid,
  formatGermanDate,
  getDaysInMonth,
  isValidCalendarDate,
  parseDateString,
} from '../dateUtils';

describe('dateUtils', () => {
  it('prüft Schaltjahre und gültige Kalendertage korrekt', () => {
    expect(getDaysInMonth(2024, 2)).toBe(29);
    expect(getDaysInMonth(2026, 2)).toBe(28);
    expect(isValidCalendarDate(29, 2, 2024)).toBe(true);
    expect(isValidCalendarDate(29, 2, 2026)).toBe(false);
    expect(isValidCalendarDate(31, 4, 2026)).toBe(false);
  });

  it('parst deutsche und ISO-Datumsstrings und formatiert zweistellig', () => {
    expect(parseDateString('4.12.2026')).toEqual({ day: 4, month: 12, year: 2026 });
    expect(parseDateString('2026-12-04')).toEqual({ day: 4, month: 12, year: 2026 });
    expect(parseDateString('31.02.2026')).toBeNull();
    expect(parseDateString('')).toBeNull();
    expect(formatGermanDate(4, 12, 2026)).toBe('04.12.2026');
  });

  it('baut ein 6x7-Kalenderraster mit Montag als Wochenanfang sowie Heute-/Auswahl-Status', () => {
    // Dezember 2026 startet an einem Dienstag (2026-12-01), daher liegt 30.11.2026 (Montag) auf Index 0
    const grid = buildCalendarMonthGrid(
      2026,
      12,
      { day: 15, month: 12, year: 2026 },
      { day: 4, month: 12, year: 2026 },
    );

    expect(grid).toHaveLength(42);
    expect(grid[0]).toMatchObject({ day: 30, month: 11, year: 2026, isCurrentMonth: false });
    expect(grid[1]).toMatchObject({ day: 1, month: 12, year: 2026, isCurrentMonth: true });
    expect(grid[4]).toMatchObject({ day: 4, month: 12, year: 2026, isToday: true, isSelected: false });
    expect(grid[15]).toMatchObject({
      day: 15,
      month: 12,
      year: 2026,
      isToday: false,
      isSelected: true,
    });
  });
});
