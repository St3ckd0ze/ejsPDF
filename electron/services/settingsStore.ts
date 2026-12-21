import { app, safeStorage } from 'electron';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { AiProvider, AppSettings, AppSettingsUpdatePayload, SplashStyle } from '../types';

interface StoredSettingsFile {
  rootDir: string;
  outputDirRoot: string;
  outputFolders: {
    baab: string;
    bavo: string;
    quittung: string;
  };
  profile: {
    fullName: string;
    address: string;
    iban: string;
    bic: string;
    parishName: string;
    city: string;
    signatureFilePath: string;
  };
  ai: {
    provider: AiProvider;
    model: string;
    encryptedApiKey?: string;
    plainApiKeyFallback?: string;
  };
  behavior: {
    stampOnQuittung: boolean;
    autoRenameDoneFiles: boolean;
    splashStyle?: SplashStyle;
    startMaximized?: boolean;
  };
}

let cachedStartMaximized = false;

export function getCachedStartMaximized(): boolean {
  return cachedStartMaximized;
}

function getSettingsFilePath(): string {
  return path.join(app.getPath('userData'), 'ejspdf-settings.json');
}

function getSignatureTargetPath(): string {
  return path.join(app.getPath('userData'), 'signature.png');
}

function defaultStoredSettings(): StoredSettingsFile {
  return {
    rootDir: '',
    outputDirRoot: '_Fertige_Abrechnungen',
    outputFolders: {
      baab: 'Barabrechnungen',
      bavo: 'Barvorschussabrechnungen',
      quittung: 'Quittungen',
    },
    profile: {
      fullName: '',
      address: '',
      iban: '',
      bic: '',
      parishName: 'Leverkusen-Schlebusch',
      city: 'Leverkusen',
      signatureFilePath: '',
    },
    ai: {
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
    },
    behavior: {
      stampOnQuittung: true,
      autoRenameDoneFiles: true,
      splashStyle: 'riot-split',
      startMaximized: false,
    },
  };
}

function encryptSecret(secret: string): {
  encryptedApiKey?: string;
  plainApiKeyFallback?: string;
} {
  if (!secret) return {};
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return { encryptedApiKey: safeStorage.encryptString(secret).toString('base64') };
    }
  } catch {
    // Fallback unten
  }
  return { plainApiKeyFallback: secret };
}

function decryptSecret(ai: StoredSettingsFile['ai']): string {
  if (ai.encryptedApiKey) {
    try {
      if (safeStorage.isEncryptionAvailable()) {
        return safeStorage.decryptString(Buffer.from(ai.encryptedApiKey, 'base64'));
      }
    } catch {
      return '';
    }
  }
  return ai.plainApiKeyFallback ?? '';
}

async function readStoredSettings(): Promise<StoredSettingsFile> {
  const defaults = defaultStoredSettings();
  try {
    const raw = await fs.readFile(getSettingsFilePath(), 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StoredSettingsFile>;
    return {
      rootDir: typeof parsed.rootDir === 'string' ? parsed.rootDir : defaults.rootDir,
      outputDirRoot:
        typeof parsed.outputDirRoot === 'string' && parsed.outputDirRoot.trim()
          ? parsed.outputDirRoot
          : defaults.outputDirRoot,
      outputFolders: {
        ...defaults.outputFolders,
        ...(parsed.outputFolders ?? {}),
      },
      profile: {
        ...defaults.profile,
        ...(parsed.profile ?? {}),
        parishName: defaults.profile.parishName,
        city: defaults.profile.city,
      },
      ai: {
        ...defaults.ai,
        ...(parsed.ai ?? {}),
        model: (() => {
          const m = (parsed.ai?.model ?? '').trim();
          if (
            !m ||
            m === 'gemini-2.5-flash' ||
            m === 'gemini-2.5-flash-lite' ||
            m === 'gemini-flash-latest' ||
            m === 'gemini-flash-lite-latest'
          ) {
            return defaults.ai.model;
          }
          return m;
        })(),
      },
      behavior: {
        ...defaults.behavior,
        ...(parsed.behavior ?? {}),
        splashStyle:
          parsed.behavior?.splashStyle === 'kinetic-ring' ? 'kinetic-ring' : 'riot-split',
        startMaximized: Boolean(
          parsed.behavior?.startMaximized ??
            (parsed.behavior as { startFullscreen?: boolean } | undefined)?.startFullscreen,
        ),
      },
    };
  } catch {
    return defaults;
  }
}

async function writeStoredSettings(data: StoredSettingsFile): Promise<void> {
  const target = getSettingsFilePath();
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, JSON.stringify(data, null, 2), 'utf-8');
}

