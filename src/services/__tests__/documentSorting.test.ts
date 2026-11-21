import { describe, expect, it } from 'vitest';
import type { DocumentItem } from '../../types/models';
import {
  buildDefaultExportFileName,
  formatBytes,
  sortDocuments,
} from '../documentSorting';

function makeDoc(partial: Partial<DocumentItem>): DocumentItem {
  return {
    id: partial.filePath ?? 'id',
    fileName: 'doc.pdf',
    filePath: '/tmp/doc.pdf',
    relativePath: 'doc.pdf',
    rootFolder: '/tmp',
    extension: '.pdf',
    fileType: 'pdf',
    sizeBytes: 1024,
    mtimeMs: 1000,
    pageCount: 1,
    pages: [{ pageNumber: 1, selected: true, rotation: 0 }],
    isExpanded: false,
    isLoadingPages: false,
    ...partial,
  };
}

describe('documentSorting helpers', () => {
  it('sortiert Dateinamen numerisch und case-insensitive', () => {
    const docs = [
      makeDoc({ id: '1', fileName: 'Rechnung_10.pdf' }),
      makeDoc({ id: '2', fileName: 'Rechnung_2.pdf' }),
      makeDoc({ id: '3', fileName: 'beleg_1.pdf' }),
    ];

    const sortedAsc = sortDocuments(docs, 'name', 'asc').map((d) => d.fileName);
    expect(sortedAsc).toEqual(['beleg_1.pdf', 'Rechnung_2.pdf', 'Rechnung_10.pdf']);

    const sortedDesc = sortDocuments(docs, 'name', 'desc').map((d) => d.fileName);
    expect(sortedDesc).toEqual(['Rechnung_10.pdf', 'Rechnung_2.pdf', 'beleg_1.pdf']);
  });

  it('sortiert nach Änderungsdatum', () => {
    const docs = [
      makeDoc({ id: '1', fileName: 'alt.pdf', mtimeMs: 100 }),
      makeDoc({ id: '2', fileName: 'neu.pdf', mtimeMs: 500 }),
    ];

    expect(sortDocuments(docs, 'date', 'desc').map((d) => d.fileName)).toEqual([
      'neu.pdf',
      'alt.pdf',
    ]);
  });

  it('lässt manuelle Sortierung unverändert', () => {
    const docs = [
      makeDoc({ id: '1', fileName: 'z.pdf' }),
      makeDoc({ id: '2', fileName: 'a.pdf' }),
    ];
    expect(sortDocuments(docs, 'manual', 'asc').map((d) => d.fileName)).toEqual(['z.pdf', 'a.pdf']);
  });

  it('formatiert Standard-Dateinamen mit Datum und Byte-Größen sauber', () => {
    const name = buildDefaultExportFileName(new Date(2026, 10, 21));
    expect(name).toBe('Zusammenfassung_2026-11-21.pdf');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
  });
});
