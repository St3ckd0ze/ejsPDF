import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type {
  AppSettings,
  BillingHistoryEntry,
  BillingHistoryReceiptRecord,
  ReceiptBilledRef,
  RenamedReceiptPathInfo,
  UndoBillingResult,
} from '../types';
import {
  computeFileSha256,
  findReceiptMeta,
  readYearMeta,
  stripDonePrefix,
  writeYearMeta,
} from './metaStore';

export const BILLING_HISTORY_FILE = '.abrechnungen_history.json';
const MAX_HISTORY_ENTRIES = 200;

interface BillingHistoryFile {
  version: 1;
  entries: BillingHistoryEntry[];
}

export function resolveOutputBaseDir(settings: AppSettings, fallbackYearDirPath?: string): string {
  const configured = settings.outputDirRoot?.trim() || '_Fertige_Abrechnungen';
  if (path.isAbsolute(configured)) {
    return path.resolve(configured);
  }
  const base = settings.rootDir?.trim() || fallbackYearDirPath || process.cwd();
  return path.resolve(base, configured);
}

function getHistoryFilePath(settings: AppSettings, fallbackYearDirPath?: string): string {
  return path.join(resolveOutputBaseDir(settings, fallbackYearDirPath), BILLING_HISTORY_FILE);
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readHistoryFile(filePath: string): Promise<BillingHistoryEntry[]> {
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<BillingHistoryFile>;
    if (!Array.isArray(parsed.entries)) return [];
    return parsed.entries.filter(
      (entry): entry is BillingHistoryEntry =>
        Boolean(entry && typeof entry.id === 'string' && Array.isArray(entry.receipts)),
    );
  } catch {
    return [];
  }
}