async function toPublicSettings(stored: StoredSettingsFile): Promise<AppSettings> {
  let signatureDataUrl: string | undefined;
  let signaturePath = stored.profile.signatureFilePath;

  if (signaturePath) {
    try {
      const buf = await fs.readFile(signaturePath);
      signatureDataUrl = `data:image/png;base64,${buf.toString('base64')}`;
    } catch {
      signaturePath = '';
    }
  }

  return {
    rootDir: stored.rootDir,
    outputDirRoot: stored.outputDirRoot,
    outputFolders: stored.outputFolders,
    profile: {
      ...stored.profile,
      signatureFilePath: signaturePath,
      signatureDataUrl,
    },
    ai: {
      provider: stored.ai.provider,
      model: stored.ai.model,
      hasApiKey: Boolean(stored.ai.encryptedApiKey || stored.ai.plainApiKeyFallback),
    },
    behavior: stored.behavior,
  };
}

export async function getSettings(): Promise<AppSettings> {
  const stored = await readStoredSettings();
  cachedStartMaximized = Boolean(stored.behavior.startMaximized);
  return toPublicSettings(stored);
}

export async function updateSettings(payload: AppSettingsUpdatePayload): Promise<AppSettings> {
  const current = await readStoredSettings();

  const nextAi: StoredSettingsFile['ai'] = {
    provider: payload.ai?.provider ?? current.ai.provider,
    model: payload.ai?.model?.trim() || current.ai.model,
    encryptedApiKey: current.ai.encryptedApiKey,
    plainApiKeyFallback: current.ai.plainApiKeyFallback,
  };

  if (payload.ai?.clearApiKey) {
    delete nextAi.encryptedApiKey;
    delete nextAi.plainApiKeyFallback;
  } else if (payload.ai?.apiKey && payload.ai.apiKey.trim()) {
    const enc = encryptSecret(payload.ai.apiKey.trim());
    nextAi.encryptedApiKey = enc.encryptedApiKey;
    nextAi.plainApiKeyFallback = enc.plainApiKeyFallback;
  }

  const next: StoredSettingsFile = {
    rootDir: payload.rootDir !== undefined ? payload.rootDir.trim() : current.rootDir,
    outputDirRoot:
      payload.outputDirRoot !== undefined && payload.outputDirRoot.trim()
        ? payload.outputDirRoot.trim()
        : current.outputDirRoot,
    outputFolders: {
      baab: payload.outputFolders?.baab?.trim() || current.outputFolders.baab,
      bavo: payload.outputFolders?.bavo?.trim() || current.outputFolders.bavo,
      quittung: payload.outputFolders?.quittung?.trim() || current.outputFolders.quittung,
    },
    profile: {
      ...current.profile,
      ...(payload.profile?.fullName !== undefined
        ? { fullName: payload.profile.fullName }
        : {}),
      ...(payload.profile?.address !== undefined ? { address: payload.profile.address } : {}),
      ...(payload.profile?.iban !== undefined ? { iban: payload.profile.iban } : {}),
      ...(payload.profile?.bic !== undefined ? { bic: payload.profile.bic } : {}),
    },
    ai: nextAi,
    behavior: {
      stampOnQuittung:
        payload.behavior?.stampOnQuittung ?? current.behavior.stampOnQuittung,
      autoRenameDoneFiles:
        payload.behavior?.autoRenameDoneFiles ?? current.behavior.autoRenameDoneFiles,
      splashStyle:
        payload.behavior?.splashStyle === 'kinetic-ring' ||
        payload.behavior?.splashStyle === 'riot-split'
          ? payload.behavior.splashStyle
          : current.behavior.splashStyle ?? 'riot-split',
      startMaximized:
        payload.behavior?.startMaximized ?? Boolean(current.behavior.startMaximized),
    },
  };

  cachedStartMaximized = Boolean(next.behavior.startMaximized);
  await writeStoredSettings(next);
  return toPublicSettings(next);
}

export async function uploadSignaturePng(sourcePath: string): Promise<AppSettings> {
  const targetPath = getSignatureTargetPath();
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.copyFile(sourcePath, targetPath);

  const current = await readStoredSettings();
  current.profile.signatureFilePath = targetPath;
  await writeStoredSettings(current);
  return toPublicSettings(current);
}

export async function removeSignaturePng(): Promise<AppSettings> {
  const current = await readStoredSettings();
  if (current.profile.signatureFilePath) {
    try {
      await fs.rm(current.profile.signatureFilePath, { force: true });
    } catch {
      // ignore
    }
  }
  current.profile.signatureFilePath = '';
  await writeStoredSettings(current);
  return toPublicSettings(current);
}

export async function getDecryptedApiKey(): Promise<string> {
  const stored = await readStoredSettings();
  return decryptSecret(stored.ai);
}
