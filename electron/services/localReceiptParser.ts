import * as path from 'node:path';

export interface LocalReceiptParseResult {
  receiptDate: string;
  purpose: string;
  amount: number | null;
}

const KNOWN_MERCHANTS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bmetro\b/i, label: 'METRO' },
  { pattern: /\baldi\b/i, label: 'ALDI' },
  { pattern: /\blidl\b/i, label: 'Lidl' },
  { pattern: /\brewe\b/i, label: 'REWE' },
  { pattern: /\bedeka\b/i, label: 'EDEKA' },
  { pattern: /\bhit\b/i, label: 'HIT' },
  { pattern: /\bkaufland\b/i, label: 'Kaufland' },
  { pattern: /\bpenny\b/i, label: 'PENNY' },
  { pattern: /\bnetto\b/i, label: 'Netto' },
  { pattern: /\bdm[-\s]?drogerie|dm\s+markt\b/i, label: 'dm' },
  { pattern: /\brossmann\b/i, label: 'Rossmann' },
  { pattern: /\bdeiters\b/i, label: 'Deiters' },
  { pattern: /\bobi\b/i, label: 'OBI' },
  { pattern: /\bbauhaus\b/i, label: 'BAUHAUS' },
  { pattern: /\bhornbach\b/i, label: 'HORNBACH' },
  { pattern: /\btoom\b/i, label: 'toom Baumarkt' },
  { pattern: /\bdecathlon\b/i, label: 'Decathlon' },
  { pattern: /\bikea\b/i, label: 'IKEA' },
  { pattern: /\baction\b/i, label: 'Action' },
  { pattern: /\btedi\b/i, label: 'TEDi' },
  { pattern: /\bmüller\b/i, label: 'Müller' },
  { pattern: /\bamazon\b/i, label: 'Amazon' },
  { pattern: /\bthalia\b/i, label: 'Thalia' },
  { pattern: /\bmaye?rsche\b/i, label: 'Mayersche' },
  { pattern: /\baral\b/i, label: 'Aral Tankstelle' },
  { pattern: /\bshell\b/i, label: 'Shell Tankstelle' },
  { pattern: /\btotalenergies\b/i, label: 'TotalEnergies Tankstelle' },
  { pattern: /\besso\b/i, label: 'Esso Tankstelle' },
  { pattern: /\bjet\b/i, label: 'JET Tankstelle' },
  { pattern: /\bdeutsche bahn|\bdb\s+fernverkehr|\bdb\s+regio/i, label: 'Deutsche Bahn' },
];

const TRAP_LINE_REGEX =
  /(zwischensumme|übertrag|mwst|mehrwertsteuer|\bust\b|steuerbetrag|rückgeld|gegeben|wechselgeld|bar\s+gegeben|rabatt|skonto|ersparnis|pfand|\bnetto(?:summe|betrag)?\b)/i;

const HIGH_TOTAL_LABEL_REGEX =
  /(gesamtbetrag|endbetrag|rechnungsbetrag|zu\s*zahlen|zahlbetrag|gesamtsumme|summe\s*eur|summe\s*€|bruttobetrag|gesamt\s*eur|gesamt\s*€|\bgesamt\b)/i;

const MEDIUM_TOTAL_LABEL_REGEX =
  /(summe|betrag|\btotal\b|ec-cash|kartenzahlung|barzahlung|brutto|rechnungssumme)/i;

function normalizeParsedAmountToken(rawToken: string): number | null {
  const cleaned = rawToken.replace(/[€EUR\s]/gi, '').trim();
  if (!cleaned) return null;

  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    // Deutsches Tausender-Format 1.234,56 -> 1234.56
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.');
  }

  const num = Number(normalized);
  if (!Number.isFinite(num) || num <= 0 || num > 100000) return null;
  return Math.round(num * 100) / 100;
}

function extractAmountsFromLine(line: string): number[] {
  const matches: number[] = [];
  const regex = /(?:^|[\s:=(])(-?\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}|\d+\.\d{2})(?=$|[\s€eE);*])/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(line)) !== null) {
    if (m[1].startsWith('-')) continue;
    const val = normalizeParsedAmountToken(m[1]);
    if (val !== null) {
      matches.push(val);
    }
  }
  return matches;
}

