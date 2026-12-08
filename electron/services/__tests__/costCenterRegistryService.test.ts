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
  it('initialisiert .kostenstellen.json im Hauptordner und pflegt manuelle sowie automatische Einträge', async () => {
    const root = await makeTempDir();

    // Erster Aufruf legt versteckte .kostenstellen.json mit bekannten 2026/2027-Vorgaben an
    const initial = await readCostCenterRegistry(root);
    expect(initial.length).toBeGreaterThanOrEqual(16);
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
});
