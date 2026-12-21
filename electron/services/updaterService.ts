import { execFile, spawn } from 'node:child_process';
import { constants as fsConstants } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { app, BrowserWindow, net, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { AppUpdateState } from '../types';
import {
  buildMacSwapScript,
  findMacZipAsset,
  resolveMacAppBundlePath,
  type GitHubReleaseAsset,
} from './macUpdaterHelpers';
import { compareSemver } from './versionUtils';

export { compareSemver };

const execFileAsync = promisify(execFile);

const GITHUB_OWNER = 'St3ckd0ze';
const GITHUB_REPO = 'ejsPDF';
const RELEASE_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const LATEST_RELEASE_API_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;

const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_DIR);
const canWindowsAutoUpdate = app.isPackaged && process.platform === 'win32' && !isPortable;
const macTargetInfo =
  app.isPackaged && process.platform === 'darwin'
    ? resolveMacAppBundlePath(process.execPath, os.homedir())
    : null;
const canMacScriptUpdate = Boolean(macTargetInfo);
const canAutoUpdate = canWindowsAutoUpdate || canMacScriptUpdate;

let initialized = false;
let manualCheckActive = false;

let pendingMacAsset: { version: string; url: string; size: number; name: string } | null = null;
let stagedMacUpdate: { version: string; stagedAppPath: string; workDir: string } | null = null;
let macDownloadActive = false;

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

async function checkForUpdatesViaGitHub(isManual: boolean): Promise<AppUpdateState> {
  if (isManual) {
    broadcastState({
      phase: 'checking',
      message: 'Prüfe GitHub Releases...',
    });
  }

  try {
    const res = await net.fetch(LATEST_RELEASE_API_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `ejsPDF/${app.getVersion()}`,
      },
    });

    if (res.status === 404) {
      if (!isManual) {
        return broadcastState({ phase: 'idle', checkedAt: new Date().toISOString() });
      }
      return broadcastState({
        phase: 'not-available',
        availableVersion: undefined,
        checkedAt: new Date().toISOString(),
        message: 'Auf GitHub wurden noch keine veröffentlichten Releases gefunden.',
      });
    }

    if (!res.ok) {
      if (!isManual) {
        return broadcastState({ phase: 'idle', checkedAt: new Date().toISOString() });
      }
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
      assets?: GitHubReleaseAsset[];
    };

    const tagRaw = (data.tag_name ?? '').trim();
    const latestVersion = tagRaw.replace(/^v/i, '');
    if (!latestVersion) {
      if (!isManual) {
        return broadcastState({ phase: 'idle', checkedAt: new Date().toISOString() });
      }
      return broadcastState({
        phase: 'not-available',
        availableVersion: undefined,
        checkedAt: new Date().toISOString(),
        message: 'Keine gültige Release-Version auf GitHub gefunden.',
      });
    }

    const isNewer = compareSemver(latestVersion, app.getVersion()) > 0;
    if (isNewer) {
      if (canMacScriptUpdate) {
        const asset = findMacZipAsset(data.assets, process.arch);
        pendingMacAsset = asset ? { version: latestVersion, ...asset } : null;
      }

      return broadcastState({
        phase: 'available',
        availableVersion: latestVersion,
        releaseUrl: data.html_url || RELEASE_PAGE_URL,
        releaseNotes: formatReleaseNotes(data.body),
        downloadProgress: undefined,
        checkedAt: new Date().toISOString(),
        message:
          canMacScriptUpdate && pendingMacAsset
            ? `Neue Version v${latestVersion} verfügbar (1-Klick-Update ohne Quarantäne).`
            : `Neue Version v${latestVersion} auf GitHub verfügbar.`,
      });
    }

    pendingMacAsset = null;
    if (!isManual) {
      return broadcastState({ phase: 'idle', checkedAt: new Date().toISOString() });
    }
    return broadcastState({
      phase: 'not-available',
      availableVersion: undefined,
      releaseUrl: data.html_url || RELEASE_PAGE_URL,
      checkedAt: new Date().toISOString(),
      message: `Du nutzt bereits die aktuellste Version (v${app.getVersion()}).`,
    });
  } catch (err) {
    if (!isManual) {
      return broadcastState({ phase: 'idle', checkedAt: new Date().toISOString() });
    }
    return broadcastState({
      phase: 'error',
      checkedAt: new Date().toISOString(),
      message: friendlyUpdaterError(err),
    });
  }
}

