import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';

export interface SavedWindowState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  isMaximized?: boolean;
}

export interface DisplayRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ResolvedWindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  shouldMaximize: boolean;
  shouldFullscreen: boolean;
}

const MIN_WINDOW_WIDTH = 960;
const MIN_WINDOW_HEIGHT = 640;
const MIN_VISIBLE_OVERLAP_W = 100;
const MIN_VISIBLE_OVERLAP_H = 80;

function isValidNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function rectContainsPoint(rect: DisplayRect, x: number, y: number): boolean {
  return x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;
}

function overlapsDisplay(
  x: number,
  y: number,
  width: number,
  height: number,
  display: DisplayRect,
): boolean {
  const overlapW = Math.min(x + width, display.x + display.width) - Math.max(x, display.x);
  const overlapH = Math.min(y + height, display.y + display.height) - Math.max(y, display.y);
  return overlapW >= MIN_VISIBLE_OVERLAP_W && overlapH >= MIN_VISIBLE_OVERLAP_H;
}

export function resolveInitialWindowBounds(
  saved: SavedWindowState | undefined,
  primaryWorkArea: DisplayRect,
  allWorkAreas: DisplayRect[],
  startFullscreen: boolean,
): ResolvedWindowBounds {
  if (startFullscreen) {
    return {
      x: primaryWorkArea.x,
      y: primaryWorkArea.y,
      width: primaryWorkArea.width,
      height: primaryWorkArea.height,
      shouldMaximize: false,
      shouldFullscreen: true,
    };
  }

  if (
    !saved ||
    !isValidNumber(saved.width) ||
    !isValidNumber(saved.height) ||
    saved.width < MIN_WINDOW_WIDTH ||
    saved.height < MIN_WINDOW_HEIGHT
  ) {
    return {
      x: primaryWorkArea.x,
      y: primaryWorkArea.y,
      width: primaryWorkArea.width,
      height: primaryWorkArea.height,
      shouldMaximize: true,
      shouldFullscreen: false,
    };
  }

  const areas = allWorkAreas.length > 0 ? allWorkAreas : [primaryWorkArea];

  if (saved.isMaximized) {
    const targetArea =
      isValidNumber(saved.x) && isValidNumber(saved.y)
        ? areas.find((area) => rectContainsPoint(area, saved.x!, saved.y!)) ?? primaryWorkArea
        : primaryWorkArea;
    return {
      x: targetArea.x,
      y: targetArea.y,
      width: targetArea.width,
      height: targetArea.height,
      shouldMaximize: true,
      shouldFullscreen: false,
    };
  }

  const hasSavedPos = isValidNumber(saved.x) && isValidNumber(saved.y);
  if (
    hasSavedPos &&
    areas.some((area) => overlapsDisplay(saved.x!, saved.y!, saved.width, saved.height, area))
  ) {
    return {
      x: saved.x!,
      y: saved.y!,
      width: Math.round(saved.width),
      height: Math.round(saved.height),
      shouldMaximize: false,
      shouldFullscreen: false,
    };
  }

  const clampedW = Math.min(Math.round(saved.width), primaryWorkArea.width);
  const clampedH = Math.min(Math.round(saved.height), primaryWorkArea.height);
  return {
    x: primaryWorkArea.x + Math.round((primaryWorkArea.width - clampedW) / 2),
    y: primaryWorkArea.y + Math.round((primaryWorkArea.height - clampedH) / 2),
    width: clampedW,
    height: clampedH,
    shouldMaximize: false,
    shouldFullscreen: false,
  };
}

export function loadWindowStateFromFileSync(filePath: string): SavedWindowState | undefined {
  try {
    const raw = readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<SavedWindowState>;
    if (!isValidNumber(parsed.width) || !isValidNumber(parsed.height)) {
      return undefined;
    }
    return {
      x: isValidNumber(parsed.x) ? Math.round(parsed.x) : undefined,
      y: isValidNumber(parsed.y) ? Math.round(parsed.y) : undefined,
      width: Math.round(parsed.width),
      height: Math.round(parsed.height),
      isMaximized: Boolean(parsed.isMaximized),
    };
  } catch {
    return undefined;
  }
}

export function saveWindowStateToFileSync(filePath: string, state: SavedWindowState): void {
  try {
    mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileSync(filePath, JSON.stringify(state, null, 2), 'utf-8');
  } catch {
    // Fensterstatus-Fehler dürfen das Schließen nie blockieren
  }
}
