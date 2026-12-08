export const GERMAN_MONTH_NAMES = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
] as const;

export const GERMAN_WEEKDAYS_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'] as const;

export interface DateParts {
  day: number;
  month: number;
  year: number;
}

export interface CalendarCell {
  day: number;
  month: number;
  year: number;
  isCurrentMonth: boolean;
  isToday: boolean;
  isSelected: boolean;
  isoKey: string;
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function isValidCalendarDate(day: number, month: number, year: number): boolean {
  if (!Number.isInteger(day) || !Number.isInteger(month) || !Number.isInteger(year)) {
    return false;
  }
  if (year < 1900 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  const maxDay = getDaysInMonth(year, month);
  return day >= 1 && day <= maxDay;
}

export function formatGermanDate(day: number, month: number, year: number): string {
  return `${String(day).padStart(2, '0')}.${String(month).padStart(2, '0')}.${String(year).padStart(4, '0')}`;
}

export function parseDateString(raw: string): DateParts | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const deMatch = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(trimmed);
  if (deMatch) {
    const day = Number(deMatch[1]);
    const month = Number(deMatch[2]);
    const year = Number(deMatch[3]);
    return isValidCalendarDate(day, month, year) ? { day, month, year } : null;
  }

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    return isValidCalendarDate(day, month, year) ? { day, month, year } : null;
  }

  return null;
}

export function getTodayParts(now: Date = new Date()): DateParts {
  return {
    day: now.getDate(),
    month: now.getMonth() + 1,
    year: now.getFullYear(),
  };
}

export function buildCalendarMonthGrid(
  viewYear: number,
  viewMonth: number,
  selected: DateParts | null,
  today: DateParts = getTodayParts(),
): CalendarCell[] {
  const firstJsDay = new Date(viewYear, viewMonth - 1, 1).getDay();
  // Montag = 0, Dienstag = 1, ..., Sonntag = 6
  const leadingDays = (firstJsDay + 6) % 7;

  const prevMonth = viewMonth === 1 ? 12 : viewMonth - 1;
  const prevYear = viewMonth === 1 ? viewYear - 1 : viewYear;
  const prevDaysCount = getDaysInMonth(prevYear, prevMonth);

  const currentDaysCount = getDaysInMonth(viewYear, viewMonth);

  const nextMonth = viewMonth === 12 ? 1 : viewMonth + 1;
  const nextYear = viewMonth === 12 ? viewYear + 1 : viewYear;

  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    let day: number;
    let month: number;
    let year: number;
    let isCurrentMonth: boolean;

    if (i < leadingDays) {
      day = prevDaysCount - leadingDays + 1 + i;
      month = prevMonth;
      year = prevYear;
      isCurrentMonth = false;
    } else if (i < leadingDays + currentDaysCount) {
      day = i - leadingDays + 1;
      month = viewMonth;
      year = viewYear;
      isCurrentMonth = true;
    } else {
      day = i - leadingDays - currentDaysCount + 1;
      month = nextMonth;
      year = nextYear;
      isCurrentMonth = false;
    }

    const isToday = day === today.day && month === today.month && year === today.year;
    const isSelected = Boolean(
      selected && day === selected.day && month === selected.month && year === selected.year,
    );

    cells.push({
      day,
      month,
      year,
      isCurrentMonth,
      isToday,
      isSelected,
      isoKey: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    });
  }

  return cells;
}