export function initUpdaterService(): void {
  if (initialized) return;
  initialized = true;

  if (canWindowsAutoUpdate) {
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
    return;
  }

  if (canMacScriptUpdate) {
    setTimeout(() => {
      void checkForUpdatesViaGitHub(false);
    }, 5000);
  }
}

export function getUpdateState(): AppUpdateState {
  return currentState;
}

export async function checkForUpdates(): Promise<AppUpdateState> {
  if (canWindowsAutoUpdate) {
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

  return checkForUpdatesViaGitHub(true);
}

async function runCurlDownloadWithProgress(params: {
  url: string;
  destPath: string;
  expectedSize: number;
  version: string;
}): Promise<void> {
  const { url, destPath, expectedSize, version } = params;
  const startedAt = Date.now();
  let lastSize = 0;
  let lastTime = startedAt;

  const pollTimer = setInterval(() => {
    void fs
      .stat(destPath)
      .then((stat) => {
        const now = Date.now();
        const dtSec = Math.max(0.1, (now - lastTime) / 1000);
        const bps = Math.max(0, Math.round((stat.size - lastSize) / dtSec));
        lastSize = stat.size;
        lastTime = now;

        const percent =
          expectedSize > 0
            ? Math.min(97, Math.round((stat.size / expectedSize) * 97))
            : Math.min(90, Math.round(stat.size / (2 * 1024 * 1024)));

        broadcastState({
          phase: 'downloading',
          availableVersion: version,
          downloadProgress: percent,
          bytesPerSecond: bps,
          message:
            expectedSize > 0
              ? `Lade Update v${version} direkt via curl (${percent} %)…`
              : `Lade Update v${version} direkt via curl (${(stat.size / 1024 / 1024).toFixed(1)} MB)…`,
        });
      })
      .catch(() => {
        // Datei wird ggf. gerade erst angelegt
      });
  }, 300);

  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn('/usr/bin/curl', ['-fsSL', '-o', destPath, url], {
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      let stderrText = '';
      child.stderr.on('data', (chunk: Buffer) => {
        stderrText += chunk.toString('utf8');
      });
      child.on('error', (err) => reject(err));
      child.on('close', (code) => {
        if (code === 0) {
          resolve();
        } else {
          reject(
            new Error(
              stderrText.trim() || `curl-Download fehlgeschlagen (Exit-Code ${code ?? 'unbekannt'}).`,
            ),
          );
        }
      });
    });
  } finally {
    clearInterval(pollTimer);
  }
}

