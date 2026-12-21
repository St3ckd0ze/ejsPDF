import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  loadWindowStateFromFileSync,
  resolveInitialWindowBounds,
  saveWindowStateToFileSync,
  type DisplayRect,
} from '../windowStateHelpers';

const PRIMARY: DisplayRect = { x: 0, y: 25, width: 1512, height: 957 };
const SECONDARY: DisplayRect = { x: 1512, y: 0, width: 1920, height: 1080 };

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe('windowStateHelpers', () => {
  it('füllt beim Erststart (ohne gespeicherte Größe) den nutzbaren Bildschirm ohne Vollbild', () => {
    expect(resolveInitialWindowBounds(undefined, PRIMARY, [PRIMARY], false)).toEqual({
      x: PRIMARY.x,
      y: PRIMARY.y,
      width: PRIMARY.width,
      height: PRIMARY.height,
      shouldMaximize: true,
      shouldFullscreen: false,
    });

    expect(
      resolveInitialWindowBounds({ width: 400, height: 300 }, PRIMARY, [PRIMARY], false),
    ).toEqual({
      x: PRIMARY.x,
      y: PRIMARY.y,
      width: PRIMARY.width,
      height: PRIMARY.height,
      shouldMaximize: true,
      shouldFullscreen: false,
    });
  });

  it('stellt eine gespeicherte benutzerdefinierte Größe & Position exakt wieder her', () => {
    const saved = { x: 120, y: 80, width: 1280, height: 820, isMaximized: false };
    expect(resolveInitialWindowBounds(saved, PRIMARY, [PRIMARY, SECONDARY], false)).toEqual({
      x: 120,
      y: 80,
      width: 1280,
      height: 820,
      shouldMaximize: false,
      shouldFullscreen: false,
    });
  });

  it('stellt einen maximierten Zustand auf dem passenden Monitor wieder her', () => {
    const saved = { x: 1600, y: 100, width: 1200, height: 800, isMaximized: true };
    expect(resolveInitialWindowBounds(saved, PRIMARY, [PRIMARY, SECONDARY], false)).toEqual({
      x: SECONDARY.x,
      y: SECONDARY.y,
      width: SECONDARY.width,
      height: SECONDARY.height,
      shouldMaximize: true,
      shouldFullscreen: false,
    });
  });

  it('zentriert und klemmt Fenster sauber, wenn ein abgesteckter Monitor nicht mehr existiert', () => {
    const saved = { x: 2200, y: 100, width: 1800, height: 1000, isMaximized: false };
    expect(resolveInitialWindowBounds(saved, PRIMARY, [PRIMARY], false)).toEqual({
      x: 0,
      y: 25,
      width: PRIMARY.width,
      height: PRIMARY.height,
      shouldMaximize: false,
      shouldFullscreen: false,
    });
  });

  it('ignoriert gespeicherte Größe bei startFullscreen === true', () => {
    const saved = { x: 120, y: 80, width: 1280, height: 820, isMaximized: false };
    expect(resolveInitialWindowBounds(saved, PRIMARY, [PRIMARY], true)).toEqual({
      x: PRIMARY.x,
      y: PRIMARY.y,
      width: PRIMARY.width,
      height: PRIMARY.height,
      shouldMaximize: false,
      shouldFullscreen: true,
    });
  });

  it('speichert und lädt den Fensterstatus synchron aus JSON', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ejspdf-winstate-'));
    tempDirs.push(dir);
    const filePath = path.join(dir, 'ejspdf-window-state.json');

    expect(loadWindowStateFromFileSync(filePath)).toBeUndefined();
    const state = { x: 40, y: 60, width: 1400, height: 860, isMaximized: false };
    saveWindowStateToFileSync(filePath, state);
    expect(loadWindowStateFromFileSync(filePath)).toEqual(state);
  });
});
