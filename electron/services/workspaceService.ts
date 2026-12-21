import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type {
  CategoryName,
  CreateProjectInput,
  CreateYearInput,
  ReceiptBucket,
  ReceiptMetaEntry,
  ReceiptMetaPatch,
  ReceiptStatus,
  ScannedProjectNode,
  ScannedReceiptItem,
  ScannedYearNode,
  SupportedFileType,
  WorkspaceScanResult,
} from '../types';
import {
  computeFileSha256,
  findReceiptMeta,
  readYearMeta,
  stripDonePrefix,
  writeYearMeta,
} from './metaStore';

export const DEFAULT_CATEGORIES: CategoryName[] = ['Freizeiten', 'Projekte', 'Seminare'];
export const CATEGORIES: CategoryName[] = DEFAULT_CATEGORIES;
export const OTHER_BUCKET_DIR = 'Andere Ausgaben';

function getBucketDirPath(yearDirPath: string, bucket: ReceiptBucket): string {
  if (bucket === 'BAAB') return path.join(yearDirPath, 'BAAB');
  if (bucket === 'BAVO') return path.join(yearDirPath, 'BAVO');
  if (bucket === 'OTHER') return path.join(yearDirPath, OTHER_BUCKET_DIR);
  return yearDirPath;
}

const DEFAULT_CATEGORY_ORDER = new Map(DEFAULT_CATEGORIES.map((c, idx) => [c.toLowerCase(), idx]));

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png']);

export type TrashHandler = (targetPath: string) => Promise<void>;

const defaultTrashHandler: TrashHandler = async (targetPath: string) => {
  await fs.rm(targetPath, { force: true });
};

export function parseProjectFolderName(folderName: string): {
  displayName: string;
  folderCostCenter: string;
} {
  const match = /^(.*?)\s+(\d+)\s*$/.exec(folderName.trim());
  if (match && match[1].trim()) {
    return {
      displayName: match[1].trim(),
      folderCostCenter: match[2].trim(),
    };
  }
  return {
    displayName: folderName.trim(),
    folderCostCenter: '',
  };
}

export function parseYearFolderName(folderName: string): {
  year: string;
  folderCostCenter: string;
} | null {
  const trimmed = folderName.trim();
  const simple = /^(\d{4})$/.exec(trimmed);
  if (simple) {
    return { year: simple[1], folderCostCenter: '' };
  }
  const withCostCenter = /^(\d{4})\s*(?:[-–]\s*|\s+)(\d+)$/.exec(trimmed);
  if (withCostCenter) {
    return { year: withCostCenter[1], folderCostCenter: withCostCenter[2] };
  }
  return null;
}

export function classifyReceiptFile(fileName: string): SupportedFileType | null {
  if (!fileName || fileName.startsWith('.')) return null;
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.pdf') return 'pdf';
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (ext === '.heic') return 'heic';
  return null;
}

