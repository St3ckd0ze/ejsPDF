import { BrowserWindow } from 'electron';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { CoverSheetDocument } from '../types';
import { buildCoverSheetHtml } from './coverSheetHtml';

export async function renderCoverSheetPdf(doc: CoverSheetDocument): Promise<Uint8Array> {
  const html = buildCoverSheetHtml(doc);
  const tmpHtmlPath = path.join(
    os.tmpdir(),
    `ejspdf-cover-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 6)}.html`,
  );

  await fs.writeFile(tmpHtmlPath, html, 'utf-8');

  const win = new BrowserWindow({
    show: false,
    width: 1123,
    height: 794,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  try {
    await win.loadFile(tmpHtmlPath);
    const pdfBuffer = await win.webContents.printToPDF({
      landscape: true,
      pageSize: 'A4',
      printBackground: true,
      margins: {
        top: 0.35,
        bottom: 0.35,
        left: 0.35,
        right: 0.35,
      },
    });
    return new Uint8Array(pdfBuffer.buffer, pdfBuffer.byteOffset, pdfBuffer.byteLength);
  } finally {
    if (!win.isDestroyed()) {
      win.destroy();
    }
    try {
      await fs.rm(tmpHtmlPath, { force: true });
    } catch {
      // ignore cleanup errors
    }
  }
}
