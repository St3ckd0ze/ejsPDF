import * as fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readYearMeta } from '../metaStore';
import {
  emptyTrash,
  listTrashItems,
  moveFileToAppTrash,
  purgeTrashItem,
  restoreTrashItem,
  TRASH_DIR_NAME,
} from '../trashService';
import { createProject, scanWorkspace, updateReceiptsMeta } from '../workspaceService';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ejspdf-trash-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0, tempDirs.length).map((d) => fs.rm(d, { recursive: true, force: true })),
  );
});

describe('trashService', () => {
  it('verschiebt Belege in _Papierkorb, ignoriert sie beim Scan, stellt Metadaten wieder her und leert den Papierkorb', async () => {
    const root = await makeTempDir();
    await createProject({
      rootDir: root,
      category: 'Freizeiten',
      name: 'Herbstcamp',
      costCenter: '11706002',
      year: '2026',
      includeBavo: false,
    });

    const yearDir = path.join(root, 'Freizeiten', 'Herbstcamp', '2026 - 11706002');
    const receiptA = path.join(yearDir, 'BAAB', 'bon_a.pdf');
    const receiptB = path.join(yearDir, 'BAAB', 'bon_b.pdf');
    await fs.writeFile(receiptA, 'pdf-a');
    await fs.writeFile(receiptB, 'pdf-b');

    await updateReceiptsMeta([
      {
        yearDirPath: yearDir,
        relativeToYear: 'BAAB/bon_a.pdf',
        receiptDate: '12.10.2026',
        purpose: 'Brötchen',
        amount: 14.5,
      },
    ]);

    const itemA = await moveFileToAppTrash({
      rootDir: root,
      yearDirPath: yearDir,
      relativeToYear: 'BAAB/bon_a.pdf',
      category: 'Freizeiten',
      projectDisplayName: 'Herbstcamp',
      year: '2026',
    });
    const itemB = await moveFileToAppTrash({
      rootDir: root,
      yearDirPath: yearDir,
      relativeToYear: 'BAAB/bon_b.pdf',
      category: 'Freizeiten',
      projectDisplayName: 'Herbstcamp',
      year: '2026',
    });

    expect(existsSync(receiptA)).toBe(false);
    expect(existsSync(path.join(root, TRASH_DIR_NAME, itemA.trashedFileName))).toBe(true);

    // _Papierkorb darf beim regulären Workspace-Scan nicht als Projekt erscheinen
    const scanDuringTrash = await scanWorkspace(root, '_Fertige_Abrechnungen');
    expect(scanDuringTrash.projects.some((p) => p.dirName === TRASH_DIR_NAME)).toBe(false);
    expect(scanDuringTrash.summary.totalOpenBaab).toBe(0);

    const listed = await listTrashItems(root);
    expect(listed.map((i) => i.originalFileName).sort()).toEqual(['bon_a.pdf', 'bon_b.pdf']);

    // bon_a wiederherstellen -> Datei und .abrechnung_meta.json müssen wieder da sein
    await restoreTrashItem(root, itemA.id);
    expect(existsSync(receiptA)).toBe(true);
    const metaAfterRestore = await readYearMeta(yearDir);
    expect(metaAfterRestore.receipts['BAAB/bon_a.pdf']?.purpose).toBe('Brötchen');
    expect(metaAfterRestore.receipts['BAAB/bon_a.pdf']?.amount).toBe(14.5);

    // Nur noch bon_b im Papierkorb
    expect((await listTrashItems(root)).map((i) => i.id)).toEqual([itemB.id]);

    // Endgültig löschen
    await purgeTrashItem(root, itemB.id);
    expect(await listTrashItems(root)).toHaveLength(0);
    expect(existsSync(path.join(root, TRASH_DIR_NAME, itemB.trashedFileName))).toBe(false);

    // Erneut ablegen & emptyTrash testen
    await moveFileToAppTrash({
      rootDir: root,
      yearDirPath: yearDir,
      relativeToYear: 'BAAB/bon_a.pdf',
    });
    expect(await listTrashItems(root)).toHaveLength(1);
    const removedCount = await emptyTrash(root);
    expect(removedCount).toBe(1);
    expect(await listTrashItems(root)).toHaveLength(0);
  });
});
