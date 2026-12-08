import * as crypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { ReceiptBucket, ReceiptMetaEntry, YearMetaFile } from '../types';

export const META_FILE_NAME = '.abrechnung_meta.json';

export async function computeFileSha256(filePath: string): Promise<string> {
  try {
    const data = await fs.readFile(filePath);
    return crypto.createHash('sha256').update(data).digest('hex');
  } catch {
    return '';
  }
}

export function stripDonePrefix(fileName: string): string {
  return fileName.replace(/^erledigt_(?:\d{4}-\d{2}-\d{2}_)?/i, '');
}

export function sanitizeReceiptEntry(entry: ReceiptMetaEntry): {
  cleaned: ReceiptMetaEntry;
  hadLegacyFields: boolean;
} {
  const raw = entry as unknown as Record<string, unknown>;
  const hadLegacyFields = Object.prototype.hasOwnProperty.call(raw, 'categoryTag');
  if (!hadLegacyFields) {
    return { cleaned: entry, hadLegacyFields: false };
  }
  const { categoryTag: _removed, ...rest } = raw;
  return {
    cleaned: rest as unknown as ReceiptMetaEntry,
    hadLegacyFields: true,
  };
}

function sanitizeReceiptsMap(raw: unknown): {
  receipts: Record<string, ReceiptMetaEntry>;
  hadLegacyFields: boolean;
} {
  if (!raw || typeof raw !== 'object') {
    return { receipts: {}, hadLegacyFields: false };
  }

  let hadLegacyFields = false;
  const receipts: Record<string, ReceiptMetaEntry> = {};
  for (const [key, entry] of Object.entries(raw as Record<string, ReceiptMetaEntry>)) {
    if (!entry || typeof entry !== 'object') continue;
    const { cleaned, hadLegacyFields: entryLegacy } = sanitizeReceiptEntry(entry);
    if (entryLegacy) hadLegacyFields = true;
    receipts[key] = cleaned;
  }
  return { receipts, hadLegacyFields };
}

export async function readYearMeta(yearDirPath: string): Promise<YearMetaFile> {
  const metaPath = path.join(yearDirPath, META_FILE_NAME);
  try {
    const raw = await fs.readFile(metaPath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<YearMetaFile>;
    const { receipts, hadLegacyFields } = sanitizeReceiptsMap(parsed.receipts);
    const meta: YearMetaFile = {
      version: 1,
      costCenter: typeof parsed.costCenter === 'string' ? parsed.costCenter : undefined,
      bavoAdvanceAmount:
        typeof parsed.bavoAdvanceAmount === 'number' && Number.isFinite(parsed.bavoAdvanceAmount)
          ? parsed.bavoAdvanceAmount
          : parsed.bavoAdvanceAmount === null
            ? null
            : undefined,
      quittungCreatedAt:
        typeof parsed.quittungCreatedAt === 'string' ? parsed.quittungCreatedAt : undefined,
      quittungOutputFile:
        typeof parsed.quittungOutputFile === 'string' ? parsed.quittungOutputFile : undefined,
      quittungBilledCount:
        typeof parsed.quittungBilledCount === 'number' &&
        Number.isFinite(parsed.quittungBilledCount)
          ? parsed.quittungBilledCount
          : undefined,
      receipts,
    };
    if (hadLegacyFields) {
      try {
        await writeYearMeta(yearDirPath, meta);
      } catch {
        // Ignore write error during read-only scan; sanitized in memory regardless
      }
    }
    return meta;
  } catch {
    return {
      version: 1,
      receipts: {},
    };
  }
}

export async function writeYearMeta(yearDirPath: string, meta: YearMetaFile): Promise<void> {
  const metaPath = path.join(yearDirPath, META_FILE_NAME);
  const suffix = `${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  const tmpPath = path.join(yearDirPath, `${META_FILE_NAME}.${suffix}.tmp`);
  const { receipts } = sanitizeReceiptsMap(meta.receipts ?? {});
  const payload: YearMetaFile = {
    version: 1,
    ...(meta.costCenter !== undefined ? { costCenter: meta.costCenter } : {}),
    ...(meta.bavoAdvanceAmount !== undefined ? { bavoAdvanceAmount: meta.bavoAdvanceAmount } : {}),
    ...(meta.quittungCreatedAt ? { quittungCreatedAt: meta.quittungCreatedAt } : {}),
    ...(meta.quittungOutputFile ? { quittungOutputFile: meta.quittungOutputFile } : {}),
    ...(typeof meta.quittungBilledCount === 'number'
      ? { quittungBilledCount: meta.quittungBilledCount }
      : {}),
    receipts,
  };

  await fs.writeFile(tmpPath, JSON.stringify(payload, null, 2), 'utf-8');
  await fs.rename(tmpPath, metaPath);
}

export function findReceiptMeta(
  meta: YearMetaFile,
  relativeToYear: string,
  sha256: string,
  fileName: string,
  bucket?: ReceiptBucket,
): { key: string; entry: ReceiptMetaEntry } | undefined {
  const receipts = meta.receipts ?? {};

  if (receipts[relativeToYear]) {
    return { key: relativeToYear, entry: receipts[relativeToYear] };
  }

  // Fallback 1: Match über SHA-256 (übersteht Umbenennungen wie erledigt_<Datum>_...)
  if (sha256) {
    const entries = Object.entries(receipts);
    const sameBucket = bucket
      ? entries.find(([, entry]) => entry.sha256 === sha256 && entry.bucket === bucket)
      : undefined;
    if (sameBucket) {
      return { key: sameBucket[0], entry: sameBucket[1] };
    }
    const anyBucket = entries.find(([, entry]) => entry.sha256 === sha256);
    if (anyBucket) {
      return { key: anyBucket[0], entry: anyBucket[1] };
    }
  }

  // Fallback 2: Match über bereinigten Original-Dateinamen
  const normalizedTarget = stripDonePrefix(fileName);
  const entries = Object.entries(receipts);
  const byNameSameBucket = bucket
    ? entries.find(
        ([, entry]) =>
          entry.bucket === bucket && stripDonePrefix(entry.originalFileName) === normalizedTarget,
      )
    : undefined;
  if (byNameSameBucket) {
    return { key: byNameSameBucket[0], entry: byNameSameBucket[1] };
  }

  const byNameAny = entries.find(
    ([, entry]) => stripDonePrefix(entry.originalFileName) === normalizedTarget,
  );
  if (byNameAny) {
    return { key: byNameAny[0], entry: byNameAny[1] };
  }

  return undefined;
}
