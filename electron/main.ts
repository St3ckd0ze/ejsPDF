import { Menu, app, BrowserWindow, dialog, ipcMain, nativeImage, nativeTheme, screen, session, shell } from 'electron';
import { readFileSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { SplashStyle } from './types';
import { registerAccountingIpcHandlers } from './ipc/accountingHandlers';
import { stopWorkspaceWatcher } from './services/cloudSyncService';
import { isHeicFile, loadMediaFile } from './services/mediaService';
import { getCachedStartMaximized, getSettings } from './services/settingsStore';
import { buildTransparentSplashHtml } from './services/splashHtml';
import {
  loadWindowStateFromFileSync,
  resolveInitialWindowBounds,
  saveWindowStateToFileSync,
} from './services/windowStateHelpers';
import {
  checkForUpdates,
  downloadUpdate,
  getUpdateState,
  initUpdaterService,
  installUpdate,
  openReleasePage,
} from './services/updaterService';

app.setName('ejsPDF');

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

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.heic']);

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

function getAppIcon() {
  const candidates =
    process.platform === 'win32'
      ? [
          path.join(__dirname, '../build/icon.ico'),
          path.join(__dirname, '../build/icon.png'),
        ]
      : [path.join(__dirname, '../build/icon.png')];
  for (const iconPath of candidates) {
    const img = nativeImage.createFromPath(iconPath);
    if (!img.isEmpty()) return img;
  }
  return undefined;
}

let cachedSplashLogoUrl: string | null = null;
function getSplashLogoDataUrl(): string {
  if (cachedSplashLogoUrl !== null) return cachedSplashLogoUrl;
  const candidates = [
    path.join(__dirname, '../build/logo-tight.png'),
    path.join(__dirname, '../build/icon.png'),
  ];
  for (const candidate of candidates) {
    try {
      const buf = readFileSync(candidate);
      cachedSplashLogoUrl = `data:image/png;base64,${buf.toString('base64')}`;
      return cachedSplashLogoUrl;
    } catch {
      // Nächsten Fallback testen
    }
  }
  cachedSplashLogoUrl = '';
  return cachedSplashLogoUrl;
}

function createSplashWindow(style: SplashStyle): BrowserWindow {
  const splash = new BrowserWindow({
    width: 760,
    height: 420,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    backgroundColor: '#00000000',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  splash.setBackgroundColor('#00000000');

  const html = buildTransparentSplashHtml({
    style,
    logoDataUrl: getSplashLogoDataUrl(),
    version: app.getVersion(),
  });
  void splash.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  splash.once('ready-to-show', () => {
    if (!splash.isDestroyed()) {
      splash.center();
      splash.showInactive();
    }
  });
  return splash;
}

let onAppReadyCallback: (() => void) | null = null;

function adjustWindowZoom(
  win: BrowserWindow | null | undefined,
  action: 'in' | 'out' | 'reset',
): void {
  if (!win || win.isDestroyed()) return;
  const wc = win.webContents;
  if (action === 'reset') {
    wc.setZoomLevel(0);
    return;
  }
  const current = wc.getZoomLevel();
  const next = action === 'in' ? Math.min(5, current + 0.5) : Math.max(-3, current - 0.5);
  wc.setZoomLevel(Math.round(next * 10) / 10);
}

function setupApplicationMenu(): void {
  const isMac = process.platform === 'darwin';
  if (!isMac) {
    Menu.setApplicationMenu(null);
    return;
  }
  const zoomAccelerator = (key: string) => `Command+${key}`;
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'ejsPDF',
      submenu: [
        { role: 'about' as const, label: 'Über ejsPDF' },
        { type: 'separator' as const },
        { role: 'services' as const },
        { type: 'separator' as const },
        { role: 'hide' as const, label: 'ejsPDF ausblenden' },
        { role: 'hideOthers' as const, label: 'Andere ausblenden' },
        { role: 'unhide' as const, label: 'Alle einblenden' },
        { type: 'separator' as const },
        { role: 'quit' as const, label: 'ejsPDF beenden' },
      ],
    },
    {
      label: 'Bearbeiten',
      submenu: [
        { role: 'undo', label: 'Rückgängig' },
        { role: 'redo', label: 'Wiederholen' },
        { type: 'separator' },
        { role: 'cut', label: 'Ausschneiden' },
        { role: 'copy', label: 'Kopieren' },
        { role: 'paste', label: 'Einfügen' },
        { role: 'selectAll', label: 'Alles auswählen' },
      ],
    },
    {
      label: 'Ansicht',
      submenu: [
        { role: 'reload', label: 'Neu laden' },
        { role: 'toggleDevTools', label: 'Entwicklerwerkzeuge' },
        { type: 'separator' },
        {
          label: 'Originalgröße',
          accelerator: zoomAccelerator('0'),
          registerAccelerator: false,
          click: (_item, focusedWindow) =>
            adjustWindowZoom(focusedWindow as BrowserWindow | undefined, 'reset'),
        },
        {
          label: 'Vergrößern',
          accelerator: zoomAccelerator('Plus'),
          registerAccelerator: false,
          click: (_item, focusedWindow) =>
            adjustWindowZoom(focusedWindow as BrowserWindow | undefined, 'in'),
        },
        {
          label: 'Verkleinern',
          accelerator: zoomAccelerator('-'),
          registerAccelerator: false,
          click: (_item, focusedWindow) =>
            adjustWindowZoom(focusedWindow as BrowserWindow | undefined, 'out'),
        },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Vollbild' },
      ],
    },
    {
      label: 'Fenster',
      submenu: [
        { role: 'minimize', label: 'Minimieren' },
        { role: 'close', label: 'Schließen' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function getWindowStateFilePath(): string {
  return path.join(app.getPath('userData'), 'ejspdf-window-state.json');
}

function createMainWindow(
  showImmediately = true,
  alwaysStartMaximized = false,
): { win: BrowserWindow; applyWindowMode: () => void } {
  const appIcon = getAppIcon();
  const primaryWorkArea = screen.getPrimaryDisplay().workArea;
  const allWorkAreas = screen.getAllDisplays().map((d) => d.workArea);
  const savedState = alwaysStartMaximized
    ? undefined
    : loadWindowStateFromFileSync(getWindowStateFilePath());
  const initial = resolveInitialWindowBounds(
    savedState,
    primaryWorkArea,
    allWorkAreas,
    alwaysStartMaximized,
  );

  const isWindows = process.platform === 'win32';
  const isDark = nativeTheme.shouldUseDarkColors;
  const win = new BrowserWindow({
    x: initial.x,
    y: initial.y,
    width: initial.width,
    height: initial.height,
    minWidth: 960,
    minHeight: 640,
    title: 'ejsPDF',
    icon: appIcon,
    backgroundColor: isDark ? '#0f172a' : '#f8fafc',
    autoHideMenuBar: true,
    ...(isWindows
      ? {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: {
            color: isDark ? '#0f172a' : '#ffffff',
            symbolColor: isDark ? '#e2e8f0' : '#334155',
            height: 36,
          },
        }
      : {}),
    show: showImmediately,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (isWindows) {
    win.setMenuBarVisibility(false);
  }

  const persistWindowState = () => {
    if (getCachedStartMaximized() || win.isDestroyed() || win.isMinimized() || win.isFullScreen()) {
      return;
    }
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
    saveWindowStateToFileSync(getWindowStateFilePath(), {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      isMaximized,
    });
  };

  let saveTimer: NodeJS.Timeout | undefined;
  const schedulePersistWindowState = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = undefined;
      persistWindowState();
    }, 400);
  };

  win.on('resize', schedulePersistWindowState);
  win.on('move', schedulePersistWindowState);
  win.on('close', () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = undefined;
    }
    persistWindowState();
  });

  const applyWindowMode = () => {
    if (win.isDestroyed()) return;
    if (initial.shouldMaximize && process.platform !== 'darwin') {
      win.maximize();
    }
  };

  if (showImmediately) {
    applyWindowMode();
  }

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;

    const primaryModifier = process.platform === 'darwin' ? input.meta : input.control;

    if (primaryModifier && !input.alt) {
      const key = input.key;
      const code = input.code;
      if (key === '+' || key === '=' || code === 'NumpadAdd') {
        event.preventDefault();
        adjustWindowZoom(win, 'in');
        return;
      }
      if (key === '-' || code === 'NumpadSubtract') {
        event.preventDefault();
        adjustWindowZoom(win, 'out');
        return;
      }
      if (key === '0' || code === 'Numpad0') {
        event.preventDefault();
        adjustWindowZoom(win, 'reset');
        return;
      }
    }

    if (input.key === 'F5' && !input.alt && !input.control && !input.meta) {
      event.preventDefault();
      if (input.shift) {
        win.webContents.reloadIgnoringCache();
      } else {
        win.webContents.reload();
      }
    }
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  return { win, applyWindowMode };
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
        { name: 'PDF & Beleg-Bilder', extensions: ['pdf', 'jpg', 'jpeg', 'png', 'heic'] },
        { name: 'PDF-Dokumente', extensions: ['pdf'] },
        { name: 'Bilder', extensions: ['jpg', 'jpeg', 'png', 'heic'] },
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
    if (isHeicFile(filePath)) {
      const converted = await loadMediaFile(filePath);
      return converted.bytes;
    }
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

  ipcMain.handle(
    'ejs:save-split-pdfs',
    async (
      event,
      payload: {
        defaultDir?: string;
        files: Array<{ fileName: string; data: Uint8Array }>;
      },
    ) => {
      const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
      const dialogOptions: Electron.OpenDialogOptions = {
        title: 'Zielordner für aufgeteilte Einzel-PDFs wählen',
        defaultPath: payload.defaultDir || app.getPath('documents'),
        properties: ['openDirectory', 'createDirectory'],
      };
      const result = win
        ? await dialog.showOpenDialog(win, dialogOptions)
        : await dialog.showOpenDialog(dialogOptions);

      if (result.canceled || result.filePaths.length === 0) {
        return { canceled: true, savedPaths: [] as string[] };
      }

      const targetDir = result.filePaths[0];
      const savedPaths: string[] = [];

      for (const file of payload.files) {
        const cleanName = path.basename(file.fileName);
        const ext = path.extname(cleanName) || '.pdf';
        const base = path.basename(cleanName, ext);
        let outPath = path.join(targetDir, `${base}${ext}`);
        let counter = 1;
        while (
          await fs
            .access(outPath)
            .then(() => true)
            .catch(() => false)
        ) {
          outPath = path.join(targetDir, `${base}_${counter}${ext}`);
          counter += 1;
        }
        await fs.writeFile(outPath, Buffer.from(file.data));
        savedPaths.push(outPath);
      }

      return { canceled: false, targetDir, savedPaths };
    },
  );

  ipcMain.handle('ejs:open-path', async (_event, targetPath: string) => {
    return shell.openPath(targetPath);
  });

  ipcMain.handle('ejs:show-in-folder', (_event, targetPath: string) => {
    shell.showItemInFolder(targetPath);
  });

  ipcMain.handle('updater:get-state', () => getUpdateState());
  ipcMain.handle('updater:check', async () => checkForUpdates());
  ipcMain.handle('updater:download', async () => downloadUpdate());
  ipcMain.handle('updater:install', async () => installUpdate());
  ipcMain.handle('updater:open-release-page', async () => openReleasePage());

  ipcMain.on('ejs:app-ready', () => {
    onAppReadyCallback?.();
  });

  ipcMain.handle('ejs:set-theme', (_event, theme: 'light' | 'dark') => {
    const isDark = theme === 'dark';
    nativeTheme.themeSource = isDark ? 'dark' : 'light';
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed()) continue;
      // Transparente Splash-Fenster (width === 760, height === 420) nicht umfärben
      const [w, h] = win.getSize();
      if (w === 760 && h === 420 && !win.isResizable()) continue;
      win.setBackgroundColor(isDark ? '#0f172a' : '#f8fafc');
      if (process.platform === 'win32') {
        try {
          win.setTitleBarOverlay({
            color: isDark ? '#0f172a' : '#ffffff',
            symbolColor: isDark ? '#e2e8f0' : '#334155',
            height: 36,
          });
        } catch {
          // Falls Fenster kein TitleBarOverlay unterstützt
        }
      }
    }
  });
}

app.whenReady().then(async () => {
  const dockIcon = getAppIcon();
  if (process.platform === 'darwin' && !app.isPackaged && dockIcon) {
    app.dock?.setIcon(dockIcon);
  }
  app.setAboutPanelOptions({
    applicationName: 'ejsPDF',
    applicationVersion: app.getVersion(),
    iconPath: path.join(__dirname, '../build/icon.png'),
  });

  // Saubere Content-Security-Policy (ohne unsafe-eval) -> verhindert Electron-Security-Warning
  const isDevServer = Boolean(process.env.VITE_DEV_SERVER_URL);
  const cspHeader = isDevServer
    ? "default-src 'self' http://localhost:5173; script-src 'self' 'unsafe-inline' http://localhost:5173; style-src 'self' 'unsafe-inline' http://localhost:5173; img-src 'self' data: blob: http://localhost:5173; font-src 'self' data:; worker-src 'self' blob: http://localhost:5173; connect-src 'self' http://localhost:5173 ws://localhost:5173;"
    : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self';";

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders = { ...(details.responseHeaders ?? {}) };
    if (
      details.url.startsWith('http://localhost:') ||
      details.url.startsWith('file://')
    ) {
      responseHeaders['Content-Security-Policy'] = [cspHeader];
    }
    callback({ responseHeaders });
  });

  setupApplicationMenu();
  registerIpcHandlers();
  registerAccountingIpcHandlers();
  initUpdaterService();

  const initialSettings = await getSettings().catch(() => null);
  const startMaximized = Boolean(initialSettings?.behavior?.startMaximized);

  const startedAt = Date.now();
  const splashWin = createSplashWindow('riot-split');
  const { win: mainWin, applyWindowMode } = createMainWindow(false, startMaximized);

  let revealed = false;
  let safetyTimer: NodeJS.Timeout | undefined;
  let minDwellTimer: NodeJS.Timeout | undefined;

  const revealMainWindow = () => {
    if (revealed) return;
    revealed = true;
    onAppReadyCallback = null;
    if (safetyTimer) clearTimeout(safetyTimer);
    if (minDwellTimer) clearTimeout(minDwellTimer);

    const finalize = () => {
      if (!splashWin.isDestroyed()) {
        splashWin.close();
      }
      if (!mainWin.isDestroyed()) {
        mainWin.show();
        applyWindowMode();
        mainWin.focus();
      }
    };

    if (!splashWin.isDestroyed()) {
      void splashWin.webContents
        .executeJavaScript("document.body.classList.add('is-exiting')")
        .catch(() => {})
        .finally(() => {
          setTimeout(finalize, 240);
        });
    } else {
      finalize();
    }
  };

  onAppReadyCallback = () => {
    const elapsed = Date.now() - startedAt;
    const remaining = Math.max(0, 1700 - elapsed);
    if (remaining === 0) {
      revealMainWindow();
    } else if (!minDwellTimer) {
      minDwellTimer = setTimeout(revealMainWindow, remaining);
    }
  };

  safetyTimer = setTimeout(revealMainWindow, 6500);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow(true, getCachedStartMaximized());
    } else if (!mainWin.isDestroyed() && revealed) {
      mainWin.show();
    }
  });
}).catch((err) => {
  console.error('[ejsPDF] Startup-Fehler:', err);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', () => {
  stopWorkspaceWatcher();
});