async function writeHistoryFileAtomic(
  filePath: string,
  entries: BillingHistoryEntry[],
): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const suffix = `${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  const tmpPath = path.join(dir, `${BILLING_HISTORY_FILE}.${suffix}.tmp`);
  const payload: BillingHistoryFile = {
    version: 1,
    entries: entries.slice(0, MAX_HISTORY_ENTRIES),
  };
  await fs.writeFile(tmpPath, JSON.stringify(payload, null, 2), 'utf-8');
  await fs.rename(tmpPath, filePath);
}

async function resolveUniqueRestorePath(targetPath: string): Promise<string> {
  if (!(await fileExists(targetPath))) {
    return targetPath;
  }
  const dir = path.dirname(targetPath);
  const ext = path.extname(targetPath);
  const base = path.basename(targetPath, ext);
  let counter = 1;
  while (true) {
    const candidate = path.join(dir, `${base}_${counter}${ext}`);
    if (!(await fileExists(candidate))) {
      return candidate;
    }
    counter += 1;
  }
}

function removeOneMatchingBilledRef(
  billedIn: ReceiptBilledRef[] | undefined,
  entry: BillingHistoryEntry,
): ReceiptBilledRef[] {
  if (!billedIn || billedIn.length === 0) return [];
  const next = [...billedIn];
  let idx = next.findIndex(
    (ref) => ref.mode === entry.mode && ref.outputFileName === entry.pdfFileName,
  );
  if (idx < 0) {
    idx = next.findIndex((ref) => ref.mode === entry.mode);
  }
  if (idx >= 0) {
    next.splice(idx, 1);
  }
  return next;
}

export async function appendBillingHistoryEntry(
  settings: AppSettings,
  entry: BillingHistoryEntry,
): Promise<void> {
  const historyPath = getHistoryFilePath(settings, entry.yearDirPath || entry.receipts[0]?.yearDirPath);
  const existing = await readHistoryFile(historyPath);
  const deduped = existing.filter((e) => e.id !== entry.id);
  deduped.unshift(entry);
  await writeHistoryFileAtomic(historyPath, deduped);
}

export async function listBillingHistory(settings: AppSettings): Promise<BillingHistoryEntry[]> {
  if (!settings.rootDir?.trim() && !path.isAbsolute(settings.outputDirRoot?.trim() || '')) {
    return [];
  }
  const historyPath = getHistoryFilePath(settings);
  const entries = await readHistoryFile(historyPath);
  return Promise.all(
    entries.map(async (entry) => ({
      ...entry,
      pdfExists: entry.pdfPath ? await fileExists(entry.pdfPath) : false,
      excelExists: entry.excelPath ? await fileExists(entry.excelPath) : false,
    })),
  );
}

export async function undoBillingExport(
  historyId: string,
  settings: AppSettings,
  fallbackYearDirPath?: string,
): Promise<UndoBillingResult> {
  const historyPath = getHistoryFilePath(settings, fallbackYearDirPath);
  const entries = await readHistoryFile(historyPath);
  const entry = entries.find((e) => e.id === historyId);
  if (!entry) {
    throw new Error('Die ausgewählte Abrechnung wurde im Verlauf nicht mehr gefunden.');
  }

  // 1. Erzeugte PDF- & Excel-Dateien entfernen
  const deletedFiles: string[] = [];
  if (entry.pdfPath && (await fileExists(entry.pdfPath))) {
    await fs.rm(entry.pdfPath, { force: true });
    deletedFiles.push(entry.pdfPath);
  }
  if (entry.excelPath && (await fileExists(entry.excelPath))) {
    await fs.rm(entry.excelPath, { force: true });
    deletedFiles.push(entry.excelPath);
  }

  // 2. Belege nach Jahresordner gruppiert zurücksetzen
  const grouped = new Map<string, BillingHistoryReceiptRecord[]>();
  for (const rec of entry.receipts) {
    const list = grouped.get(rec.yearDirPath);
    if (list) list.push(rec);
    else grouped.set(rec.yearDirPath, [rec]);
  }

  let restoredReceiptsCount = 0;
  let renamedBackCount = 0;
  const restoredReceipts: RenamedReceiptPathInfo[] = [];
  const nowIso = new Date().toISOString();

  for (const [yearDirPath, records] of grouped.entries()) {
    const meta = await readYearMeta(yearDirPath);

    for (const rec of records) {
      let restoredRelative = rec.relativeToYearAfter;
      const afterFullPath = path.join(yearDirPath, rec.relativeToYearAfter);

      if (rec.wasRenamed && (await fileExists(afterFullPath))) {
        const desiredBeforePath = path.join(yearDirPath, rec.relativeToYearBefore);
        await fs.mkdir(path.dirname(desiredBeforePath), { recursive: true });
        const actualTargetPath = await resolveUniqueRestorePath(desiredBeforePath);
        await fs.rename(afterFullPath, actualTargetPath);
        restoredRelative = path.relative(yearDirPath, actualTargetPath).split(path.sep).join('/');
        renamedBackCount += 1;
        restoredReceipts.push({
          oldFilePath: afterFullPath,
          newFilePath: actualTargetPath,
          newFileName: path.basename(actualTargetPath),
          newRelativeToYear: restoredRelative,
        });
      }

      const finalFullPath = path.join(yearDirPath, restoredRelative);
      const currentSha = (await fileExists(finalFullPath))
        ? await computeFileSha256(finalFullPath)
        : rec.sha256;

      const existingMeta =
        findReceiptMeta(
          meta,
          rec.relativeToYearAfter,
          currentSha || rec.sha256,
          path.basename(rec.relativeToYearAfter),
          rec.bucket,
        ) ??
        findReceiptMeta(
          meta,
          rec.relativeToYearBefore,
          currentSha || rec.sha256,
          rec.originalFileName,
          rec.bucket,
        );

      if (existingMeta) {
        if (existingMeta.key !== restoredRelative) {
          delete meta.receipts[existingMeta.key];
        }
        const nextBilledIn = removeOneMatchingBilledRef(existingMeta.entry.billedIn, entry);
        const stillBilledInBaabOrBavo = nextBilledIn.some(
          (b) => b.mode === 'BAAB' || b.mode === 'BAVO',
        );
        const shouldRevertStatus =
          entry.mode === 'BAAB' ||
          entry.mode === 'BAVO' ||
          rec.bucket === 'OTHER' ||
          rec.bucket === 'LOOSE';

        const nextStatus =
          shouldRevertStatus && !stillBilledInBaabOrBavo
            ? rec.previousStatus
            : existingMeta.entry.status;
        const nextStatusExplicit =
          shouldRevertStatus && !stillBilledInBaabOrBavo
            ? rec.previousStatusExplicit
            : existingMeta.entry.statusExplicit;

        meta.receipts[restoredRelative] = {
          ...existingMeta.entry,
          relativeToYear: restoredRelative,
          originalFileName: stripDonePrefix(path.basename(restoredRelative)),
          sha256: currentSha || existingMeta.entry.sha256,
          billedIn: nextBilledIn,
          status: nextStatus,
          ...(nextStatusExplicit !== undefined
            ? { statusExplicit: nextStatusExplicit }
            : { statusExplicit: undefined }),
          updatedAt: nowIso,
        };
        restoredReceiptsCount += 1;
      }
    }

    if (
      entry.mode === 'QUITTUNG' &&
      entry.previousQuittungMeta &&
      entry.previousQuittungMeta.yearDirPath === yearDirPath
    ) {
      meta.quittungCreatedAt = entry.previousQuittungMeta.quittungCreatedAt;
      meta.quittungOutputFile = entry.previousQuittungMeta.quittungOutputFile;
      meta.quittungBilledCount = entry.previousQuittungMeta.quittungBilledCount;
    } else if (
      entry.mode === 'QUITTUNG' &&
      (!entry.yearDirPath || entry.yearDirPath === yearDirPath) &&
      meta.quittungOutputFile === entry.pdfFileName
    ) {
      meta.quittungCreatedAt = undefined;
      meta.quittungOutputFile = undefined;
      meta.quittungBilledCount = undefined;
    }

    await writeYearMeta(yearDirPath, meta);
  }

  // Falls Quittung ohne gruppierte Belege im Zielordner Metadaten gesetzt hatte:
  if (
    entry.mode === 'QUITTUNG' &&
    entry.previousQuittungMeta &&
    !grouped.has(entry.previousQuittungMeta.yearDirPath)
  ) {
    const meta = await readYearMeta(entry.previousQuittungMeta.yearDirPath);
    meta.quittungCreatedAt = entry.previousQuittungMeta.quittungCreatedAt;
    meta.quittungOutputFile = entry.previousQuittungMeta.quittungOutputFile;
    meta.quittungBilledCount = entry.previousQuittungMeta.quittungBilledCount;
    await writeYearMeta(entry.previousQuittungMeta.yearDirPath, meta);
  }

  // 3. Eintrag aus Historie entfernen
  const remaining = entries.filter((e) => e.id !== historyId);
  await writeHistoryFileAtomic(historyPath, remaining);

  return {
    historyId,
    restoredReceiptsCount,
    renamedBackCount,
    deletedFiles,
    restoredReceipts,
  };
}
