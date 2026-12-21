import { execFile, spawn } from 'node:child_process';
import { watch, type FSWatcher } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { promisify } from 'node:util';
import type { CloudSyncActionResult, CloudSyncProvider, CloudSyncStatus } from '../types';

const execFileAsync = promisify(execFile);

const SKIP_DIR_NAMES = new Set(['_Papierkorb', '.git', 'node_modules']);
const METADATA_FILE_NAMES = new Set([
  '.kostenstellen.json',
  '.abrechnung_meta.json',
  '.abrechnungen_history.json',
]);
const IGNORE_BASENAME_NAMES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);
const CONFLICT_FILE_RE = /(conflicted copy|_conflict-\d+|konfliktkopie)/i;

const MAX_SCAN_DEPTH = 5;
const MAX_CONFLICT_FILES = 20;
const MAX_DATALESS_MATERIALIZE = 50;
const MATERIALIZE_CONCURRENCY = 4;

export interface FileProviderFlags {
  syncPaused: boolean;
  isUploading: boolean;
  isDownloading: boolean;
  hasUnresolvedConflicts: boolean;
  keepDownloaded: boolean | null;
  recursivelyDownloaded: boolean | null;
  mostRecentDownloaded: boolean | null;
}

interface DirectoryInspectionResult {
  enumeratedDirs: number;
  datalessFiles: string[];
  metadataFiles: string[];
  conflictFiles: string[];
}

export function detectCloudProvider(
  rootDir: string,
  platform: NodeJS.Platform = process.platform,
): CloudSyncProvider {
  if (!rootDir) return 'local';
  const normalized = rootDir.replace(/\\/g, '/');
  if (platform === 'darwin' && /\/Library\/CloudStorage\//i.test(normalized)) {
    return 'macos-fileprovider';
  }
  if (platform === 'win32' && /nextcloud/i.test(normalized)) {
    return 'windows-nextcloud';
  }
  return 'local';
}

export function isNextcloudPath(
  rootDir: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (!rootDir) return false;
  return /nextcloud/i.test(rootDir) || detectCloudProvider(rootDir, platform) !== 'local';
}

export function isNextcloudConflictFile(fileName: string): boolean {
  return CONFLICT_FILE_RE.test(fileName);
}

function parseBoolField(output: string, key: string): boolean | null {
  const re = new RegExp(`\\b${key}\\s*=\\s*([01])\\s*;`);
  const match = re.exec(output);
  if (!match) return null;
  return match[1] === '1';
}

export function parseFileProviderEvaluateOutput(output: string): FileProviderFlags {
  return {
    syncPaused: parseBoolField(output, 'isSyncPaused') ?? false,
    isUploading: parseBoolField(output, 'isUploading') ?? false,
    isDownloading: parseBoolField(output, 'isDownloading') ?? false,
    hasUnresolvedConflicts: parseBoolField(output, 'hasUnresolvedConflicts') ?? false,
    keepDownloaded: parseBoolField(output, 'isKeepDownloaded'),
    recursivelyDownloaded: parseBoolField(output, 'isRecursivelyDownloaded'),
    mostRecentDownloaded: parseBoolField(output, 'isMostRecentVersionDownloaded'),
  };
}

export async function checkNextcloudProcessRunning(
  platform: NodeJS.Platform = process.platform,
): Promise<boolean | null> {
  try {
    if (platform === 'darwin') {
      await execFileAsync('pgrep', ['-x', 'Nextcloud'], { timeout: 2500 });
      return true;
    }
    if (platform === 'win32') {
      const { stdout } = await execFileAsync(
        'tasklist',
        ['/FI', 'IMAGENAME eq nextcloud.exe', '/NH'],
        { timeout: 3000 },
      );
      return /nextcloud\.exe/i.test(stdout);
    }
    return null;
  } catch (err) {
    if (platform === 'darwin') {
      const code = (err as { code?: number | string } | null)?.code;
      if (code === 1) {
        return false;
      }
    }
    return null;
  }
}

async function readMacFileProviderFlags(rootDir: string): Promise<FileProviderFlags | null> {
  try {
    const { stdout } = await execFileAsync('fileproviderctl', ['evaluate', rootDir], {
      timeout: 4000,
      maxBuffer: 1024 * 1024,
    });
    return parseFileProviderEvaluateOutput(stdout);
  } catch {
    return null;
  }
}

