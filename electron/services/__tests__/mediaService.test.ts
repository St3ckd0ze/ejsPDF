import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearMediaCache,
  detectOutputMime,
  isHeicFile,
  loadMediaFile,
} from '../mediaService';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ejspdf-media-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  clearMediaCache();
  await Promise.all(
    tempDirs.splice(0, tempDirs.length).map((d) => fs.rm(d, { recursive: true, force: true })),
  );
});

describe('mediaService', () => {
  it('erkennt Dateitypen und Ziel-MIME-Typen korrekt', () => {
    expect(isHeicFile('foto.HEIC')).toBe(true);
    expect(isHeicFile('foto.jpg')).toBe(false);
    expect(detectOutputMime('rechnung.pdf')).toBe('application/pdf');
    expect(detectOutputMime('unterschrift.PNG')).toBe('image/png');
    expect(detectOutputMime('bon.jpeg')).toBe('image/jpeg');
  });

  it('konvertiert HEIC über den Converter im Speicher und nutzt den Cache', async () => {
    const dir = await makeTempDir();
    const heicPath = path.join(dir, 'IMG_1234.HEIC');
    await fs.writeFile(heicPath, Buffer.from('fake-heic-payload'));

    const converter = vi.fn(async () => Buffer.from('converted-jpeg-bytes'));

    const first = await loadMediaFile(heicPath, converter);
    expect(first.convertedFromHeic).toBe(true);
    expect(first.mimeType).toBe('image/jpeg');
    expect(Buffer.from(first.bytes).toString()).toBe('converted-jpeg-bytes');
    expect(converter).toHaveBeenCalledTimes(1);

    // Zweiter Aufruf bei unveränderter Datei kommt aus dem Cache
    const second = await loadMediaFile(heicPath, converter);
    expect(second.convertedFromHeic).toBe(true);
    expect(converter).toHaveBeenCalledTimes(1);
  });

  it('lädt normale PDFs und PNGs direkt ohne Konvertierung', async () => {
    const dir = await makeTempDir();
    const pdfPath = path.join(dir, 'beleg.pdf');
    await fs.writeFile(pdfPath, Buffer.from('%PDF-1.4'));

    const res = await loadMediaFile(pdfPath);
    expect(res.convertedFromHeic).toBe(false);
    expect(res.mimeType).toBe('application/pdf');
    expect(Buffer.from(res.bytes).toString()).toBe('%PDF-1.4');
  });

  it('findet umbenannte Belege (mit/ohne erledigt_-Präfix) per Fallback, damit Vorschauen nach Export nicht abbrechen', async () => {
    const dir = await makeTempDir();
    const renamedPath = path.join(dir, 'erledigt_2026-12-17_kassenbon.pdf');
    await fs.writeFile(renamedPath, Buffer.from('%PDF-1.4-RENAMED'));

    // Anfrage über alten Namen ohne erledigt_-Präfix findet den umbenannten Beleg
    const loadedByOld = await loadMediaFile(path.join(dir, 'kassenbon.pdf'));
    expect(loadedByOld.filePath).toBe(path.resolve(renamedPath));
    expect(Buffer.from(loadedByOld.bytes).toString()).toBe('%PDF-1.4-RENAMED');

    // Umgekehrt nach Undo: Datei liegt wieder ohne erledigt_-Präfix vor
    const origPath = path.join(dir, 'kassenbon.pdf');
    await fs.rename(renamedPath, origPath);
    const loadedByPrefixed = await loadMediaFile(renamedPath);
    expect(loadedByPrefixed.filePath).toBe(path.resolve(origPath));
    expect(Buffer.from(loadedByPrefixed.bytes).toString()).toBe('%PDF-1.4-RENAMED');
  });
});
