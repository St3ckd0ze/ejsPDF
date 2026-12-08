import type { CategoryName } from '../types/accounting';

export interface CostCenterPreset {
  costCenter: string;
  name: string;
  year: string;
  category: CategoryName;
}

export const COST_CENTER_PRESETS: CostCenterPreset[] = [
  // 2026 (aus Beispiele/Kostenstellen 26 & 27.png)
  { costCenter: '11706001', name: 'Kinderpfingstfreizeit', year: '2026', category: 'Freizeiten' },
  { costCenter: '11706002', name: 'Mottocamping', year: '2026', category: 'Freizeiten' },
  { costCenter: '11706003', name: 'Schweden', year: '2026', category: 'Freizeiten' },
  { costCenter: '11706004', name: 'Kindersommer Schlebusch', year: '2026', category: 'Freizeiten' },
  { costCenter: '11706005', name: 'Segeln', year: '2026', category: 'Freizeiten' },
  { costCenter: '11706006', name: 'Feriensommer Alkenrath', year: '2026', category: 'Freizeiten' },
  { costCenter: '11706007', name: 'ejs-Seminare Jugend Schlebusch', year: '2026', category: 'Seminare' },
  { costCenter: '11706008', name: 'Osterferienfreizeit', year: '2026', category: 'Freizeiten' },

  // 2027 (aus Beispiele/Kostenstellen 26 & 27.png)
  { costCenter: '11707001', name: 'Kinderpfingstfreizeit', year: '2027', category: 'Freizeiten' },
  { costCenter: '11707002', name: 'Mottocamping', year: '2027', category: 'Freizeiten' },
  { costCenter: '11707003', name: 'Schweden', year: '2027', category: 'Freizeiten' },
  { costCenter: '11707004', name: 'Kindersommer Schlebusch', year: '2027', category: 'Freizeiten' },
  { costCenter: '11707005', name: 'Segeln', year: '2027', category: 'Freizeiten' },
  { costCenter: '11707006', name: 'Feriensommer Alkenrath', year: '2027', category: 'Freizeiten' },
  { costCenter: '11707007', name: 'ejs-Seminare Jugend Schlebusch', year: '2027', category: 'Seminare' },
  { costCenter: '11707008', name: 'Osterferienfreizeit', year: '2027', category: 'Freizeiten' },
];

/**
 * Schlägt beim Anlegen eines neuen Jahresordners automatisch die angepasste Kostenstelle vor,
 * falls sie dem Schema 1170<Jahr-Einerstelle><3-stellige Laufnummer> folgt (z. B. 11706005 -> 11707005).
 */
export function suggestCostCenterForYear(currentCostCenter: string, targetYear: string): string {
  const cleanYear = targetYear.trim();
  const cleanCc = currentCostCenter.trim();
  if (!cleanCc) return '';

  const yearMatch = /^\d{3}(\d)$/.exec(cleanYear);
  const ccMatch = /^(1170)\d(\d{3})$/.exec(cleanCc);
  if (yearMatch && ccMatch) {
    return `${ccMatch[1]}${yearMatch[1]}${ccMatch[2]}`;
  }
  return cleanCc;
}