async function inspectDirectoryTree(rootDir: string): Promise<DirectoryInspectionResult> {
  const result: DirectoryInspectionResult = {
    enumeratedDirs: 0,
    datalessFiles: [],
    metadataFiles: [],
    conflictFiles: [],
  };

  const walk = async (dir: string, depth: number): Promise<void> => {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    result.enumeratedDirs += 1;

    for (const entry of entries) {
      const name = entry.name;
      if (IGNORE_BASENAME_NAMES.has(name) || name.startsWith('._')) {
        continue;
      }
      const fullPath = path.join(dir, name);

      if (entry.isDirectory()) {
        if (depth < MAX_SCAN_DEPTH && !SKIP_DIR_NAMES.has(name)) {
          await walk(fullPath, depth + 1);
        }
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      if (METADATA_FILE_NAMES.has(name)) {
        result.metadataFiles.push(fullPath);
      }

      if (
        result.conflictFiles.length < MAX_CONFLICT_FILES &&
        isNextcloudConflictFile(name)
      ) {
        result.conflictFiles.push(path.relative(rootDir, fullPath).split(path.sep).join('/'));
      }

      if (process.platform === 'darwin') {
        try {
          const stat = await fs.stat(fullPath);
          if (stat.blocks === 0 && stat.size > 0) {
            result.datalessFiles.push(fullPath);
          }
        } catch {
          // Unlesbare oder gerade geänderte Datei still überspringen
        }
      }
    }
  };

  await walk(rootDir, 0);
  return result;
}

async function materializeFileSlice(filePath: string, timeoutMs = 8000): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  let handle: fs.FileHandle | undefined;

  const readPromise = (async () => {
    handle = await fs.open(filePath, 'r');
    const buffer = Buffer.alloc(16);
    await handle.read(buffer, 0, 16, 0);
    return true;
  })();

  const timeoutPromise = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });

  try {
    return await Promise.race([readPromise.catch(() => false), timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
    if (handle) {
      await handle.close().catch(() => {});
    }
  }
}

export async function getCloudSyncStatus(
  rootDir: string,
  lastSyncedAt?: string,
): Promise<CloudSyncStatus> {
  const checkedAt = new Date().toISOString();
  const trimmedRoot = rootDir.trim();
  const provider = detectCloudProvider(trimmedRoot);
  const isNextcloudFolder = isNextcloudPath(trimmedRoot);

  let exists = false;
  if (trimmedRoot) {
    try {
      const stat = await fs.stat(trimmedRoot);
      exists = stat.isDirectory();
    } catch {
      exists = false;
    }
  }

  const [nextcloudAppRunning, fpFlags, inspection] = await Promise.all([
    isNextcloudFolder ? checkNextcloudProcessRunning() : Promise.resolve(null),
    exists && provider === 'macos-fileprovider'
      ? readMacFileProviderFlags(trimmedRoot)
      : Promise.resolve(null),
    exists
      ? inspectDirectoryTree(trimmedRoot)
      : Promise.resolve<DirectoryInspectionResult>({
          enumeratedDirs: 0,
          datalessFiles: [],
          metadataFiles: [],
          conflictFiles: [],
        }),
  ]);

  return {
    rootDir: trimmedRoot,
    exists,
    provider,
    isNextcloudFolder,
    nextcloudAppRunning,
    syncPaused: fpFlags?.syncPaused ?? false,
    isUploading: fpFlags?.isUploading ?? false,
    isDownloading: fpFlags?.isDownloading ?? false,
    hasUnresolvedConflicts:
      (fpFlags?.hasUnresolvedConflicts ?? false) || inspection.conflictFiles.length > 0,
    keepDownloaded: fpFlags?.keepDownloaded ?? null,
    recursivelyDownloaded: fpFlags?.recursivelyDownloaded ?? null,
    mostRecentDownloaded: fpFlags?.mostRecentDownloaded ?? null,
    datalessFileCount: inspection.datalessFiles.length,
    conflictFiles: inspection.conflictFiles,
    checkedAt,
    lastSyncedAt,
  };
}

export async function syncCloudWorkspace(rootDir: string): Promise<CloudSyncActionResult> {
  const startedAt = Date.now();
  const trimmedRoot = rootDir.trim();

  let exists = false;
  if (trimmedRoot) {
    try {
      const stat = await fs.stat(trimmedRoot);
      exists = stat.isDirectory();
    } catch {
      exists = false;
    }
  }

  if (!exists) {
    const status = await getCloudSyncStatus(trimmedRoot);
    return {
      status,
      enumeratedDirs: 0,
      materializedCount: 0,
      failedMaterializeCount: 0,
      durationMs: Date.now() - startedAt,
    };
  }

  const inspection = await inspectDirectoryTree(trimmedRoot);
  const datalessSet = new Set(inspection.datalessFiles);

  const uniqueTargets: string[] = [];
  const seen = new Set<string>();
  for (const filePath of inspection.metadataFiles) {
    if (!seen.has(filePath)) {
      seen.add(filePath);
      uniqueTargets.push(filePath);
    }
  }
  let datalessAdded = 0;
  for (const filePath of inspection.datalessFiles) {
    if (datalessAdded >= MAX_DATALESS_MATERIALIZE) break;
    if (!seen.has(filePath)) {
      seen.add(filePath);
      uniqueTargets.push(filePath);
      datalessAdded += 1;
    }
  }

  let materializedCount = 0;
  let failedMaterializeCount = 0;
  let cursor = 0;

  const workers = Array.from(
    { length: Math.min(MATERIALIZE_CONCURRENCY, uniqueTargets.length) },
    async () => {
      while (cursor < uniqueTargets.length) {
        const index = cursor;
        cursor += 1;
        const target = uniqueTargets[index];
        const ok = await materializeFileSlice(target);
        if (datalessSet.has(target)) {
          if (ok) {
            materializedCount += 1;
          } else {
            failedMaterializeCount += 1;
          }
        }
      }
    },
  );
  await Promise.all(workers);

  const syncedAt = new Date().toISOString();
  const status = await getCloudSyncStatus(trimmedRoot, syncedAt);

  return {
    status,
    enumeratedDirs: inspection.enumeratedDirs,
    materializedCount,
    failedMaterializeCount,
    durationMs: Date.now() - startedAt,
  };
}

export async function launchNextcloudApp(): Promise<{ ok: boolean; message: string }> {
  try {
    if (process.platform === 'darwin') {
      await execFileAsync('open', ['-a', 'Nextcloud'], { timeout: 5000 });
      return { ok: true, message: 'Nextcloud-App wird gestartet…' };
    }
    if (process.platform === 'win32') {
      const candidates = [
        process.env.ProgramFiles
          ? path.join(process.env.ProgramFiles, 'Nextcloud', 'nextcloud.exe')
          : '',
        process.env.LOCALAPPDATA
          ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Nextcloud', 'nextcloud.exe')
          : '',
      ].filter(Boolean);

      for (const candidate of candidates) {
        try {
          await fs.access(candidate);
          const child = spawn(candidate, [], {
            detached: true,
            stdio: 'ignore',
          });
          child.unref();
          return { ok: true, message: 'Nextcloud-App wird gestartet…' };
        } catch {
          // Nächsten Installationspfad testen
        }
      }
      return {
        ok: false,
        message: 'Nextcloud-Installation wurde auf diesem Windows-PC nicht gefunden.',
      };
    }
    return {
      ok: false,
      message: 'Automatisches Starten von Nextcloud wird auf diesem System nicht unterstützt.',
    };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error
          ? `Nextcloud konnte nicht gestartet werden: ${err.message}`
          : 'Nextcloud konnte nicht gestartet werden.',
    };
  }
}

