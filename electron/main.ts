import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

interface ScanOptions {
  recursive: boolean;
  includeImages: boolean;
}

interface ScannedFileEntry {
  filePath: string;
  fileName: string;
  relativePath: string;
  rootFolder: string;
  extension: string;
  fileType: 'pdf' | 'image';
  sizeBytes: number;
  mtimeMs: number;
  birthtimeMs: number;
}

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png']);

function classifyExtension(ext: string, includeImages: boolean): 'pdf' | 'image' | null {
  const lower = ext.toLowerCase();
  if (lower === '.pdf') return 'pdf';
  if (includeImages && IMAGE_EXTENSIONS.has(lower)) return 'image';
  return null;
}

async function collectFromDirectory(
  currentDir: string,
  rootFolder: string,
  options: ScanOptions,
  results: ScannedFileEntry[],
  seenPaths: Set<string>,
): Promise<void> {
  let entries;
  try {
    entries = await fs.readdir(currentDir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (entry.name.startsWith('.')) {
      continue;
    }

    const fullPath = path.join(currentDir, entry.name);

    if (entry.isDirectory()) {
      if (options.recursive) {
        await collectFromDirectory(fullPath, rootFolder, options, results, seenPaths);
      }
      continue;
    }

    if (!entry.isFile()) {
      continue;
    }

    const ext = path.extname(entry.name);
    const fileType = classifyExtension(ext, options.includeImages);
    if (!fileType) {
      continue;
    }

    const normalized = path.resolve(fullPath);
    if (seenPaths.has(normalized)) {
      continue;
    }

    try {
      const stat = await fs.stat(normalized);
      seenPaths.add(normalized);
      results.push({
        filePath: normalized,
        fileName: entry.name,
        relativePath: path.relative(rootFolder, normalized) || entry.name,
        rootFolder,
        extension: ext.toLowerCase(),
        fileType,
        sizeBytes: stat.size,
        mtimeMs: stat.mtimeMs,
        birthtimeMs: stat.birthtimeMs,
      });
    } catch {
      // Unlesbare Datei still überspringen
    }
  }
}

async function scanPaths(inputPaths: string[], options: ScanOptions): Promise<ScannedFileEntry[]> {
  const results: ScannedFileEntry[] = [];
  const seenPaths = new Set<string>();

  for (const rawPath of inputPaths) {
    if (!rawPath) continue;
    const resolved = path.resolve(rawPath);

    let stat;
    try {
      stat = await fs.stat(resolved);
    } catch {
      continue;
    }

    if (stat.isDirectory()) {
      await collectFromDirectory(resolved, resolved, options, results, seenPaths);
    } else if (stat.isFile()) {
      const ext = path.extname(resolved);
      const fileType = classifyExtension(ext, options.includeImages);
      if (!fileType || seenPaths.has(resolved)) {
        continue;
      }
      seenPaths.add(resolved);
      results.push({
        filePath: resolved,
        fileName: path.basename(resolved),
        relativePath: path.basename(resolved),
        rootFolder: path.dirname(resolved),
        extension: ext.toLowerCase(),
        fileType,
        sizeBytes: stat.size,
        mtimeMs: stat.mtimeMs,
        birthtimeMs: stat.birthtimeMs,
      });
    }
  }

  return results;
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 960,
    minHeight: 640,
    title: 'ejsPDF',
    backgroundColor: '#0f172a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  return win;
}

function registerIpcHandlers(): void {
  ipcMain.handle('ejs:select-directories', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const dialogOptions: Electron.OpenDialogOptions = {
      title: 'Ordner mit PDFs & Belegen auswählen',
      properties: ['openDirectory', 'multiSelections'],
    };
    const result = win
      ? await dialog.showOpenDialog(win, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions);
    return result.canceled ? [] : result.filePaths;
  });

  ipcMain.handle('ejs:select-files', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const dialogOptions: Electron.OpenDialogOptions = {
      title: 'PDF- oder Bilddateien hinzufügen',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'PDF & Beleg-Bilder', extensions: ['pdf', 'jpg', 'jpeg', 'png'] },
        { name: 'PDF-Dokumente', extensions: ['pdf'] },
        { name: 'Bilder', extensions: ['jpg', 'jpeg', 'png'] },
      ],
    };
    const result = win
      ? await dialog.showOpenDialog(win, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions);
    return result.canceled ? [] : result.filePaths;
  });

  ipcMain.handle(
    'ejs:scan-paths',
    async (_event, payload: { paths: string[]; options: ScanOptions }) => {
      return scanPaths(payload.paths ?? [], payload.options ?? { recursive: true, includeImages: true });
    },
  );

  ipcMain.handle('ejs:read-file', async (_event, filePath: string) => {
    const buffer = await fs.readFile(filePath);
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  });

  ipcMain.handle(
    'ejs:save-pdf',
    async (
      event,
      payload: { data: Uint8Array; defaultDir?: string; defaultFileName: string },
    ) => {
      const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
      let startDir = app.getPath('documents');

      if (payload.defaultDir) {
        try {
          const stat = await fs.stat(payload.defaultDir);
          if (stat.isDirectory()) {
            startDir = payload.defaultDir;
          }
        } catch {
          // Fallback auf Dokumente-Ordner
        }
      }

      const defaultPath = path.join(startDir, payload.defaultFileName || 'Zusammenfassung.pdf');
      const saveOptions: Electron.SaveDialogOptions = {
        title: 'Zusammengeführtes PDF speichern',
        defaultPath,
        filters: [{ name: 'PDF-Dokument', extensions: ['pdf'] }],
      };

      const result = win
        ? await dialog.showSaveDialog(win, saveOptions)
        : await dialog.showSaveDialog(saveOptions);

      if (result.canceled || !result.filePath) {
        return { canceled: true };
      }

      const outputPath = result.filePath.toLowerCase().endsWith('.pdf')
        ? result.filePath
        : `${result.filePath}.pdf`;

      await fs.writeFile(outputPath, Buffer.from(payload.data));
      return { canceled: false, savedPath: outputPath };
    },
  );

  ipcMain.handle('ejs:open-path', async (_event, targetPath: string) => {
    return shell.openPath(targetPath);
  });

  ipcMain.handle('ejs:show-in-folder', (_event, targetPath: string) => {
    shell.showItemInFolder(targetPath);
  });
}

app.whenReady().then(() => {
  registerIpcHandlers();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