export async function downloadUpdate(): Promise<void> {
  if (canWindowsAutoUpdate) {
    broadcastState({
      phase: 'downloading',
      downloadProgress: 0,
      message: 'Update-Download wird gestartet...',
    });
    await autoUpdater.downloadUpdate();
    return;
  }

  if (!canMacScriptUpdate) {
    await openReleasePage();
    return;
  }

  if (macDownloadActive) return;

  if (!pendingMacAsset) {
    await checkForUpdatesViaGitHub(true);
    if (!pendingMacAsset) {
      broadcastState({
        phase: 'error',
        checkedAt: new Date().toISOString(),
        message: 'Kein passendes macOS-Update (.zip) im neuesten GitHub-Release gefunden.',
      });
      return;
    }
  }

  const asset = pendingMacAsset;
  macDownloadActive = true;
  let workDir: string | null = null;

  try {
    workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ejspdf-mac-update-'));
    const zipPath = path.join(workDir, asset.name || 'ejsPDF-mac.zip');
    const stageDir = path.join(workDir, 'stage');

    broadcastState({
      phase: 'downloading',
      availableVersion: asset.version,
      downloadProgress: 0,
      bytesPerSecond: 0,
      message: `Lade Update v${asset.version} direkt via curl...`,
    });

    await runCurlDownloadWithProgress({
      url: asset.url,
      destPath: zipPath,
      expectedSize: asset.size,
      version: asset.version,
    });

    const stat = await fs.stat(zipPath);
    if (stat.size < 100_000) {
      throw new Error('Heruntergeladene Update-Datei ist unerwartet klein oder beschädigt.');
    }

    broadcastState({
      phase: 'downloading',
      availableVersion: asset.version,
      downloadProgress: 98,
      bytesPerSecond: 0,
      message: 'Entpacke Update (ohne Browser-Quarantäne)...',
    });

    await fs.mkdir(stageDir, { recursive: true });
    await execFileAsync('/usr/bin/ditto', ['-xk', zipPath, stageDir], { timeout: 120_000 });

    let stagedAppPath = path.join(stageDir, 'ejsPDF.app');
    try {
      await fs.access(path.join(stagedAppPath, 'Contents', 'MacOS', 'ejsPDF'), fsConstants.X_OK);
    } catch {
      const entries = await fs.readdir(stageDir, { withFileTypes: true });
      const foundApp = entries.find(
        (e) => e.isDirectory() && e.name.toLowerCase().endsWith('.app'),
      );
      if (!foundApp) {
        throw new Error('Im heruntergeladenen ZIP wurde keine gültige ejsPDF.app gefunden.');
      }
      stagedAppPath = path.join(stageDir, foundApp.name);
      await fs.access(path.join(stagedAppPath, 'Contents', 'MacOS', 'ejsPDF'), fsConstants.X_OK);
    }

    await execFileAsync('/usr/bin/xattr', ['-cr', stagedAppPath]).catch(() => {});
    await fs.rm(zipPath, { force: true });

    if (stagedMacUpdate && stagedMacUpdate.workDir !== workDir) {
      await fs.rm(stagedMacUpdate.workDir, { recursive: true, force: true }).catch(() => {});
    }

    stagedMacUpdate = {
      version: asset.version,
      stagedAppPath,
      workDir,
    };
    workDir = null;

    broadcastState({
      phase: 'downloaded',
      availableVersion: asset.version,
      downloadProgress: 100,
      bytesPerSecond: 0,
      checkedAt: new Date().toISOString(),
      message: `Update v${asset.version} ist bereit – zum Installieren neu starten.`,
    });
  } catch (err) {
    if (workDir) {
      await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
    broadcastState({
      phase: 'error',
      downloadProgress: undefined,
      bytesPerSecond: undefined,
      checkedAt: new Date().toISOString(),
      message: friendlyUpdaterError(err),
    });
  } finally {
    macDownloadActive = false;
  }
}

export async function installUpdate(): Promise<void> {
  if (canWindowsAutoUpdate) {
    autoUpdater.quitAndInstall(false, true);
    return;
  }

  if (!canMacScriptUpdate || !macTargetInfo) {
    await openReleasePage();
    return;
  }

  if (!stagedMacUpdate) {
    broadcastState({
      phase: 'error',
      message: 'Es liegt noch kein heruntergeladenes macOS-Update bereit.',
    });
    return;
  }

  try {
    await fs.access(stagedMacUpdate.stagedAppPath, fsConstants.R_OK);
    const scriptPath = path.join(stagedMacUpdate.workDir, 'apply-update.sh');
    await fs.writeFile(scriptPath, buildMacSwapScript(), { encoding: 'utf8', mode: 0o755 });

    const child = spawn(
      '/bin/sh',
      [
        scriptPath,
        String(process.pid),
        stagedMacUpdate.stagedAppPath,
        macTargetInfo.targetAppPath,
        stagedMacUpdate.workDir,
      ],
      {
        detached: true,
        stdio: 'ignore',
      },
    );
    child.unref();
    app.quit();
  } catch (err) {
    broadcastState({
      phase: 'error',
      message:
        err instanceof Error
          ? `Update konnte nicht installiert werden: ${err.message}`
          : 'Update konnte nicht installiert werden.',
    });
  }
}

export async function openReleasePage(): Promise<void> {
  await shell.openExternal(currentState.releaseUrl || RELEASE_PAGE_URL);
}
