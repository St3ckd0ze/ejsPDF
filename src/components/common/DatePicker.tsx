import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';
import clsx from 'clsx';
import {
  buildCalendarMonthGrid,
  formatGermanDate,
  GERMAN_MONTH_NAMES,
  GERMAN_WEEKDAYS_SHORT,
  getDaysInMonth,
  getTodayParts,
  isValidCalendarDate,
  parseDateString,
} from '../../utils/dateUtils';

interface DatePickerProps {
  value: string;
  onChange: (nextValue: string) => void;
  size?: 'sm' | 'md';
  id?: string;
  ariaLabel?: string;
}

const POPOVER_WIDTH = 288;
const POPOVER_ESTIMATED_HEIGHT = 336;

export function DatePicker({
  value,
  onChange,
  size = 'md',
  id,
  ariaLabel = 'Datum',
}: DatePickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const dayRef = useRef<HTMLInputElement>(null);
  const monthRef = useRef<HTMLInputElement>(null);
  const yearRef = useRef<HTMLInputElement>(null);

  const parsedValue = useMemo(() => parseDateString(value), [value]);

  const [dayText, setDayText] = useState(() =>
    parsedValue ? String(parsedValue.day).padStart(2, '0') : '',
  );
  const [monthText, setMonthText] = useState(() =>
    parsedValue ? String(parsedValue.month).padStart(2, '0') : '',
  );
  const [yearText, setYearText] = useState(() =>
    parsedValue ? String(parsedValue.year).padStart(4, '0') : '',
  );

  const lastEmittedRef = useRef<string | null>(null);

  // Externen Wert mit den Segmenten synchronisieren (z. B. Belegwechsel oder KI-Scan)
  useEffect(() => {
    if (lastEmittedRef.current === value) {
      lastEmittedRef.current = null;
      return;
    }
    const parsed = parseDateString(value);
    if (parsed) {
      setDayText(String(parsed.day).padStart(2, '0'));
      setMonthText(String(parsed.month).padStart(2, '0'));
      setYearText(String(parsed.year).padStart(4, '0'));
    } else if (!value.trim()) {
      setDayText('');
      setMonthText('');
      setYearText('');
    }
  }, [value]);

  const today = useMemo(() => getTodayParts(), []);
  const [isOpen, setIsOpen] = useState(false);
  const [viewYear, setViewYear] = useState(() => parsedValue?.year ?? today.year);
  const [viewMonth, setViewMonth] = useState(() => parsedValue?.month ?? today.month);
  const [popoverCoords, setPopoverCoords] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });

  const updatePopoverPosition = useCallback(() => {
    const anchor = containerRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openAbove = spaceBelow < POPOVER_ESTIMATED_HEIGHT && rect.top > POPOVER_ESTIMATED_HEIGHT;
    const top = openAbove
      ? Math.max(8, rect.top - POPOVER_ESTIMATED_HEIGHT - 6)
      : Math.min(window.innerHeight - POPOVER_ESTIMATED_HEIGHT - 8, rect.bottom + 6);
    const maxLeft = Math.max(8, window.innerWidth - POPOVER_WIDTH - 8);
    const left = Math.max(8, Math.min(rect.left, maxLeft));
    setPopoverCoords({ top, left });
  }, []);

  useLayoutEffect(() => {
    if (!isOpen) return;
    updatePopoverPosition();
  }, [isOpen, updatePopoverPosition]);

  useEffect(() => {
    if (!isOpen) return;

    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (containerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setIsOpen(false);
    };

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    const handleViewportChange = (event: Event) => {
      if (event.target instanceof Node && popoverRef.current?.contains(event.target)) {
        return;
      }
      updatePopoverPosition();
    };

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);

    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [isOpen, updatePopoverPosition]);

  const emitValue = (next: string) => {
    if (next === value) return;
    lastEmittedRef.current = next;
    onChange(next);
  };

  const tryCommitSegments = (nextD: string, nextM: string, nextY: string) => {
    if (!nextD && !nextM && !nextY) {
      emitValue('');
      return;
    }

    if (nextD.length === 2 && nextM.length === 2 && nextY.length === 4) {
      const d = Number(nextD);
      const m = Number(nextM);
      const y = Number(nextY);
      if (isValidCalendarDate(d, m, y)) {
        const formatted = formatGermanDate(d, m, y);
        emitValue(formatted);
        setViewYear(y);
        setViewMonth(m);
      }
    }
  };

  const handleContainerBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    const nextFocus = e.relatedTarget as Node | null;
    if (containerRef.current?.contains(nextFocus) || popoverRef.current?.contains(nextFocus)) {
      return;
    }

    if (!dayText && !monthText && !yearText) {
      emitValue('');
      return;
    }

    if (dayText && monthText && yearText.length === 4) {
      const d = Number(dayText);
      const m = Number(monthText);
      const y = Number(yearText);
      if (isValidCalendarDate(d, m, y)) {
        const paddedD = String(d).padStart(2, '0');
        const paddedM = String(m).padStart(2, '0');
        setDayText(paddedD);
        setMonthText(paddedM);
        emitValue(formatGermanDate(d, m, y));
        return;
      }
    }

    // Unvollständige oder ungültige Teil-Eingabe sauber auf den letzten gültigen Wert zurücksetzen
    const fallback = parseDateString(value);
    if (fallback) {
      setDayText(String(fallback.day).padStart(2, '0'));
      setMonthText(String(fallback.month).padStart(2, '0'));
      setYearText(String(fallback.year).padStart(4, '0'));
    } else {
      setDayText('');
      setMonthText('');
      setYearText('');
    }
  };

  const handleDayChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 2);
    setDayText(digits);
    tryCommitSegments(digits, monthText, yearText);
    if (digits.length === 2) {
      monthRef.current?.focus();
      monthRef.current?.select();
    }
  };

  const handleMonthChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 2);
    setMonthText(digits);
    tryCommitSegments(dayText, digits, yearText);
    if (digits.length === 2) {
      yearRef.current?.focus();
      yearRef.current?.select();
    }
  };

  const handleYearChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 4);
    setYearText(digits);
    tryCommitSegments(dayText, monthText, digits);
  };

  const stepSegment = (segment: 'day' | 'month' | 'year', delta: 1 | -1) => {
    const currentNow = getTodayParts();
    if (segment === 'year') {
      const baseYear = yearText.length === 4 ? Number(yearText) : currentNow.year;
      const nextYear = Math.max(1900, Math.min(2100, baseYear + delta));
      const nextY = String(nextYear).padStart(4, '0');
      setYearText(nextY);
      tryCommitSegments(dayText, monthText, nextY);
      return;
    }

    if (segment === 'month') {
      const baseMonth = monthText ? Number(monthText) : currentNow.month;
      let nextMonth = baseMonth + delta;
      if (nextMonth > 12) nextMonth = 1;
      if (nextMonth < 1) nextMonth = 12;
      const nextM = String(nextMonth).padStart(2, '0');
      setMonthText(nextM);
      tryCommitSegments(dayText, nextM, yearText);
      return;
    }

    const refYear = yearText.length === 4 ? Number(yearText) : currentNow.year;
    const refMonth = monthText ? Math.min(12, Math.max(1, Number(monthText))) : currentNow.month;
    const maxDay = getDaysInMonth(refYear, refMonth);
    const baseDay = dayText ? Number(dayText) : currentNow.day;
    let nextDay = baseDay + delta;
    if (nextDay > maxDay) nextDay = 1;
    if (nextDay < 1) nextDay = maxDay;
    const nextD = String(nextDay).padStart(2, '0');
    setDayText(nextD);
    tryCommitSegments(nextD, monthText, yearText);
  };

  const handleSegmentKeyDown = (
    segment: 'day' | 'month' | 'year',
    e: KeyboardEvent<HTMLInputElement>,
  ) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      stepSegment(segment, 1);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      stepSegment(segment, -1);
      return;
    }

    if (e.key === '.' || e.key === '/' || e.key === '-') {
      e.preventDefault();
      if (segment === 'day') {
        const paddedD = dayText.length === 1 && Number(dayText) >= 1 ? dayText.padStart(2, '0') : dayText;
        if (paddedD !== dayText) {
          setDayText(paddedD);
          tryCommitSegments(paddedD, monthText, yearText);
        }
        monthRef.current?.focus();
        monthRef.current?.select();
      } else if (segment === 'month') {
        const paddedM = monthText.length === 1 && Number(monthText) >= 1 ? monthText.padStart(2, '0') : monthText;
        if (paddedM !== monthText) {
          setMonthText(paddedM);
          tryCommitSegments(dayText, paddedM, yearText);
        }
        yearRef.current?.focus();
        yearRef.current?.select();
      }
      return;
    }

    const inputEl = e.currentTarget;
    const selStart = inputEl.selectionStart ?? 0;
    const selEnd = inputEl.selectionEnd ?? 0;

    if (e.key === 'ArrowRight' && selStart === inputEl.value.length && selEnd === inputEl.value.length) {
      e.preventDefault();
      if (segment === 'day') {
        monthRef.current?.focus();
        monthRef.current?.select();
      } else if (segment === 'month') {
        yearRef.current?.focus();
        yearRef.current?.select();
      }
      return;
    }

    if (e.key === 'ArrowLeft' && selStart === 0 && selEnd === 0) {
      e.preventDefault();
      if (segment === 'year') {
        monthRef.current?.focus();
        monthRef.current?.select();
      } else if (segment === 'month') {
        dayRef.current?.focus();
        dayRef.current?.select();
      }
      return;
    }

    if (e.key === 'Backspace' && inputEl.value.length === 0) {
      if (segment === 'year') {
        e.preventDefault();
        monthRef.current?.focus();
        monthRef.current?.select();
      } else if (segment === 'month') {
        e.preventDefault();
        dayRef.current?.focus();
        dayRef.current?.select();
      }
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    const parsed = parseDateString(pasted);
    if (!parsed) return;
    e.preventDefault();
    const formatted = formatGermanDate(parsed.day, parsed.month, parsed.year);
    setDayText(String(parsed.day).padStart(2, '0'));
    setMonthText(String(parsed.month).padStart(2, '0'));
    setYearText(String(parsed.year).padStart(4, '0'));
    setViewYear(parsed.year);
    setViewMonth(parsed.month);
    emitValue(formatted);
  };

  const handleToggleCalendar = () => {
    if (!isOpen) {
      const currentToday = getTodayParts();
      const parsed = parseDateString(value);
      setViewYear(parsed?.year ?? currentToday.year);
      setViewMonth(parsed?.month ?? currentToday.month);
    }
    setIsOpen((prev) => !prev);
  };

  const handleSelectDateParts = (day: number, month: number, year: number) => {
    const formatted = formatGermanDate(day, month, year);
    setDayText(String(day).padStart(2, '0'));
    setMonthText(String(month).padStart(2, '0'));
    setYearText(String(year).padStart(4, '0'));
    setViewYear(year);
    setViewMonth(month);
    emitValue(formatted);
    setIsOpen(false);
  };

  const handleClear = () => {
    setDayText('');
    setMonthText('');
    setYearText('');
    emitValue('');
    setIsOpen(false);
  };

  const handleShiftMonth = (delta: -1 | 1) => {
    let nextMonth = viewMonth + delta;
    let nextYear = viewYear;
    if (nextMonth < 1) {
      nextMonth = 12;
      nextYear -= 1;
    } else if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
    setViewMonth(nextMonth);
    setViewYear(nextYear);
  };

  const yearOptions = useMemo(() => {
    const currentNow = getTodayParts();
    const minY = Math.min(currentNow.year - 10, viewYear);
    const maxY = Math.max(currentNow.year + 5, viewYear);
    const list: number[] = [];
    for (let y = minY; y <= maxY; y += 1) {
      list.push(y);
    }
    return list;
  }, [viewYear]);

  const calendarCells = useMemo(
    () => buildCalendarMonthGrid(viewYear, viewMonth, parsedValue, getTodayParts()),
    [viewYear, viewMonth, parsedValue],
  );

  const hasAnyDigits = Boolean(dayText || monthText || yearText);
  const isSm = size === 'sm';

  return (
    <div
      ref={containerRef}
      onBlur={handleContainerBlur}
      role="group"
      aria-label={ariaLabel}
      className={clsx(
        'flex w-full items-center justify-between border border-slate-200 bg-slate-50 text-slate-900 transition-colors focus-within:border-brand-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-brand-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus-within:bg-slate-900',
        isSm ? 'rounded-lg px-2 py-1 text-xs' : 'rounded-xl px-3 py-1.5 text-sm',
      )}
    >
      {/* Segmentierte TT.MM.JJJJ-Eingabe */}
      <div className="flex min-w-0 items-center font-mono tabular-nums">
        <input
          ref={dayRef}
          id={id}
          type="text"
          inputMode="numeric"
          maxLength={2}
          value={dayText}
          onChange={(e) => handleDayChange(e.target.value)}
          onKeyDown={(e) => handleSegmentKeyDown('day', e)}
          onPaste={handlePaste}
          onFocus={(e) => e.target.select()}
          placeholder="TT"
          aria-label={`${ariaLabel} Tag`}
          className={clsx(
            'bg-transparent text-center font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white dark:placeholder:text-slate-500',
            isSm ? 'w-[1.6rem]' : 'w-[1.85rem]',
          )}
        />
        <span className="select-none text-slate-400 dark:text-slate-500">.</span>
        <input
          ref={monthRef}
          type="text"
          inputMode="numeric"
          maxLength={2}
          value={monthText}
          onChange={(e) => handleMonthChange(e.target.value)}
          onKeyDown={(e) => handleSegmentKeyDown('month', e)}
          onPaste={handlePaste}
          onFocus={(e) => e.target.select()}
          placeholder="MM"
          aria-label={`${ariaLabel} Monat`}
          className={clsx(
            'bg-transparent text-center font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white dark:placeholder:text-slate-500',
            isSm ? 'w-[1.75rem]' : 'w-[2rem]',
          )}
        />
        <span className="select-none text-slate-400 dark:text-slate-500">.</span>
        <input
          ref={yearRef}
          type="text"
          inputMode="numeric"
          maxLength={4}
          value={yearText}
          onChange={(e) => handleYearChange(e.target.value)}
          onKeyDown={(e) => handleSegmentKeyDown('year', e)}
          onPaste={handlePaste}
          onFocus={(e) => e.target.select()}
          placeholder="JJJJ"
          aria-label={`${ariaLabel} Jahr`}
          className={clsx(
            'bg-transparent text-center font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white dark:placeholder:text-slate-500',
            isSm ? 'w-[2.6rem]' : 'w-[3rem]',
          )}
        />
      </div>

      {/* Aktions-Buttons: Leeren + Kalender öffnen */}
      <div className="ml-1 flex shrink-0 items-center gap-0.5">
        {hasAnyDigits && (
          <button
            type="button"
            onClick={handleClear}
            title="Datum leeren"
            aria-label="Datum leeren"
            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-200/80 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
          >
            <X className={isSm ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
          </button>
        )}
        <button
          type="button"
          onClick={handleToggleCalendar}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          title="Kalender öffnen"
          aria-label="Kalender öffnen"
          className={clsx(
            'rounded-md transition-colors',
            isSm ? 'p-1' : 'p-1.5',
            isOpen
              ? 'bg-brand-100 text-brand-700 dark:bg-brand-900/60 dark:text-brand-200'
              : 'text-slate-500 hover:bg-slate-200/80 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100',
          )}
        >
          <Calendar className={isSm ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
        </button>
      </div>

      {/* Modernes Kalender-Popover */}
      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={`${ariaLabel} auswählen`}
            style={{ top: `${popoverCoords.top}px`, left: `${popoverCoords.left}px`, width: `${POPOVER_WIDTH}px` }}
            className="fixed z-50 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xl ring-1 ring-slate-950/5 dark:border-slate-700 dark:bg-slate-900 dark:ring-white/10"
          >
            {/* Header: Vormonat, Monat-Dropdown, Jahr-Dropdown, Nächster Monat */}
            <div className="mb-3 flex items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={() => handleShiftMonth(-1)}
                title="Vorheriger Monat"
                aria-label="Vorheriger Monat"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <div className="flex min-w-0 flex-1 items-center justify-center gap-1">
                <select
                  value={viewMonth}
                  onChange={(e) => setViewMonth(Number(e.target.value))}
                  aria-label="Monat auswählen"
                  className="min-w-0 flex-1 cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-800 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {GERMAN_MONTH_NAMES.map((name, idx) => (
                    <option key={name} value={idx + 1}>
                      {name}
                    </option>
                  ))}
                </select>

                <select
                  value={viewYear}
                  onChange={(e) => setViewYear(Number(e.target.value))}
                  aria-label="Jahr auswählen"
                  className="w-[4.5rem] cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-800 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => handleShiftMonth(1)}
                title="Nächster Monat"
                aria-label="Nächster Monat"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Wochentage (Mo - So) */}
            <div className="mb-1 grid grid-cols-7 gap-1 text-center">
              {GERMAN_WEEKDAYS_SHORT.map((wd) => (
                <div
                  key={wd}
                  className="py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500"
                >
                  {wd}
                </div>
              ))}
            </div>

            {/* 6x7 Tages-Raster */}
            <div className="grid grid-cols-7 gap-1">
              {calendarCells.map((cell) => (
                <button
                  key={cell.isoKey}
                  type="button"
                  onClick={() => handleSelectDateParts(cell.day, cell.month, cell.year)}
                  aria-label={formatGermanDate(cell.day, cell.month, cell.year)}
                  aria-pressed={cell.isSelected}
                  className={clsx(
                    'flex h-8 w-full items-center justify-center rounded-lg text-xs transition-all',
                    cell.isSelected
                      ? 'bg-brand-600 font-semibold text-white shadow-sm hover:bg-brand-700'
                      : cell.isToday
                        ? 'bg-brand-50 font-semibold text-brand-700 ring-1 ring-brand-500/70 hover:bg-brand-100 dark:bg-brand-950/70 dark:text-brand-200 dark:hover:bg-brand-900'
                        : cell.isCurrentMonth
                          ? 'font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800'
                          : 'font-normal text-slate-400 hover:bg-slate-100/70 dark:text-slate-600 dark:hover:bg-slate-800/60',
                  )}
                >
                  {cell.day}
                </button>
              ))}
            </div>

            {/* Fußzeile: Heute & Leeren */}
            <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  const now = getTodayParts();
                  handleSelectDateParts(now.day, now.month, now.year);
                }}
                className="rounded-lg bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700 transition-colors hover:bg-brand-100 dark:bg-brand-950/60 dark:text-brand-200 dark:hover:bg-brand-900"
              >
                Heute ({formatGermanDate(today.day, today.month, today.year)})
              </button>

              <button
                type="button"
                onClick={handleClear}
                className="rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                Leeren
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
