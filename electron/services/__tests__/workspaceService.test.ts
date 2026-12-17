import * as fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readYearMeta } from '../metaStore';
import {
  addFilesToYearBucket,
  classifyReceiptFile,
  createCategory,
  createProject,
  createYear,
  deleteCategory,
  deleteReceiptFile,
  moveReceiptFile,
  parseProjectFolderName,
  parseYearFolderName,
  renameReceiptFile,
  scanWorkspace,
  setReceiptStatus,
  updateReceiptsMeta,
  updateYearAdvanceAmount,
  updateYearCostCenter,
} from '../workspaceService';

const tempDirs: string[] = [];

async function makeTempWorkspace(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ejspdf-ws-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0, tempDirs.length).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe('workspaceService helpers', () => {
  it('parst Projektnamen und unterschiedlich lange Kostenstellennummern korrekt', () => {
    expect(parseProjectFolderName('Segelfreizeit 4387598')).toEqual({
      displayName: 'Segelfreizeit',
      folderCostCenter: '4387598',
    });
    expect(parseProjectFolderName('WeihnachtsWochenende 38475987345')).toEqual({
      displayName: 'WeihnachtsWochenende',
      folderCostCenter: '38475987345',
    });
    expect(parseProjectFolderName('Projekt ohne Nummer')).toEqual({
      displayName: 'Projekt ohne Nummer',
      folderCostCenter: '',
    });
  });

  it('parst Jahresordner und klassifiziert unterstützte Belegdateien', () => {
    expect(parseYearFolderName('2026')).toEqual({ year: '2026', folderCostCenter: '' });
    expect(parseYearFolderName('2026 - 11706002')).toEqual({
      year: '2026',
      folderCostCenter: '11706002',
    });
    expect(parseYearFolderName('2027 11707005')).toEqual({
      year: '2027',
      folderCostCenter: '11707005',
    });
    expect(parseYearFolderName('BAAB')).toBeNull();

    expect(classifyReceiptFile('bon.pdf')).toBe('pdf');
    expect(classifyReceiptFile('foto.HEIC')).toBe('heic');
    expect(classifyReceiptFile('scan.jpeg')).toBe('image');
    expect(classifyReceiptFile('.DS_Store')).toBeNull();
    expect(classifyReceiptFile('notiz.txt')).toBeNull();
  });
});

