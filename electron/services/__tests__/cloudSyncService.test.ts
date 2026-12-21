import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  detectCloudProvider,
  getCloudSyncStatus,
  isNextcloudConflictFile,
  isNextcloudPath,
  parseFileProviderEvaluateOutput,
  syncCloudWorkspace,
} from '../cloudSyncService';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ejspdf-cloudsync-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe('cloudSyncService', () => {
  it('erkennt macOS FileProvider, Windows Nextcloud und lokale Pfade', () => {
    expect(
      detectCloudProvider(
        '/Users/thomas/Library/CloudStorage/Nextcloud-evjugend.nextfiles.cloud-Thomas/Abrechnung',
        'darwin',
      ),
    ).toBe('macos-fileprovider');
    expect(detectCloudProvider('/Users/thomas/Documents/Abrechnung', 'darwin')).toBe('local');
    expect(detectCloudProvider('C:\\Users\\Flo\\Nextcloud\\Abrechnung', 'win32')).toBe(
      'windows-nextcloud',
    );
    expect(detectCloudProvider('C:\\Users\\Flo\\Documents\\Abrechnung', 'win32')).toBe('local');

    expect(
      isNextcloudPath(
        '/Users/thomas/Library/CloudStorage/Nextcloud-demo/Finanzen',
        'darwin',
      ),
    ).toBe(true);
    expect(isNextcloudPath('/Users/thomas/Documents/Lokal', 'darwin')).toBe(false);
  });

  it('erkennt Nextcloud-Konfliktdateien in verschiedenen Formaten', () => {
    expect(isNextcloudConflictFile('beleg (conflicted copy 2026-12-20).pdf')).toBe(true);
    expect(isNextcloudConflictFile('.abrechnung_meta_conflict-12345.json')).toBe(true);
    expect(isNextcloudConflictFile('Quittung Konfliktkopie.pdf')).toBe(true);
    expect(isNextcloudConflictFile('2026_Rechnung_Supermarkt.pdf')).toBe(false);
  });

  it('parst die Ausgabe von fileproviderctl evaluate zuverlässig', () => {
    const sample = `
      isDownloaded = 1;
      isDownloading = 0;
      isKeepDownloaded = 0;
      isMostRecentVersionDownloaded = 1;
      isRecursivelyDownloaded = 0;
      isSyncPaused = 0;
      isUploading = 1;
      hasUnresolvedConflicts = 0;
    `;
    expect(parseFileProviderEvaluateOutput(sample)).toEqual({
      syncPaused: false,
      isUploading: true,
      isDownloading: false,
      hasUnresolvedConflicts: false,
      keepDownloaded: false,
      recursivelyDownloaded: false,
      mostRecentDownloaded: true,
    });
  });

  it('inspiziert Ordner, erkennt Konflikte und materialisiert Metadaten bei syncCloudWorkspace', async () => {
    const root = await makeTempDir();
    const projectDir = path.join(root, 'Projekte', 'Cafe', '2026 - 11201000');
    const trashDir = path.join(root, '_Papierkorb');
    await fs.mkdir(projectDir, { recursive: true });
    await fs.mkdir(trashDir, { recursive: true });

    await fs.writeFile(path.join(root, '.kostenstellen.json'), '{"entries":[]}', 'utf-8');
    await fs.writeFile(
      path.join(projectDir, '.abrechnung_meta.json'),
      '{"version":1,"receipts":{}}',
      'utf-8',
    );
    await fs.writeFile(
      path.join(projectDir, 'beleg (conflicted copy 2026-12-19).pdf'),
      'dummy-pdf',
      'utf-8',
    );
    await fs.writeFile(
      path.join(trashDir, 'alt (conflicted copy 2026-12-01).pdf'),
      'ignored',
      'utf-8',
    );

    const status = await getCloudSyncStatus(root);
    expect(status.exists).toBe(true);
    expect(status.hasUnresolvedConflicts).toBe(true);
    expect(status.conflictFiles).toEqual([
      'Projekte/Cafe/2026 - 11201000/beleg (conflicted copy 2026-12-19).pdf',
    ]);

    const syncRes = await syncCloudWorkspace(root);
    expect(syncRes.enumeratedDirs).toBeGreaterThanOrEqual(4);
    expect(syncRes.materializedCount).toBeGreaterThanOrEqual(2);
    expect(syncRes.failedMaterializeCount).toBe(0);
    expect(syncRes.status.lastSyncedAt).toBeTruthy();
  });
});
