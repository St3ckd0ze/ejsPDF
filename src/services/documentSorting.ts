import type { DocumentItem, SortDirection, SortField } from '../types/models';

const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

export function sortDocuments(
  docs: DocumentItem[],
  field: SortField,
  direction: SortDirection,
): DocumentItem[] {
  if (field === 'manual') {
    return docs;
  }

  const factor = direction === 'asc' ? 1 : -1;
  return [...docs].sort((a, b) => {
    if (field === 'name') {
      return collator.compare(a.fileName, b.fileName) * factor;
    }
    if (field === 'date') {
      const diff = a.mtimeMs - b.mtimeMs;
      if (diff !== 0) return diff * factor;
      return collator.compare(a.fileName, b.fileName) * factor;
    }
    if (field === 'path') {
      const byRoot = collator.compare(a.rootFolder, b.rootFolder);
      if (byRoot !== 0) return byRoot * factor;
      return collator.compare(a.relativePath, b.relativePath) * factor;
    }
    return 0;
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export function formatDateShort(ms: number): string {
  if (!ms) return '–';
  return new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(ms));
}

export function buildDefaultExportFileName(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `Zusammenfassung_${year}-${month}-${day}.pdf`;
}
