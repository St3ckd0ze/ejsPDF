import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { LoadedMediaResult } from '../types';
import { stripDonePrefix } from './metaStore';

export type HeicConverterFn = (options: {
  buffer: Buffer;
  format: 'JPEG' | 'PNG';
  quality?: number;
}) => Promise<Buffer | Uint8Array>;

const MAX_CACHE_ENTRIES = 60;
const mediaCache = new Map<string, LoadedMediaResult>();

export function isHeicFile(filePath: string): boolean {
  return path.extname(filePath).toLowerCase() === '.heic';
}

export function detectOutputMime(
  filePath: string,
): 'application/pdf' | 'image/jpeg' | 'image/png' {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.png') return 'image/png';
  return 'image/jpeg';
}

function getDefaultHeicConverter(): HeicConverterFn {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('heic-convert');
  return (typeof mod === 'function' ? mod : mod.default) as HeicConverterFn;
}

function setCachedEntry(key: string, value: LoadedMediaResult): void {
  if (mediaCache.has(key)) {
    mediaCache.delete(key);
  } else if (mediaCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = mediaCache.keys().next().value;
    if (oldestKey) {
      mediaCache.delete(oldestKey);
    }
  }
  mediaCache.set(key, value);
}

export function clearMediaCache(): void {
  mediaCache.clear();
}

async function resolveExistingMediaPath(
  filePath: string,
): Promise<{ resolved: string; stat: Awaited<ReturnType<typeof fs.stat>> }> {
  const resolved = path.resolve(filePath);
  try {
    const stat = await fs.stat(resolved);
    return { resolved, stat };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code !== 'ENOENT') throw err;

    const dir = path.dirname(resolved);
    const targetCleanName = stripDonePrefix(path.basename(resolved)).toLowerCase();
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    const match = entries.find(
      (ent) =>
        ent.isFile() && stripDonePrefix(ent.name).toLowerCase() === targetCleanName,
    );
    if (!match) {
      throw err;
    }

    const fallbackPath = path.join(dir, match.name);
    const stat = await fs.stat(fallbackPath);
    return { resolved: fallbackPath, stat };
  }
}

export async function loadMediaFile(
  filePath: string,
  converterOverride?: HeicConverterFn,
): Promise<LoadedMediaResult> {
  const { resolved, stat } = await resolveExistingMediaPath(filePath);
  const cacheKey = `${resolved}::${stat.mtimeMs}::${stat.size}`;

  const cached = mediaCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const rawBuffer = await fs.readFile(resolved);

  if (isHeicFile(resolved)) {
    const convert = converterOverride ?? getDefaultHeicConverter();
    const converted = await convert({
      buffer: rawBuffer,
      format: 'JPEG',
      quality: 0.9,
    });
    const bytes = converted instanceof Uint8Array ? new Uint8Array(converted) : new Uint8Array(converted);
    const result: LoadedMediaResult = {
      filePath: resolved,
      mimeType: 'image/jpeg',
      bytes,
      convertedFromHeic: true,
    };
    setCachedEntry(cacheKey, result);
    return result;
  }

  const result: LoadedMediaResult = {
    filePath: resolved,
    mimeType: detectOutputMime(resolved),
    bytes: new Uint8Array(rawBuffer.buffer, rawBuffer.byteOffset, rawBuffer.byteLength),
    convertedFromHeic: false,
  };
  setCachedEntry(cacheKey, result);
  return result;
}