function extractDateFromText(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const prioritized = [...lines].sort((a, b) => {
    const aScore = /(rechnungsdatum|belegdatum|kaufdatum|datum|vom)\b/i.test(a) ? 0 : 1;
    const bScore = /(rechnungsdatum|belegdatum|kaufdatum|datum|vom)\b/i.test(b) ? 0 : 1;
    return aScore - bScore;
  });

  for (const line of prioritized) {
    const de4 = /\b(0?[1-9]|[12]\d|3[01])\.(0?[1-9]|1[0-2])\.(19\d{2}|20\d{2})\b/.exec(line);
    if (de4) {
      return `${de4[1].padStart(2, '0')}.${de4[2].padStart(2, '0')}.${de4[3]}`;
    }

    const iso = /\b(19\d{2}|20\d{2})-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])\b/.exec(line);
    if (iso) {
      return `${iso[3].padStart(2, '0')}.${iso[2].padStart(2, '0')}.${iso[1]}`;
    }

    const de2 = /\b(0?[1-9]|[12]\d|3[01])\.(0?[1-9]|1[0-2])\.(\d{2})\b/.exec(line);
    if (de2) {
      const yy = Number(de2[3]);
      const fullYear = yy <= 50 ? 2000 + yy : 1900 + yy;
      return `${de2[1].padStart(2, '0')}.${de2[2].padStart(2, '0')}.${fullYear}`;
    }
  }

  return '';
}

function inferPurposeFromTextAndFilename(text: string, fileName?: string): string {
  const combined = `${fileName ?? ''}\n${text.slice(0, 1500)}`;
  for (const merchant of KNOWN_MERCHANTS) {
    if (merchant.pattern.test(combined)) {
      return `Einkauf / Beleg (${merchant.label})`;
    }
  }

  if (fileName) {
    const stem = path
      .basename(fileName, path.extname(fileName))
      .replace(/^erledigt_(?:\d{4}-\d{2}-\d{2}_)?/i, '')
      .replace(/[_-]+/g, ' ')
      .trim();
    if (stem.length >= 2) {
      return stem.slice(0, 65);
    }
  }

  return '';
}

/**
 * Deterministischer Offline-Parser für deutsche Rechnungen & Kassenbons (Fallback bei 503/429/Timeout).
 */
export function parseGermanReceiptTextLocally(
  text: string,
  fileName?: string,
): LocalReceiptParseResult {
  const cleanText = (text ?? '').trim();
  if (!cleanText) {
    return {
      receiptDate: '',
      purpose: inferPurposeFromTextAndFilename('', fileName),
      amount: null,
    };
  }

  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  interface Candidate {
    priority: number;
    lineIdx: number;
    amount: number;
  }

  const candidates: Candidate[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const hasBrutto = /brutto/i.test(line);
    if (TRAP_LINE_REGEX.test(line) && !hasBrutto) {
      continue;
    }

    const isHigh = HIGH_TOTAL_LABEL_REGEX.test(line);
    const isMed = !isHigh && MEDIUM_TOTAL_LABEL_REGEX.test(line);
    if (!isHigh && !isMed) continue;

    let amounts = extractAmountsFromLine(line);
    if (amounts.length === 0 && i + 1 < lines.length) {
      const nextLine = lines[i + 1];
      if (!TRAP_LINE_REGEX.test(nextLine)) {
        amounts = extractAmountsFromLine(nextLine);
      }
    }

    if (amounts.length > 0) {
      candidates.push({
        priority: isHigh ? 2 : 1,
        lineIdx: i,
        // Rechtsstehender Betrag auf der Zeile ist in Tabellen/Bons die Gesamtsumme
        amount: amounts[amounts.length - 1],
      });
    }
  }

  let bestAmount: number | null = null;
  if (candidates.length > 0) {
    candidates.sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      // Bei gleicher Priorität (z. B. mehrere Summen auf mehrseitiger Rechnung) das späteste Auftreten bevorzugen
      return b.lineIdx - a.lineIdx;
    });
    bestAmount = candidates[0].amount;
  }

  return {
    receiptDate: extractDateFromText(cleanText),
    purpose: inferPurposeFromTextAndFilename(cleanText, fileName),
    amount: bestAmount,
  };
}
