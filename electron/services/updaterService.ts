import { app, BrowserWindow, net, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { AppUpdateState } from '../types';
import { compareSemver } from './versionUtils';

export { compareSemver };

const GITHUB_OWNER = 'St3ckd0ze';
const GITHUB_REPO = 'ejsPDF';
const RELEASE_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const LATEST_RELEASE_API_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;

const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_DIR);
const canAutoUpdate = app.isPackaged && process.platform === 'win32' && !isPortable;

let initialized = false;
let manualCheckActive = false;

let currentState: AppUpdateState = {
  currentVersion: app.getVersion(),
  platform: process.platform,
  isPackaged: app.isPackaged,
  isPortable,
  canAutoUpdate,
  phase: 'idle',
  releaseUrl: RELEASE_PAGE_URL,
};

function broadcastState(patch: Partial<AppUpdateState>): AppUpdateState {
  currentState = {
    ...currentState,
    ...patch,
    currentVersion: app.getVersion(),
    platform: process.platform,
    isPackaged: app.isPackaged,
    isPortable,
    canAutoUpdate,
  };
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('updater:status-changed', currentState);
    }
  }
  return currentState;
}

function formatReleaseNotes(raw: unknown): string | undefined {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed || undefined;
  }
  return undefined;
}

function friendlyUpdaterError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? 'Unbekannter Update-Fehler');
  if (/404|No published versions|Cannot find latest\.yml|Unable to find latest/i.test(msg)) {
    return 'Auf GitHub ist noch kein veröffentlichtes Windows-Update (latest.yml) vorhanden.';
  }
  if (/401|403|Unauthorized|Forbidden/i.test(msg)) {
    return 'GitHub-Release nicht abrufbar (Repository evtl. noch privat?).';
  }
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED/i.test(msg)) {
    return 'Keine Internetverbindung für die Update-Prüfung.';
  }
  return msg;
}

export function initUpdaterService(): void {
  if (initialized) return;
  initialized = true;

  if (!canAutoUpdate) {
    return;
  }

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on('checking-for-update', () => {
    broadcastState({
      phase: 'checking',
      message: 'Suche nach neuen Updates...',
    });
  });

  autoUpdater.on('update-available', (info) => {
    manualCheckActive = false;
    broadcastState({
      phase: 'available',
      availableVersion: info.version,
      releaseUrl: RELEASE_PAGE_URL,
      releaseNotes: formatReleaseNotes(info.releaseNotes),
      downloadProgress: undefined,
      checkedAt: new Date().toISOString(),
      message: `Neue Version v${info.version} verfügbar!`,
    });
  });

  autoUpdater.on('update-not-available', () => {
    manualCheckActive = false;
    broadcastState({
      phase: 'not-available',
      availableVersion: undefined,
      downloadProgress: undefined,
      checkedAt: new Date().toISOString(),
      message: `Du nutzt bereits die aktuellste Version (v${app.getVersion()}).`,
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    broadcastState({
      phase: 'downloading',
      downloadProgress: Math.max(0, Math.min(100, Math.round(progress.percent))),
      bytesPerSecond: Math.round(progress.bytesPerSecond),
      message: `Update wird heruntergeladen (${Math.round(progress.percent)} %)…`,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    manualCheckActive = false;
    broadcastState({
      phase: 'downloaded',
      availableVersion: info.version,
      downloadProgress: 100,
      checkedAt: new Date().toISOString(),
      message: `Update v${info.version} ist bereit zur Installation.`,
    });
  });

  autoUpdater.on('error', (err) => {
    const friendly = friendlyUpdaterError(err);
    const wasManual = manualCheckActive;
    manualCheckActive = false;
    if (!wasManual) {
      broadcastState({ phase: 'idle', checkedAt: new Date().toISOString() });
      return;
    }
    broadcastState({
      phase: 'error',
      checkedAt: new Date().toISOString(),
      message: friendly,
    });
  });

  // 5 Sekunden nach App-Start einmal leise nach Updates suchen
  setTimeout(() => {
    manualCheckActive = false;
    void autoUpdater.checkForUpdates().catch(() => {
      // Stiller Hintergrund-Check bei Offline-Start ignorieren
    });
  }, 5000);
}

export function getUpdateState(): AppUpdateState {
  return currentState;
}

export async function checkForUpdates(): Promise<AppUpdateState> {
  if (canAutoUpdate) {
    manualCheckActive = true;
    broadcastState({
      phase: 'checking',
      message: 'Suche nach neuen Updates...',
    });
    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      manualCheckActive = false;
      broadcastState({
        phase: 'error',
        checkedAt: new Date().toISOString(),
        message: friendlyUpdaterError(err),
      });
    }
    return currentState;
  }

  // Fallback für macOS, Windows Portable oder Dev-Modus: GitHub Releases API prüfen
  broadcastState({
    phase: 'checking',
    message: 'Prüfe GitHub Releases...',
  });

  try {
    const res = await net.fetch(LATEST_RELEASE_API_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `ejsPDF/${app.getVersion()}`,
      },
    });

    if (res.status === 404) {
      return broadcastState({
        phase: 'not-available',
        availableVersion: undefined,
        checkedAt: new Date().toISOString(),
        message: 'Auf GitHub wurden noch keine veröffentlichten Releases gefunden.',
      });
    }

    if (!res.ok) {
      return broadcastState({
        phase: 'error',
        checkedAt: new Date().toISOString(),
        message: `GitHub-Release-Abfrage fehlgeschlagen (HTTP ${res.status}).`,
      });
    }

    const data = (await res.json()) as {
      tag_name?: string;
      html_url?: string;
      body?: string;
    };

    const tagRaw = (data.tag_name ?? '').trim();
    const latestVersion = tagRaw.replace(/^v/i, '');
    if (!latestVersion) {
      return broadcastState({
        phase: 'not-available',
        checkedAt: new Date().toISOString(),
        message: 'Keine gültige Release-Version auf GitHub gefunden.',
      });
    }

    const isNewer = compareSemver(latestVersion, app.getVersion()) > 0;
    if (isNewer) {
      return broadcastState({
        phase: 'available',
        availableVersion: latestVersion,
        releaseUrl: data.html_url || RELEASE_PAGE_URL,
        releaseNotes: formatReleaseNotes(data.body),
        checkedAt: new Date().toISOString(),
        message: `Neue Version v${latestVersion} auf GitHub verfügbar.`,
      });
    }

    return broadcastState({
      phase: 'not-available',
      availableVersion: undefined,
      releaseUrl: data.html_url || RELEASE_PAGE_URL,
      checkedAt: new Date().toISOString(),
      message: `Du nutzt bereits die aktuellste Version (v${app.getVersion()}).`,
    });
  } catch (err) {
    return broadcastState({
      phase: 'error',
      checkedAt: new Date().toISOString(),
      message: friendlyUpdaterError(err),
    });
  }
}

export async function downloadUpdate(): Promise<void> {
  if (!canAutoUpdate) {
    await openReleasePage();
    return;
  }
  broadcastState({
    phase: 'downloading',
    downloadProgress: 0,
    message: 'Update-Download wird gestartet...',
  });
  await autoUpdater.downloadUpdate();
}

export async function installUpdate(): Promise<void> {
  if (!canAutoUpdate) {
    await openReleasePage();
    return;
  }
  autoUpdater.quitAndInstall(false, true);
}

export async function openReleasePage(): Promise<void> {
  await shell.openExternal(currentState.releaseUrl || RELEASE_PAGE_URL);
}
