import * as fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  COST_CENTER_REGISTRY_FILE,
  readCostCenterRegistry,
  saveCostCenterRegistry,
  syncRegistryFromWorkspace,
  upsertCostCenterInRegistry,
} from '../costCenterRegistryService';
import { createProject, createYear, scanWorkspace } from '../workspaceService';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ejspdf-cc-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0, tempDirs.length).map((d) => fs.rm(d, { recursive: true, force: true })),
  );
});

describe('costCenterRegistryService', () => {
  it('initialisiert leere .kostenstellen.json im Hauptordner und pflegt manuelle sowie automatische Einträge', async () => {
    const root = await makeTempDir();

    // Erster Aufruf legt versteckte, zunächst leere .kostenstellen.json ohne fest hinterlegte Vorlagen an
    const initial = await readCostCenterRegistry(root);
    expect(initial).toEqual([]);
    expect(existsSync(path.join(root, COST_CENTER_REGISTRY_FILE))).toBe(true);

    // Neues Projekt im Workspace anlegen und synchronisieren
    await createProject({
      rootDir: root,
      category: 'Projekte',
      name: 'Jugendcafé',
      costCenter: '11708999',
      year: '2026',
      includeBavo: false,
    });
    await createYear({
      projectDirPath: path.join(root, 'Projekte', 'Jugendcafé'),
      year: '2027',
      costCenter: '11709999',
      includeBavo: false,
    });

    const scan = await scanWorkspace(root);
    const synced = await syncRegistryFromWorkspace(root, scan.projects);

    expect(
      synced.some((e) => e.projectName === 'Jugendcafé' && e.year === '2026' && e.costCenter === '11708999'),
    ).toBe(true);
    expect(
      synced.some((e) => e.projectName === 'Jugendcafé' && e.year === '2027' && e.costCenter === '11709999'),
    ).toBe(true);

    // Bestehende Kostenstelle via Upsert aktualisieren
    await upsertCostCenterInRegistry(root, {
      category: 'Projekte',
      projectName: 'Jugendcafé',
      year: '2027',
      costCenter: '11707777',
    });

    const afterUpsert = await readCostCenterRegistry(root);
    const entry2027 = afterUpsert.find((e) => e.projectName === 'Jugendcafé' && e.year === '2027');
    expect(entry2027?.costCenter).toBe('11707777');

    // Manuelles Speichern / Filtern
    const filtered = afterUpsert.filter((e) => e.year === '2027');
    const saved = await saveCostCenterRegistry(root, filtered);
    expect(saved.every((e) => e.year === '2027')).toBe(true);
  });

  it('dedupliziert macOS NFD- und NFC-Schreibweisen auf einen einzigen NFC-Eintrag', async () => {
    const root = await makeTempDir();
    const nfcName = 'Café Joker'.normalize('NFC');
    const nfdName = 'Café Joker'.normalize('NFD');
    expect(nfcName).not.toBe(nfdName);

    const saved = await saveCostCenterRegistry(root, [
      {
        id: 'cc_nfc',
        category: 'Projekte',
        projectName: nfcName,
        year: '2026',
        costCenter: '11201000',
        updatedAt: '2026-12-22T00:00:00.000Z',
      },
      {
        id: 'cc_nfd',
        category: 'Projekte',
        projectName: nfdName,
        year: '2026',
        costCenter: '11201000',
        updatedAt: '2026-12-22T00:00:01.000Z',
      },
    ]);

    expect(saved).toHaveLength(1);
    expect(saved[0].projectName).toBe(nfcName);

    const synced = await syncRegistryFromWorkspace(root, [
      {
        id: 'proj_nfd',
        category: 'Projekte',
        name: nfdName,
        displayName: nfdName,
        dirPath: path.join(root, 'Projekte', nfdName),
        folderCostCenter: '',
        years: [
          {
            year: '2026',
            costCenter: '11201000',
            dirPath: path.join(root, 'Projekte', nfdName, '2026 - 11201000'),
            hasBaabDir: true,
            hasBavoDir: false,
            hasOtherDir: false,
            baabReceipts: [],
            bavoReceipts: [],
            otherReceipts: [],
            openBaabCount: 0,
            openBavoCount: 0,
            openOtherCount: 0,
            totalBaabAmount: 0,
            totalBavoAmount: 0,
            totalOtherAmount: 0,
            baabDone: false,
            bavoDone: false,
            receiptDone: false,
            bavoAdvanceAmount: 0,
          },
        ],
      },
    ]);

    expect(synced).toHaveLength(1);
    expect(synced[0].projectName).toBe(nfcName);
  });
});