let activeWatcher: FSWatcher | null = null;
let watchedRootDir: string | null = null;
let watcherDebounceTimer: NodeJS.Timeout | null = null;

function shouldIgnoreWatchEvent(fileName: string): boolean {
  const normalized = fileName.replace(/\\/g, '/');
  if (!normalized) return true;
  if (normalized.split('/').includes('_Papierkorb')) return true;
  const base = path.posix.basename(normalized);
  if (!base || IGNORE_BASENAME_NAMES.has(base)) return true;
  if (base.startsWith('._')) return true;
  if (base.includes('._sync_')) return true;
  const lower = base.toLowerCase();
  if (lower.endsWith('.tmp') || lower.endsWith('.part')) return true;
  return false;
}

export function stopWorkspaceWatcher(): void {
  if (watcherDebounceTimer) {
    clearTimeout(watcherDebounceTimer);
    watcherDebounceTimer = null;
  }
  if (activeWatcher) {
    try {
      activeWatcher.close();
    } catch {
      // Ignore close errors
    }
    activeWatcher = null;
  }
  watchedRootDir = null;
}

export function startWorkspaceWatcher(
  rootDir: string,
  onChange: (payload: { rootDir: string; changedAt: string }) => void,
): void {
  const trimmedRoot = rootDir.trim();
  if (!trimmedRoot) {
    stopWorkspaceWatcher();
    return;
  }
  if (watchedRootDir === trimmedRoot && activeWatcher) {
    return;
  }

  stopWorkspaceWatcher();

  try {
    const watcher = watch(trimmedRoot, { recursive: true }, (_eventType, fileName) => {
      const nameStr = fileName ? String(fileName) : '';
      if (shouldIgnoreWatchEvent(nameStr)) {
        return;
      }
      if (watcherDebounceTimer) {
        clearTimeout(watcherDebounceTimer);
      }
      watcherDebounceTimer = setTimeout(() => {
        watcherDebounceTimer = null;
        onChange({
          rootDir: trimmedRoot,
          changedAt: new Date().toISOString(),
        });
      }, 1200);
    });

    watcher.on('error', () => {
      stopWorkspaceWatcher();
    });

    activeWatcher = watcher;
    watchedRootDir = trimmedRoot;
  } catch {
    stopWorkspaceWatcher();
  }
}
