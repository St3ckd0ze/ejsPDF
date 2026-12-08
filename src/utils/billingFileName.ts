import type { BillingMode } from '../types/accounting';

export function sanitizeOutputFileBase(raw: string): string {
  return raw
    .replace(/\.(pdf|xlsx)$/i, '')
    .replace(/[/\\:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function parseSortableReceiptDate(raw: string): { sortKey: string; german: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const deMatch = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(trimmed);
  if (deMatch) {
    const day = deMatch[1].padStart(2, '0');
    const month = deMatch[2].padStart(2, '0');
    const year = deMatch[3];
    return {
      sortKey: `${year}-${month}-${day}`,
      german: `${day}.${month}.${year}`,
    };
  }

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    const year = isoMatch[1];
    const month = isoMatch[2].padStart(2, '0');
    const day = isoMatch[3].padStart(2, '0');
    return {
      sortKey: `${year}-${month}-${day}`,
      german: `${day}.${month}.${year}`,
    };
  }

  return null;
}

function formatTodayGerman(now = new Date()): string {
  const day = String(now.getDate()).padStart(2, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const year = now.getFullYear();
  return `${day}.${month}.${year}`;
}

export function buildSuggestedBillingFileName(params: {
  mode: BillingMode;
  projectDisplayName?: string;
  year?: string;
  receiptDates: string[];
  now?: Date;
}): string {
  const { mode, projectDisplayName, year, receiptDates, now = new Date() } = params;

  if (mode === 'BAAB') {
    const parsed = receiptDates
      .map(parseSortableReceiptDate)
      .filter((x): x is { sortKey: string; german: string } => x !== null)
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey));

    if (parsed.length === 0) {
      return `${formatTodayGerman(now)}_Barabrechnung`;
    }
    const earliest = parsed[0].german;
    const latest = parsed[parsed.length - 1].german;
    return earliest === latest
      ? `${earliest}_Barabrechnung`
      : `${earliest}-${latest}_Barabrechnung`;
  }

  const cleanYear = (year || String(now.getFullYear())).trim();
  const safeProject = sanitizeOutputFileBase(projectDisplayName || 'Projekt') || 'Projekt';
  return `${cleanYear}_fertige_Abrechnung_${safeProject}`;
}