async function existsAsDirectory(dirPath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(dirPath);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

function sanitizeSegment(raw: string): string {
  return raw
    .replace(/[/\\:*?"<>|]/g, ' ')
    .replace(/^\.+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function toPosixRelative(fromDir: string, fullPath: string): string {
  return path.relative(fromDir, fullPath).split(path.sep).join('/');
}

async function scanBucketDirectory(params: {
  dirPath: string;
  yearDirPath: string;
  bucket: ReceiptBucket;
  category: CategoryName;
  projectName: string;
  projectDisplayName: string;
  projectDirPath: string;
  year: string;
  yearCostCenter: string;
  yearMeta: Awaited<ReturnType<typeof readYearMeta>>;
}): Promise<ScannedReceiptItem[]> {
  const {
    dirPath,
    yearDirPath,
    bucket,
    category,
    projectName,
    projectDisplayName,
    projectDirPath,
    year,
    yearCostCenter,
    yearMeta,
  } = params;

  let entries;
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }

  const items: ScannedReceiptItem[] = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const fileType = classifyReceiptFile(entry.name);
    if (!fileType) continue;

    const fullPath = path.join(dirPath, entry.name);
    const relativeToYear = toPosixRelative(yearDirPath, fullPath);

    let stat;
    try {
      stat = await fs.stat(fullPath);
    } catch {
      continue;
    }

    const sha256 = await computeFileSha256(fullPath);
    const matched = findReceiptMeta(yearMeta, relativeToYear, sha256, entry.name, bucket);
    const metaEntry = matched?.entry;
    const fileContentChanged = Boolean(metaEntry?.sha256 && sha256 && metaEntry.sha256 !== sha256);

    let status: ReceiptStatus = 'open';
    if (metaEntry?.statusExplicit) {
      status = metaEntry.status;
    } else if (metaEntry?.status) {
      status = metaEntry.status;
    } else if (/^erledigt_/i.test(entry.name)) {
      status = 'done';
    }

    items.push({
      id: metaEntry?.id || `${yearDirPath}::${relativeToYear}`,
      filePath: fullPath,
      fileName: entry.name,
      relativeToYear,
      extension: path.extname(entry.name).toLowerCase(),
      fileType,
      sizeBytes: stat.size,
      mtimeMs: stat.mtimeMs,
      sha256,
      bucket,
      status,
      statusExplicit: Boolean(metaEntry?.statusExplicit),
      costCenter: metaEntry?.costCenter?.trim() || yearCostCenter,
      category,
      projectName,
      projectDisplayName,
      projectDirPath,
      year,
      yearDirPath,
      receiptDate: metaEntry?.receiptDate ?? '',
      purpose: metaEntry?.purpose ?? '',
      amount: metaEntry?.amount ?? null,
      aiExtracted: Boolean(metaEntry?.aiExtracted),
      stampPosition: metaEntry?.stampPosition ?? { xPercent: 72, yPercent: 4 },
      stampEnabled: metaEntry?.stampEnabled ?? true,
      extraStamps: Array.isArray(metaEntry?.extraStamps) ? metaEntry.extraStamps : [],
      coverBoxes: Array.isArray(metaEntry?.coverBoxes) ? metaEntry.coverBoxes : [],
      pageScaleMode: metaEntry?.pageScaleMode ?? 'receipt',
      billedIn: metaEntry?.billedIn ?? [],
      selectedPages: fileContentChanged ? undefined : metaEntry?.selectedPages,
      pageRotations: fileContentChanged ? undefined : metaEntry?.pageRotations,
    });
  }

  return items.sort((a, b) => a.fileName.localeCompare(b.fileName, 'de', { numeric: true }));
}

export async function scanWorkspace(
  rootDir: string,
  outputDirRoot = '_Fertige_Abrechnungen',
  quittungSubdir = 'Quittungen',
): Promise<WorkspaceScanResult> {
  const emptyResult: WorkspaceScanResult = {
    rootDir,
    exists: false,
    scannedAt: new Date().toISOString(),
    categories: [],
    categoryDirs: {},
    projects: [],
    openBaabReceipts: [],
    summary: {
      totalProjects: 0,
      totalOpenBaab: 0,
      totalOpenBavo: 0,
      totalOpenQuittungen: 0,
      totalDoneQuittungen: 0,
    },
  };

  if (!rootDir || !(await existsAsDirectory(rootDir))) {
    return emptyResult;
  }

  const resolvedRoot = path.resolve(rootDir);
  const resolvedOutputDir = path.isAbsolute(outputDirRoot)
    ? path.resolve(outputDirRoot)
    : path.resolve(resolvedRoot, outputDirRoot || '_Fertige_Abrechnungen');
  const outputBaseLower = path.basename(resolvedOutputDir).toLowerCase();

  let topLevelEntries;
  try {
    topLevelEntries = await fs.readdir(resolvedRoot, { withFileTypes: true });
  } catch {
    return emptyResult;
  }

  const discoveredCategories = topLevelEntries
    .filter((entry) => {
      if (!entry.isDirectory() || entry.name.startsWith('.')) return false;
      const lower = entry.name.toLowerCase();
      if (lower === '_papierkorb' || lower === outputBaseLower) return false;
      const full = path.resolve(resolvedRoot, entry.name);
      return full !== resolvedOutputDir;
    })
    .map((entry) => entry.name)
    .sort((a, b) => {
      const aDefault = DEFAULT_CATEGORY_ORDER.get(a.toLowerCase());
      const bDefault = DEFAULT_CATEGORY_ORDER.get(b.toLowerCase());
      if (aDefault !== undefined && bDefault !== undefined) return aDefault - bDefault;
      if (aDefault !== undefined) return -1;
      if (bDefault !== undefined) return 1;
      return a.localeCompare(b, 'de', { numeric: true });
    });

  const categories: string[] = [...discoveredCategories];
  const categoryDirs: Record<string, string> = {};
  const projects: ScannedProjectNode[] = [];
  const openBaabReceipts: ScannedReceiptItem[] = [];

  for (const category of categories) {
    const categoryDirPath = path.join(resolvedRoot, category);
    categoryDirs[category] = categoryDirPath;
    if (!(await existsAsDirectory(categoryDirPath))) {
      continue;
    }

    let projectEntries;
    try {
      projectEntries = await fs.readdir(categoryDirPath, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const projEntry of projectEntries) {
      if (!projEntry.isDirectory() || projEntry.name.startsWith('.')) continue;

      const projectDirPath = path.join(categoryDirPath, projEntry.name);
      const resolvedProjectPath = path.resolve(projectDirPath);
      if (
        resolvedProjectPath === resolvedOutputDir ||
        projEntry.name.toLowerCase() === outputBaseLower ||
        projEntry.name.toLowerCase() === '_papierkorb'
      ) {
        continue;
      }

      const projectParsed = parseProjectFolderName(projEntry.name);

      let yearEntries;
      try {
        yearEntries = await fs.readdir(projectDirPath, { withFileTypes: true });
      } catch {
        continue;
      }

      const years: ScannedYearNode[] = [];

      for (const yrEntry of yearEntries) {
        if (!yrEntry.isDirectory() || yrEntry.name.startsWith('.')) continue;
        const yearParsed = parseYearFolderName(yrEntry.name);
        if (!yearParsed) continue;

        const yearDirPath = path.join(projectDirPath, yrEntry.name);
        const yearMeta = await readYearMeta(yearDirPath);
        const yearCostCenter =
          yearMeta.costCenter?.trim() ||
          yearParsed.folderCostCenter ||
          projectParsed.folderCostCenter ||
          '';

        const baabDirPath = path.join(yearDirPath, 'BAAB');
        const bavoDirPath = path.join(yearDirPath, 'BAVO');
        const otherDirPath = path.join(yearDirPath, OTHER_BUCKET_DIR);
        const hasBaabDir = await existsAsDirectory(baabDirPath);
        const hasBavoDir = await existsAsDirectory(bavoDirPath);
        const hasOtherDir = await existsAsDirectory(otherDirPath);

        const [baabReceipts, bavoReceipts, otherReceipts, looseReceipts] = await Promise.all([
          hasBaabDir
            ? scanBucketDirectory({
                dirPath: baabDirPath,
                yearDirPath,
                bucket: 'BAAB',
                category,
                projectName: projEntry.name,
                projectDisplayName: projectParsed.displayName,
                projectDirPath,
                year: yearParsed.year,
                yearCostCenter,
                yearMeta,
              })
            : Promise.resolve([]),
          hasBavoDir
            ? scanBucketDirectory({
                dirPath: bavoDirPath,
                yearDirPath,
                bucket: 'BAVO',
                category,
                projectName: projEntry.name,
                projectDisplayName: projectParsed.displayName,
                projectDirPath,
                year: yearParsed.year,
                yearCostCenter,
                yearMeta,
              })
            : Promise.resolve([]),
          hasOtherDir
            ? scanBucketDirectory({
                dirPath: otherDirPath,
                yearDirPath,
                bucket: 'OTHER',
                category,
                projectName: projEntry.name,
                projectDisplayName: projectParsed.displayName,
                projectDirPath,
                year: yearParsed.year,
                yearCostCenter,
                yearMeta,
              })
            : Promise.resolve([]),
          scanBucketDirectory({
            dirPath: yearDirPath,
            yearDirPath,
            bucket: 'LOOSE',
            category,
            projectName: projEntry.name,
            projectDisplayName: projectParsed.displayName,
            projectDirPath,
            year: yearParsed.year,
            yearCostCenter,
            yearMeta,
          }),
        ]);

        const allReceipts = [...baabReceipts, ...bavoReceipts, ...otherReceipts, ...looseReceipts];
        const baabOpen = baabReceipts.filter((r) => r.status === 'open');
        const baabDone = baabReceipts.filter((r) => r.status === 'done');
        const bavoOpen = bavoReceipts.filter((r) => r.status === 'open');
        const bavoDone = bavoReceipts.filter((r) => r.status === 'done');

        const sumAmount = (items: ScannedReceiptItem[]) =>
          Math.round(
            items.reduce((s, r) => s + (typeof r.amount === 'number' ? r.amount : 0), 0) * 100,
          ) / 100;
        const baabTotalAmount = sumAmount(baabReceipts);
        const bavoTotalAmount = sumAmount(bavoReceipts);
        const otherTotalAmount = sumAmount([...otherReceipts, ...looseReceipts]);
        const totalAmount =
          Math.round((baabTotalAmount + bavoTotalAmount + otherTotalAmount) * 100) / 100;
        const unscannedCount = allReceipts.filter((r) => r.amount === null).length;

        const quittungOutputPath = yearMeta.quittungOutputFile
          ? path.join(resolvedOutputDir, quittungSubdir || 'Quittungen', yearMeta.quittungOutputFile)
          : undefined;

        let newReceiptsSinceQuittung = 0;
        if (yearMeta.quittungCreatedAt) {
          const hasAnyQuittungRef = allReceipts.some((r) =>
            r.billedIn.some((b) => b.mode === 'QUITTUNG'),
          );
          const createdMs = Date.parse(yearMeta.quittungCreatedAt);
          if (hasAnyQuittungRef) {
            newReceiptsSinceQuittung = allReceipts.filter((r) => {
              const inCurrent = r.billedIn.some(
                (b) =>
                  b.mode === 'QUITTUNG' &&
                  (!yearMeta.quittungOutputFile || b.outputFileName === yearMeta.quittungOutputFile),
              );
              if (inCurrent) return false;
              const inAny = r.billedIn.some((b) => b.mode === 'QUITTUNG');
              return !inAny || (Number.isFinite(createdMs) && r.mtimeMs > createdMs + 2000);
            }).length;
          } else if (Number.isFinite(createdMs)) {
            newReceiptsSinceQuittung = allReceipts.filter(
              (r) => r.mtimeMs > createdMs + 2000,
            ).length;
          }
        }

        openBaabReceipts.push(...baabOpen);

        years.push({
          year: yearParsed.year,
          yearDirPath,
          costCenter: yearCostCenter,
          bavoAdvanceAmount: yearMeta.bavoAdvanceAmount ?? null,
          hasBaabDir,
          hasBavoDir,
          hasOtherDir,
          baabOpenCount: baabOpen.length,
          baabDoneCount: baabDone.length,
          bavoOpenCount: bavoOpen.length,
          bavoDoneCount: bavoDone.length,
          otherCount: otherReceipts.length,
          looseCount: looseReceipts.length,
          quittungStatus: yearMeta.quittungCreatedAt ? 'done' : 'open',
          quittungCreatedAt: yearMeta.quittungCreatedAt,
          quittungOutputFile: yearMeta.quittungOutputFile,
          quittungOutputPath,
          quittungBilledCount: yearMeta.quittungBilledCount,
          newReceiptsSinceQuittung,
          unscannedCount,
          baabTotalAmount,
          bavoTotalAmount,
          otherTotalAmount,
          totalAmount,
          receipts: allReceipts,
        });
      }

      years.sort((a, b) => b.year.localeCompare(a.year, 'de', { numeric: true }));

      projects.push({
        id: resolvedProjectPath,
        category,
        folderName: projEntry.name,
        displayName: projectParsed.displayName,
        folderCostCenter: projectParsed.folderCostCenter,
        dirPath: projectDirPath,
        years,
      });
    }
  }

  projects.sort((a, b) => {
    const catDiff = categories.indexOf(a.category) - categories.indexOf(b.category);
    if (catDiff !== 0) return catDiff;
    return a.displayName.localeCompare(b.displayName, 'de', { numeric: true });
  });

  const summary = {
    totalProjects: projects.length,
    totalOpenBaab: openBaabReceipts.length,
    totalOpenBavo: projects.reduce(
      (sum, p) => sum + p.years.reduce((ySum, y) => ySum + y.bavoOpenCount, 0),
      0,
    ),
    totalOpenQuittungen: projects.reduce(
      (sum, p) =>
        sum + p.years.filter((y) => y.quittungStatus === 'open' && y.receipts.length > 0).length,
      0,
    ),
    totalDoneQuittungen: projects.reduce(
      (sum, p) => sum + p.years.filter((y) => y.quittungStatus === 'done').length,
      0,
    ),
  };

  return {
    rootDir: resolvedRoot,
    exists: true,
    scannedAt: new Date().toISOString(),
    categories,
    categoryDirs,
    projects,
    openBaabReceipts,
    summary,
  };
}

export async function createCategory(rootDir: string, name: string): Promise<string> {
  if (!rootDir?.trim()) {
    throw new Error('Bitte zuerst einen Arbeitsordner in den Einstellungen festlegen.');
  }
  const cleanName = sanitizeSegment(name);
  if (!cleanName) {
    throw new Error('Bitte einen gültigen Kategorienamen angeben.');
  }
  const lower = cleanName.toLowerCase();
  if (lower === '_papierkorb' || lower === '_fertige_abrechnungen' || cleanName.startsWith('_')) {
    throw new Error(`Der Name „${cleanName}“ ist reserviert und kann nicht als Kategorie verwendet werden.`);
  }

  const resolvedRoot = path.resolve(rootDir);
  const categoryDir = path.resolve(resolvedRoot, cleanName);
  if (!categoryDir.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error('Ungültiger Kategoriepfad.');
  }

  await fs.mkdir(categoryDir, { recursive: true });
  return cleanName;
}

export async function deleteCategory(rootDir: string, name: string): Promise<void> {
  if (!rootDir?.trim()) {
    throw new Error('Kein Arbeitsordner konfiguriert.');
  }
  const resolvedRoot = path.resolve(rootDir);
  const categoryDir = path.resolve(resolvedRoot, name);
  if (!categoryDir.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error('Ungültiger Kategoriepfad.');
  }

  if (!(await existsAsDirectory(categoryDir))) {
    return;
  }

  const entries = await fs.readdir(categoryDir, { withFileTypes: true });
  const meaningful = entries.filter(
    (entry) => entry.name !== '.DS_Store' && entry.name.toLowerCase() !== 'thumbs.db',
  );
  if (meaningful.length > 0) {
    throw new Error(
      `Die Kategorie „${name}“ enthält noch Projekte oder Dateien und kann erst entfernt werden, wenn sie leer ist.`,
    );
  }

  await fs.rm(categoryDir, { recursive: true, force: true });
}

export async function createProject(input: CreateProjectInput): Promise<void> {
  const cleanCategory = sanitizeSegment(input.category);
  const cleanName = sanitizeSegment(input.name);
  const cleanCc = sanitizeSegment(input.costCenter);
  const cleanYear = sanitizeSegment(input.year);

  if (!cleanCategory) {
    throw new Error('Bitte eine Kategorie angeben.');
  }
  if (!cleanName) {
    throw new Error('Bitte einen Projektnamen angeben.');
  }
  if (!/^\d{4}$/.test(cleanYear)) {
    throw new Error('Bitte ein gültiges 4-stelliges Jahr angeben (z. B. 2026).');
  }

  const folderName = cleanName;
  const yearFolderName = cleanCc ? `${cleanYear} - ${cleanCc}` : cleanYear;
  const projectDirPath = path.join(input.rootDir, cleanCategory, folderName);
  const yearDirPath = path.join(projectDirPath, yearFolderName);

  if (await existsAsDirectory(yearDirPath)) {
    throw new Error(`Der Ordner "${folderName}/${yearFolderName}" existiert bereits.`);
  }

  await fs.mkdir(path.join(yearDirPath, 'BAAB'), { recursive: true });
  await fs.mkdir(path.join(yearDirPath, OTHER_BUCKET_DIR), { recursive: true });
  if (input.includeBavo) {
    await fs.mkdir(path.join(yearDirPath, 'BAVO'), { recursive: true });
  }

  await writeYearMeta(yearDirPath, {
    version: 1,
    ...(cleanCc ? { costCenter: cleanCc } : {}),
    receipts: {},
  });
}

export async function createYear(input: CreateYearInput): Promise<void> {
  const cleanYear = sanitizeSegment(input.year);
  const cleanCc = sanitizeSegment(input.costCenter);

  if (!/^\d{4}$/.test(cleanYear)) {
    throw new Error('Bitte ein gültiges 4-stelliges Jahr angeben (z. B. 2027).');
  }

  const yearFolderName = cleanCc ? `${cleanYear} - ${cleanCc}` : cleanYear;
  const yearDirPath = path.join(input.projectDirPath, yearFolderName);
  if (await existsAsDirectory(yearDirPath)) {
    throw new Error(`Der Jahresordner "${yearFolderName}" existiert in diesem Projekt bereits.`);
  }

  await fs.mkdir(path.join(yearDirPath, 'BAAB'), { recursive: true });
  await fs.mkdir(path.join(yearDirPath, OTHER_BUCKET_DIR), { recursive: true });
  if (input.includeBavo) {
    await fs.mkdir(path.join(yearDirPath, 'BAVO'), { recursive: true });
  }

  await writeYearMeta(yearDirPath, {
    version: 1,
    ...(cleanCc ? { costCenter: cleanCc } : {}),
    receipts: {},
  });
}

export async function updateYearAdvanceAmount(
  yearDirPath: string,
  bavoAdvanceAmount: number | null,
): Promise<void> {
  const meta = await readYearMeta(yearDirPath);
  if (bavoAdvanceAmount === null || !Number.isFinite(bavoAdvanceAmount)) {
    meta.bavoAdvanceAmount = null;
  } else {
    meta.bavoAdvanceAmount = Math.round(bavoAdvanceAmount * 100) / 100;
  }
  await writeYearMeta(yearDirPath, meta);
}

export async function updateYearCostCenter(
  yearDirPath: string,
  costCenter: string,
): Promise<{ yearDirPath: string; costCenter: string }> {
  const cleanCc = sanitizeSegment(costCenter);
  const meta = await readYearMeta(yearDirPath);
  meta.costCenter = cleanCc;
  await writeYearMeta(yearDirPath, meta);

  let finalYearDirPath = path.resolve(yearDirPath);
  const currentBase = path.basename(finalYearDirPath);
  const parsed = parseYearFolderName(currentBase);
  if (parsed) {
    const desiredBase = cleanCc ? `${parsed.year} - ${cleanCc}` : parsed.year;
    if (desiredBase !== currentBase) {
      const candidatePath = path.join(path.dirname(finalYearDirPath), desiredBase);
      const targetExists = await fs
        .access(candidatePath)
        .then(() => true)
        .catch(() => false);
      if (!targetExists) {
        await fs.rename(finalYearDirPath, candidatePath);
        finalYearDirPath = candidatePath;
      }
    }
  }

  return { yearDirPath: finalYearDirPath, costCenter: cleanCc };
}

function resolveInsideYear(yearDirPath: string, relativeToYear: string): string {
  const resolvedYear = path.resolve(yearDirPath);
  const target = path.resolve(resolvedYear, relativeToYear);
  if (!target.startsWith(`${resolvedYear}${path.sep}`)) {
    throw new Error('Ungültiger Dateipfad außerhalb des Jahresordners.');
  }
  return target;
}

async function resolveUniqueFilePath(targetDir: string, desiredFileName: string): Promise<string> {
  const ext = path.extname(desiredFileName);
  const base = path.basename(desiredFileName, ext);
  let candidate = path.join(targetDir, desiredFileName);
  let counter = 1;

  while (true) {
    try {
      await fs.access(candidate);
      candidate = path.join(targetDir, `${base}_${counter}${ext}`);
      counter += 1;
    } catch {
      return candidate;
    }
  }
}

export async function renameReceiptFile(
  yearDirPath: string,
  relativeToYear: string,
  newFileName: string,
): Promise<string> {
  const cleanInput = sanitizeSegment(newFileName);
  if (!cleanInput) {
    throw new Error('Der neue Dateiname darf nicht leer sein.');
  }

  const oldFullPath = resolveInsideYear(yearDirPath, relativeToYear);
  const oldExt = path.extname(oldFullPath);
  const finalFileName = path.extname(cleanInput) ? cleanInput : `${cleanInput}${oldExt}`;
  const newFullPath = path.join(path.dirname(oldFullPath), finalFileName);

  if (oldFullPath === newFullPath) {
    return relativeToYear;
  }

  try {
    await fs.access(newFullPath);
    throw new Error(`Eine Datei mit dem Namen "${finalFileName}" existiert bereits.`);
  } catch (err) {
    if (err instanceof Error && err.message.includes('existiert bereits')) {
      throw err;
    }
  }

  await fs.rename(oldFullPath, newFullPath);

  const newRelative = toPosixRelative(yearDirPath, newFullPath);
  const meta = await readYearMeta(yearDirPath);
  const sha256 = await computeFileSha256(newFullPath);
  const existing = findReceiptMeta(
    meta,
    relativeToYear,
    sha256,
    path.basename(oldFullPath),
  );

  if (existing) {
    delete meta.receipts[existing.key];
    meta.receipts[newRelative] = {
      ...existing.entry,
      relativeToYear: newRelative,
      originalFileName: stripDonePrefix(finalFileName),
      sha256,
      updatedAt: new Date().toISOString(),
    };
    await writeYearMeta(yearDirPath, meta);
  }

  return newRelative;
}

export async function moveReceiptFile(
  yearDirPath: string,
  relativeToYear: string,
  targetBucket: ReceiptBucket,
): Promise<string> {
  const oldFullPath = resolveInsideYear(yearDirPath, relativeToYear);
  const targetDir = getBucketDirPath(yearDirPath, targetBucket);
  await fs.mkdir(targetDir, { recursive: true });

  const fileName = path.basename(oldFullPath);
  const intendedTarget = path.join(targetDir, fileName);
  if (path.resolve(oldFullPath) === path.resolve(intendedTarget)) {
    return relativeToYear;
  }

  const targetFullPath = await resolveUniqueFilePath(targetDir, fileName);
  await fs.rename(oldFullPath, targetFullPath);

  const newRelative = toPosixRelative(yearDirPath, targetFullPath);
  const meta = await readYearMeta(yearDirPath);
  const sha256 = await computeFileSha256(targetFullPath);
  const existing = findReceiptMeta(meta, relativeToYear, sha256, fileName);

  if (existing) {
    delete meta.receipts[existing.key];
    meta.receipts[newRelative] = {
      ...existing.entry,
      relativeToYear: newRelative,
      bucket: targetBucket,
      sha256,
      updatedAt: new Date().toISOString(),
    };
    await writeYearMeta(yearDirPath, meta);
  }

  return newRelative;
}

export async function deleteReceiptFile(
  yearDirPath: string,
  relativeToYear: string,
  trashFn: TrashHandler = defaultTrashHandler,
): Promise<void> {
  const fullPath = resolveInsideYear(yearDirPath, relativeToYear);
  const sha256 = await computeFileSha256(fullPath);
  const fileName = path.basename(fullPath);

  await trashFn(fullPath);

  const meta = await readYearMeta(yearDirPath);
  const existing = findReceiptMeta(meta, relativeToYear, sha256, fileName);
  if (existing) {
    delete meta.receipts[existing.key];
  } else {
    delete meta.receipts[relativeToYear];
  }
  await writeYearMeta(yearDirPath, meta);
}

function inferBucketFromRelative(relativeToYear: string): ReceiptBucket {
  const lower = relativeToYear.toLowerCase();
  if (lower.startsWith('baab/')) return 'BAAB';
  if (lower.startsWith('bavo/')) return 'BAVO';
  if (lower.startsWith('andere ausgaben/')) return 'OTHER';
  return 'LOOSE';
}

export async function setReceiptStatus(
  yearDirPath: string,
  relativeToYear: string,
  status: ReceiptStatus,
): Promise<void> {
  const fullPath = resolveInsideYear(yearDirPath, relativeToYear);
  const sha256 = await computeFileSha256(fullPath);
  const fileName = path.basename(fullPath);
  const bucket = inferBucketFromRelative(relativeToYear);

  const meta = await readYearMeta(yearDirPath);
  const existing = findReceiptMeta(meta, relativeToYear, sha256, fileName, bucket);
  const now = new Date().toISOString();

  if (existing) {
    if (existing.key !== relativeToYear) {
      delete meta.receipts[existing.key];
    }
    meta.receipts[relativeToYear] = {
      ...existing.entry,
      relativeToYear,
      bucket,
      sha256,
      status,
      statusExplicit: true,
      updatedAt: now,
    };
  } else {
    const newEntry: ReceiptMetaEntry = {
      id: `${bucket.toLowerCase()}_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
      relativeToYear,
      originalFileName: stripDonePrefix(fileName),
      sha256,
      bucket,
      status,
      statusExplicit: true,
      updatedAt: now,
    };
    meta.receipts[relativeToYear] = newEntry;
  }

  await writeYearMeta(yearDirPath, meta);
}

export async function addFilesToYearBucket(
  yearDirPath: string,
  bucket: ReceiptBucket,
  sourcePaths: string[],
): Promise<string[]> {
  const targetDir = getBucketDirPath(yearDirPath, bucket);
  await fs.mkdir(targetDir, { recursive: true });

  const addedPaths: string[] = [];
  for (const srcPath of sourcePaths) {
    if (!srcPath) continue;
    const fileName = path.basename(srcPath);
    if (!classifyReceiptFile(fileName)) continue;

    const destPath = await resolveUniqueFilePath(targetDir, fileName);
    await fs.copyFile(srcPath, destPath);
    addedPaths.push(destPath);
  }

  return addedPaths;
}

export async function updateReceiptsMeta(patches: ReceiptMetaPatch[]): Promise<void> {
  if (patches.length === 0) return;

  const groupedByYear = new Map<string, ReceiptMetaPatch[]>();
  for (const patch of patches) {
    const existingList = groupedByYear.get(patch.yearDirPath);
    if (existingList) {
      existingList.push(patch);
    } else {
      groupedByYear.set(patch.yearDirPath, [patch]);
    }
  }

  const now = new Date().toISOString();

  for (const [yearDirPath, yearPatches] of groupedByYear.entries()) {
    const meta = await readYearMeta(yearDirPath);

    for (const patch of yearPatches) {
      const fullPath = resolveInsideYear(yearDirPath, patch.relativeToYear);
      const fileName = path.basename(fullPath);
      const sha256 = await computeFileSha256(fullPath);
      const bucket = inferBucketFromRelative(patch.relativeToYear);
      const existing = findReceiptMeta(meta, patch.relativeToYear, sha256, fileName, bucket);

      if (existing && existing.key !== patch.relativeToYear) {
        delete meta.receipts[existing.key];
      }

      const prev: ReceiptMetaEntry = existing?.entry ?? {
        id: `${bucket.toLowerCase()}_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
        relativeToYear: patch.relativeToYear,
        originalFileName: stripDonePrefix(fileName),
        sha256,
        bucket,
        status: /^erledigt_/i.test(fileName) ? 'done' : 'open',
        updatedAt: now,
      };

      meta.receipts[patch.relativeToYear] = {
        ...prev,
        relativeToYear: patch.relativeToYear,
        bucket,
        sha256: sha256 || prev.sha256,
        ...(patch.receiptDate !== undefined ? { receiptDate: patch.receiptDate } : {}),
        ...(patch.purpose !== undefined ? { purpose: patch.purpose } : {}),
        ...(patch.amount !== undefined ? { amount: patch.amount } : {}),
        ...(patch.costCenter !== undefined ? { costCenter: patch.costCenter } : {}),
        ...(patch.stampPosition !== undefined ? { stampPosition: patch.stampPosition } : {}),
        ...(patch.stampEnabled !== undefined ? { stampEnabled: patch.stampEnabled } : {}),
        ...(patch.extraStamps !== undefined ? { extraStamps: patch.extraStamps } : {}),
        ...(patch.coverBoxes !== undefined ? { coverBoxes: patch.coverBoxes } : {}),
        ...(patch.pageScaleMode !== undefined ? { pageScaleMode: patch.pageScaleMode } : {}),
        ...(patch.selectedPages !== undefined ? { selectedPages: patch.selectedPages } : {}),
        ...(patch.pageRotations !== undefined ? { pageRotations: patch.pageRotations } : {}),
        ...(patch.aiExtracted !== undefined ? { aiExtracted: patch.aiExtracted } : {}),
        updatedAt: now,
      };
    }

    await writeYearMeta(yearDirPath, meta);
  }
}
