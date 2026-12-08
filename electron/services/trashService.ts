import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { CategoryName, ReceiptBucket, ReceiptMetaEntry, TrashItem } from '../types';
import {
  computeFileSha256,
  findReceiptMeta,
  readYearMeta,
  sanitizeReceiptEntry,
  stripDonePrefix,
  writeYearMeta,
} from './metaStore';

export const TRASH_DIR_NAME = '_Papierkorb';
const TRASH_INDEX_FILE = '.trash_index.json';

interface TrashIndexRecord extends TrashItem {
  savedMeta?: ReceiptMetaEntry;
}

interface TrashIndexFile {
  version: 1;
  items: TrashIndexRecord[];
}

function getTrashDir(rootDir: string): string {
  return path.join(path.resolve(rootDir), TRASH_DIR_NAME);
}

async function readTrashIndex(rootDir: string): Promise<TrashIndexFile> {
  const indexPath = path.join(getTrashDir(rootDir), TRASH_INDEX_FILE);
  try {
    const raw = await fs.readFile(indexPath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<TrashIndexFile>;
    return {
      version: 1,
      items: Array.isArray(parsed.items) ? parsed.items : [],
    };
  } catch {
    return { version: 1, items: [] };
  }
}

async function writeTrashIndex(rootDir: string, data: TrashIndexFile): Promise<void> {
  const trashDir = getTrashDir(rootDir);
  await fs.mkdir(trashDir, { recursive: true });
  const indexPath = path.join(trashDir, TRASH_INDEX_FILE);
  const tmpPath = path.join(
    trashDir,
    `${TRASH_INDEX_FILE}.${process.pid}.${Date.now()}.tmp`,
  );
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  await fs.rename(tmpPath, indexPath);
}

async function resolveUniqueFileInDir(dirPath: string, fileName: string): Promise<string> {
  const ext = path.extname(fileName);
  const base = path.basename(fileName, ext);
  let candidate = path.join(dirPath, fileName);
  let counter = 1;
  while (true) {
    try {
      await fs.access(candidate);
      candidate = path.join(dirPath, `${base}_${counter}${ext}`);
      counter += 1;
    } catch {
      return candidate;
    }
  }
}

function inferBucketFromRelative(relativeToYear: string): ReceiptBucket {
  const lower = relativeToYear.toLowerCase();
  if (lower.startsWith('baab/')) return 'BAAB';
  if (lower.startsWith('bavo/')) return 'BAVO';
  if (lower.startsWith('andere ausgaben/')) return 'OTHER';
  return 'LOOSE';
}

export async function moveFileToAppTrash(params: {
  rootDir: string;
  yearDirPath: string;
  relativeToYear: string;
  category?: CategoryName;
  projectDisplayName?: string;
  year?: string;
}): Promise<TrashItem> {
  const { rootDir, yearDirPath, relativeToYear } = params;
  const resolvedYear = path.resolve(yearDirPath);
  const fullPath = path.resolve(resolvedYear, relativeToYear);
  if (!fullPath.startsWith(`${resolvedYear}${path.sep}`)) {
    throw new Error('Ungültiger Dateipfad außerhalb des Jahresordners.');
  }

  const stat = await fs.stat(fullPath);
  const fileName = path.basename(fullPath);
  const sha256 = await computeFileSha256(fullPath);
  const bucket = inferBucketFromRelative(relativeToYear);

  const meta = await readYearMeta(resolvedYear);
  const existing = findReceiptMeta(meta, relativeToYear, sha256, fileName, bucket);

  const trashDir = getTrashDir(rootDir);
  await fs.mkdir(trashDir, { recursive: true });
  const id = `trash_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
  const destPath = await resolveUniqueFileInDir(trashDir, `${id}_${fileName}`);
  await fs.rename(fullPath, destPath);

  if (existing) {
    delete meta.receipts[existing.key];
  } else {
    delete meta.receipts[relativeToYear];
  }
  await writeYearMeta(resolvedYear, meta);

  const inferredYear = params.year || path.basename(resolvedYear).slice(0, 4);
  const inferredProject =
    params.projectDisplayName || path.basename(path.dirname(resolvedYear));
  const inferredCat = (params.category ??
    path.basename(path.dirname(path.dirname(resolvedYear)))) as CategoryName;

  const record: TrashIndexRecord = {
    id,
    trashedFileName: path.basename(destPath),
    originalFileName: fileName,
    originalYearDirPath: resolvedYear,
    originalRelativeToYear: relativeToYear,
    category: inferredCat || 'Sonstiges',
    projectDisplayName: inferredProject,
    year: inferredYear,
    bucket,
    sizeBytes: stat.size,
    deletedAt: new Date().toISOString(),
    savedMeta: existing?.entry,
  };

  const index = await readTrashIndex(rootDir);
  index.items.unshift(record);
  await writeTrashIndex(rootDir, index);

  const { savedMeta: _ignored, ...publicItem } = record;
  return publicItem;
}

export async function listTrashItems(rootDir: string): Promise<TrashItem[]> {
  if (!rootDir) return [];
  const trashDir = getTrashDir(rootDir);
  const index = await readTrashIndex(rootDir);

  // Prüfe, ob die Dateien noch im _Papierkorb existieren
  const validItems: TrashIndexRecord[] = [];
  let changed = false;

  for (const item of index.items) {
    try {
      await fs.access(path.join(trashDir, item.trashedFileName));
      validItems.push(item);
    } catch {
      changed = true;
    }
  }

  if (changed) {
    await writeTrashIndex(rootDir, { version: 1, items: validItems });
  }

  return validItems.map(({ savedMeta: _ignored, ...rest }) => rest);
}

export async function restoreTrashItem(rootDir: string, id: string): Promise<void> {
  const index = await readTrashIndex(rootDir);
  const idx = index.items.findIndex((item) => item.id === id);
  if (idx < 0) {
    throw new Error('Eintrag wurde im Papierkorb nicht gefunden.');
  }

  const record = index.items[idx];
  const trashDir = getTrashDir(rootDir);
  const trashedFullPath = path.join(trashDir, record.trashedFileName);

  const targetDir =
    record.bucket === 'LOOSE'
      ? record.originalYearDirPath
      : record.bucket === 'OTHER'
        ? path.join(record.originalYearDirPath, 'Andere Ausgaben')
        : path.join(record.originalYearDirPath, record.bucket);
  await fs.mkdir(targetDir, { recursive: true });

  const destPath = await resolveUniqueFileInDir(targetDir, record.originalFileName);
  await fs.rename(trashedFullPath, destPath);

  if (record.savedMeta) {
    const meta = await readYearMeta(record.originalYearDirPath);
    const newRel = path.relative(record.originalYearDirPath, destPath).split(path.sep).join('/');
    const { cleaned } = sanitizeReceiptEntry(record.savedMeta);
    meta.receipts[newRel] = {
      ...cleaned,
      relativeToYear: newRel,
      originalFileName: stripDonePrefix(path.basename(destPath)),
      updatedAt: new Date().toISOString(),
    };
    await writeYearMeta(record.originalYearDirPath, meta);
  }

  index.items.splice(idx, 1);
  await writeTrashIndex(rootDir, index);
}

export async function purgeTrashItem(rootDir: string, id: string): Promise<void> {
  const index = await readTrashIndex(rootDir);
  const idx = index.items.findIndex((item) => item.id === id);
  if (idx < 0) return;

  const record = index.items[idx];
  const trashedFullPath = path.join(getTrashDir(rootDir), record.trashedFileName);
  await fs.rm(trashedFullPath, { force: true });

  index.items.splice(idx, 1);
  await writeTrashIndex(rootDir, index);
}

export async function emptyTrash(rootDir: string): Promise<number> {
  if (!rootDir) return 0;
  const trashDir = getTrashDir(rootDir);
  const index = await readTrashIndex(rootDir);
  const count = index.items.length;

  for (const item of index.items) {
    await fs.rm(path.join(trashDir, item.trashedFileName), { force: true });
  }
  await writeTrashIndex(rootDir, { version: 1, items: [] });
  return count;
}