describe('workspaceService scan & mutations', () => {
  it('erstellt Projekte & Jahre, ignoriert _Fertige_Abrechnungen und verwaltet Belege inkl. .abrechnung_meta.json', async () => {
    const root = await makeTempWorkspace();

    await createProject({
      rootDir: root,
      category: 'Freizeiten',
      name: 'Segeln',
      costCenter: '11706005',
      year: '2026',
      includeBavo: true,
    });

    const projectDir = path.join(root, 'Freizeiten', 'Segeln');
    let year2026Dir = path.join(projectDir, '2026 - 11706005');

    // _Fertige_Abrechnungen darf niemals gescannt werden
    await fs.mkdir(path.join(root, 'Freizeiten', '_Fertige_Abrechnungen', '2026', 'BAAB'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(root, 'Freizeiten', '_Fertige_Abrechnungen', '2026', 'BAAB', 'alt.pdf'),
      'dummy-output',
    );

    // Beispiel-Belege direkt in BAAB, BAVO und LOOSE anlegen
    await fs.writeFile(path.join(year2026Dir, 'BAAB', 'rechnung_rewe.pdf'), 'rewe-pdf-bytes');
    await fs.writeFile(
      path.join(year2026Dir, 'BAAB', 'erledigt_2026-10-10_alt.jpg'),
      'alt-jpg-bytes',
    );
    await fs.writeFile(path.join(year2026Dir, 'BAVO', 'foto_bon.HEIC'), 'heic-bytes');
    await fs.writeFile(path.join(year2026Dir, 'busrechnung.pdf'), 'bus-bytes');
    await fs.writeFile(path.join(year2026Dir, '.DS_Store'), 'junk');

    let scan = await scanWorkspace(root, '_Fertige_Abrechnungen');
    expect(scan.exists).toBe(true);
    expect(scan.projects).toHaveLength(1);
    expect(scan.projects[0].displayName).toBe('Segeln');
    expect(scan.summary.totalOpenBaab).toBe(1);
    expect(scan.summary.totalOpenBavo).toBe(1);

    const yr = scan.projects[0].years[0];
    expect(yr.costCenter).toBe('11706005');
    expect(yr.hasOtherDir).toBe(true);
    expect(yr.baabOpenCount).toBe(1);
    expect(yr.baabDoneCount).toBe(1);
    expect(yr.bavoOpenCount).toBe(1);
    expect(yr.otherCount).toBe(0);
    expect(yr.looseCount).toBe(1);

    // Status manuell zurücksetzen auf einer erledigt_-Datei -> muss 'open' bleiben
    await setReceiptStatus(year2026Dir, 'BAAB/erledigt_2026-10-10_alt.jpg', 'open');
    scan = await scanWorkspace(root, '_Fertige_Abrechnungen');
    expect(scan.projects[0].years[0].baabOpenCount).toBe(2);

    // Umbenennen (ohne Endung -> behält .pdf)
    const renamedRel = await renameReceiptFile(
      year2026Dir,
      'BAAB/rechnung_rewe.pdf',
      'REWE_Einkauf',
    );
    expect(renamedRel).toBe('BAAB/REWE_Einkauf.pdf');

    // Verschieben nach Andere Ausgaben (OTHER) & LOOSE
    const otherRel = await moveReceiptFile(year2026Dir, renamedRel, 'OTHER');
    expect(otherRel).toBe('Andere Ausgaben/REWE_Einkauf.pdf');
    const movedRel = await moveReceiptFile(year2026Dir, otherRel, 'LOOSE');
    expect(movedRel).toBe('REWE_Einkauf.pdf');

    // Kostenstelle für Jahr überschreiben -> benennt Jahresordner mit neuer KSt um
    const updatedCc = await updateYearCostCenter(year2026Dir, '99999999');
    expect(path.basename(updatedCc.yearDirPath)).toBe('2026 - 99999999');
    year2026Dir = updatedCc.yearDirPath;
    const metaAfterUpdate = await readYearMeta(year2026Dir);
    expect(metaAfterUpdate.costCenter).toBe('99999999');

    // Datei löschen
    await deleteReceiptFile(year2026Dir, movedRel);
    expect(existsSync(path.join(year2026Dir, 'REWE_Einkauf.pdf'))).toBe(false);

    // Zweites Jahr 2027 anlegen
    await createYear({
      projectDirPath: projectDir,
      year: '2027',
      costCenter: '11707005',
      includeBavo: false,
    });

    const year2027Dir = path.join(projectDir, '2027 - 11707005');

    // Datei über addFilesToYearBucket hinzufügen
    const externalFile = path.join(root, 'quelle.png');
    await fs.writeFile(externalFile, 'png-bytes');
    const added = await addFilesToYearBucket(year2027Dir, 'BAAB', [externalFile]);
    expect(added).toHaveLength(1);

    scan = await scanWorkspace(root, '_Fertige_Abrechnungen');
    expect(scan.projects[0].years.map((y) => y.year)).toEqual(['2027', '2026']);
    expect(scan.projects[0].years[0].costCenter).toBe('11707005');
    expect(scan.projects[0].years[0].baabOpenCount).toBe(1);

    // Meilenstein 2 + 6: Metadaten-Batch, Barvorschuss & Summenberechnung pro Jahr
    await updateYearAdvanceAmount(year2026Dir, 300);
    await updateReceiptsMeta([
      {
        yearDirPath: year2026Dir,
        relativeToYear: 'BAVO/foto_bon.HEIC',
        receiptDate: '19.10.2026',
        purpose: 'Verpflegung Segeln',
        amount: 42.51,
        costCenter: '11706005',
        stampEnabled: false,
        coverBoxes: [
          {
            id: 'cov_1',
            page: 1,
            xPercent: 10,
            yPercent: 20,
            widthPercent: 30,
            heightPercent: 8,
            color: '#e2e8f0',
          },
        ],
      },
      {
        yearDirPath: year2027Dir,
        relativeToYear: 'BAAB/quelle.png',
        receiptDate: '05.05.2027',
        purpose: 'Material 2027',
        amount: 19.99,
      },
    ]);

    scan = await scanWorkspace(root, '_Fertige_Abrechnungen');
    const proj2026 = scan.projects[0].years.find((y) => y.year === '2026')!;
    const preloadedBavo = proj2026.receipts.find((r) => r.relativeToYear === 'BAVO/foto_bon.HEIC')!;
    expect(preloadedBavo.receiptDate).toBe('19.10.2026');
    expect(preloadedBavo.purpose).toBe('Verpflegung Segeln');
    expect(preloadedBavo.amount).toBe(42.51);
    expect(preloadedBavo.stampEnabled).toBe(false);
    expect(preloadedBavo.coverBoxes).toHaveLength(1);
    expect(proj2026.bavoAdvanceAmount).toBe(300);
    expect(proj2026.bavoTotalAmount).toBe(42.51);
    expect(proj2026.totalAmount).toBe(42.51);

    const proj2027 = scan.projects[0].years.find((y) => y.year === '2027')!;
    const preloaded2027 = proj2027.receipts.find((r) => r.relativeToYear === 'BAAB/quelle.png')!;
    expect(preloaded2027.amount).toBe(19.99);
    expect(preloaded2027.costCenter).toBe('11707005');
    expect(proj2027.hasOtherDir).toBe(true);
  });

  it('bereinigt Altlast-Feld categoryTag automatisch aus bestehenden .abrechnung_meta.json-Dateien beim Scan', async () => {
    const root = await makeTempWorkspace();
    await createProject({
      rootDir: root,
      category: 'Freizeiten',
      name: 'Altbestand',
      costCenter: '11706001',
      year: '2026',
      includeBavo: false,
    });

    const yearDir = path.join(root, 'Freizeiten', 'Altbestand', '2026 - 11706001');
    await fs.writeFile(path.join(yearDir, 'BAAB', 'aldi.pdf'), 'aldi-pdf');
    await fs.writeFile(
      path.join(yearDir, '.abrechnung_meta.json'),
      JSON.stringify(
        {
          version: 1,
          receipts: {
            'BAAB/aldi.pdf': {
              id: 'baab_legacy_1',
              relativeToYear: 'BAAB/aldi.pdf',
              originalFileName: 'aldi.pdf',
              sha256: '',
              bucket: 'BAAB',
              receiptDate: '14.10.2026',
              purpose: 'ALDI Verpflegung',
              categoryTag: 'Lebensmittel',
              amount: 88.2,
              status: 'open',
              updatedAt: '2026-10-14T10:00:00.000Z',
            },
          },
        },
        null,
        2,
      ),
      'utf-8',
    );

    const scan = await scanWorkspace(root, '_Fertige_Abrechnungen');
    const scannedItem = scan.projects[0].years[0].receipts[0];
    expect(scannedItem.purpose).toBe('ALDI Verpflegung');
    expect('categoryTag' in scannedItem).toBe(false);

    const rewrittenRaw = await fs.readFile(path.join(yearDir, '.abrechnung_meta.json'), 'utf-8');
    expect(rewrittenRaw).not.toContain('categoryTag');
    const parsedMeta = await readYearMeta(yearDir);
    expect(parsedMeta.receipts['BAAB/aldi.pdf']?.purpose).toBe('ALDI Verpflegung');
  });

  it('erstellt und entfernt benutzerdefinierte Kategorien dynamisch und schützt nicht-leere Kategorien', async () => {
    const root = await makeTempWorkspace();

    const catName = await createCategory(root, 'Jugendgruppen');
    expect(catName).toBe('Jugendgruppen');

    let scan = await scanWorkspace(root, '_Fertige_Abrechnungen');
    expect(scan.categories).toContain('Jugendgruppen');
    expect(scan.categoryDirs.Jugendgruppen).toBe(path.join(root, 'Jugendgruppen'));

    await createProject({
      rootDir: root,
      category: 'Jugendgruppen',
      name: 'TeensClub',
      costCenter: '11708001',
      year: '2026',
      includeBavo: false,
    });

    scan = await scanWorkspace(root, '_Fertige_Abrechnungen');
    expect(scan.projects.map((p) => p.category)).toContain('Jugendgruppen');

    // Nicht-leere Kategorie darf nicht gelöscht werden
    await expect(deleteCategory(root, 'Jugendgruppen')).rejects.toThrow('noch Projekte oder Dateien');

    // Neue leere Kategorie anlegen & erfolgreich entfernen
    await createCategory(root, 'TempKategorie');
    expect((await scanWorkspace(root, '_Fertige_Abrechnungen')).categories).toContain('TempKategorie');
    await deleteCategory(root, 'TempKategorie');
    expect((await scanWorkspace(root, '_Fertige_Abrechnungen')).categories).not.toContain('TempKategorie');
  });

  it('scannt den realen Beispiele/Abrechnung Ordner fehlerfrei falls vorhanden', async () => {
    const exampleRoot = '/Users/thomas/Documents/Playground/ejs/ejsPDF/Beispiele/Abrechnung';
    if (!existsSync(exampleRoot)) return;

    const result = await scanWorkspace(exampleRoot, '_Fertige_Abrechnungen');
    expect(result.exists).toBe(true);
    expect(result.projects.length).toBeGreaterThanOrEqual(3);
  });

  it('setzt veraltete Seitenrotationen zurück wenn sich der Datei-Inhalt (SHA-256) durch Bearbeitung geändert hat', async () => {
    const root = await makeTempWorkspace();
    await createProject({
      rootDir: root,
      category: 'Freizeiten',
      name: 'TestRot',
      costCenter: '11706001',
      year: '2026',
      includeBavo: false,
    });

    const yearDir = path.join(root, 'Freizeiten', 'TestRot', '2026 - 11706001');
    const pdfPath = path.join(yearDir, 'BAAB', 'bon.pdf');
    await fs.writeFile(pdfPath, 'old-pdf-content');

    await updateReceiptsMeta([
      {
        yearDirPath: yearDir,
        relativeToYear: 'BAAB/bon.pdf',
        receiptDate: '12.12.2026',
        purpose: 'Testbon',
        amount: 15.5,
        pageRotations: { 1: 90 },
        selectedPages: [1],
      },
    ]);

    let scan = await scanWorkspace(root, '_Fertige_Abrechnungen');
    expect(scan.projects[0].years[0].receipts[0].pageRotations).toEqual({ 1: 90 });

    // Datei wird z. B. im PDF-Werkzeug neu gespeichert/überschrieben
    await fs.writeFile(pdfPath, 'updated-rotated-pdf-content');
    scan = await scanWorkspace(root, '_Fertige_Abrechnungen');
    const refreshed = scan.projects[0].years[0].receipts[0];
    expect(refreshed.pageRotations).toBeUndefined();
    expect(refreshed.selectedPages).toBeUndefined();
    expect(refreshed.receiptDate).toBe('12.12.2026');
    expect(refreshed.purpose).toBe('Testbon');
    expect(refreshed.amount).toBe(15.5);
  });
});
