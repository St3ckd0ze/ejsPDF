import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { CostCenterEntry, ScannedProjectNode } from '../types';

export const COST_CENTER_REGISTRY_FILE = '.kostenstellen.json';

interface CostCenterRegistryFile {
  version: 1;
  entries: CostCenterEntry[];
}

const INITIAL_COST_CENTER_SEEDS: Array<{
  category: string;
  projectName: string;
  year: string;
  costCenter: string;
}> = [
  // 2026
  { category: 'Freizeiten', projectName: 'Kinderpfingstfreizeit', year: '2026', costCenter: '11706001' },
  { category: 'Freizeiten', projectName: 'Mottocamping', year: '2026', costCenter: '11706002' },
  { category: 'Freizeiten', projectName: 'Schweden', year: '2026', costCenter: '11706003' },
  { category: 'Freizeiten', projectName: 'Kindersommer Schlebusch', year: '2026', costCenter: '11706004' },
  { category: 'Freizeiten', projectName: 'Segeln', year: '2026', costCenter: '11706005' },
  { category: 'Freizeiten', projectName: 'Feriensommer Alkenrath', year: '2026', costCenter: '11706006' },
  { category: 'Seminare', projectName: 'ejs-Seminare Jugend Schlebusch', year: '2026', costCenter: '11706007' },
  { category: 'Freizeiten', projectName: 'Osterferienfreizeit', year: '2026', costCenter: '11706008' },
  // 2027
  { category: 'Freizeiten', projectName: 'Kinderpfingstfreizeit', year: '2027', costCenter: '11707001' },
  { category: 'Freizeiten', projectName: 'Mottocamping', year: '2027', costCenter: '11707002' },
  { category: 'Freizeiten', projectName: 'Schweden', year: '2027', costCenter: '11707003' },
  { category: 'Freizeiten', projectName: 'Kindersommer Schlebusch', year: '2027', costCenter: '11707004' },
  { category: 'Freizeiten', projectName: 'Segeln', year: '2027', costCenter: '11707005' },
  { category: 'Freizeiten', projectName: 'Feriensommer Alkenrath', year: '2027', costCenter: '11707006' },
  { category: 'Seminare', projectName: 'ejs-Seminare Jugend Schlebusch', year: '2027', costCenter: '11707007' },
  { category: 'Freizeiten', projectName: 'Osterferienfreizeit', year: '2027', costCenter: '11707008' },
];

function makeKey(category: string, projectName: string, year: string): string {
  return `${category.trim().toLowerCase()}::${projectName.trim().toLowerCase()}::${year.trim()}`;
}

function buildSeedEntries(nowIso: string): CostCenterEntry[] {
  return INITIAL_COST_CENTER_SEEDS.map((seed) => ({
    id: `cc_${seed.year}_${seed.costCenter}`,
    category: seed.category,
    projectName: seed.projectName,
    year: seed.year,
    costCenter: seed.costCenter,
    updatedAt: nowIso,
  }));
}

function sanitizeEntries(raw: unknown): CostCenterEntry[] {
  if (!Array.isArray(raw)) return [];
  const nowIso = new Date().toISOString();
  const seen = new Set<string>();
  const clean: CostCenterEntry[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<CostCenterEntry>;
    const projectName = typeof obj.projectName === 'string' ? obj.projectName.trim() : '';
    const year = typeof obj.year === 'string' ? obj.year.trim() : '';
    const costCenter = typeof obj.costCenter === 'string' ? obj.costCenter.trim() : '';
    const category =
      typeof obj.category === 'string' && obj.category.trim() ? obj.category.trim() : 'Freizeiten';
    if (!projectName || !year || !costCenter) continue;

    const key = makeKey(category, projectName, year);
    if (seen.has(key)) continue;
    seen.add(key);

    clean.push({
      id:
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim()
          : `cc_${Date.now()}_${Math.random().toString(16).slice(2, 7)}`,
      category,
      projectName,
      year,
      costCenter,
      ...(typeof obj.notes === 'string' && obj.notes.trim() ? { notes: obj.notes.trim() } : {}),
      updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : nowIso,
    });
  }

  return sortEntries(clean);
}

function sortEntries(entries: CostCenterEntry[]): CostCenterEntry[] {
  return [...entries].sort((a, b) => {
    const yearDiff = b.year.localeCompare(a.year, 'de', { numeric: true });
    if (yearDiff !== 0) return yearDiff;
    const ccDiff = a.costCenter.localeCompare(b.costCenter, 'de', { numeric: true });
    if (ccDiff !== 0) return ccDiff;
    return a.projectName.localeCompare(b.projectName, 'de', { numeric: true });
  });
}

async function writeRegistryAtomic(rootDir: string, entries: CostCenterEntry[]): Promise<CostCenterEntry[]> {
  const resolvedRoot = path.resolve(rootDir);
  const filePath = path.join(resolvedRoot, COST_CENTER_REGISTRY_FILE);
  const sorted = sortEntries(entries);
  const payload: CostCenterRegistryFile = {
    version: 1,
    entries: sorted,
  };
  const suffix = `${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  const tmpPath = path.join(resolvedRoot, `${COST_CENTER_REGISTRY_FILE}.${suffix}.tmp`);
  await fs.writeFile(tmpPath, JSON.stringify(payload, null, 2), 'utf-8');
  await fs.rename(tmpPath, filePath);
  return sorted;
}

export async function readCostCenterRegistry(rootDir: string): Promise<CostCenterEntry[]> {
  if (!rootDir?.trim()) {
    return buildSeedEntries(new Date().toISOString());
  }
  const resolvedRoot = path.resolve(rootDir);
  const filePath = path.join(resolvedRoot, COST_CENTER_REGISTRY_FILE);
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<CostCenterRegistryFile>;
    return sanitizeEntries(parsed.entries);
  } catch {
    const seeded = buildSeedEntries(new Date().toISOString());
    try {
      const stat = await fs.stat(resolvedRoot);
      if (stat.isDirectory()) {
        return await writeRegistryAtomic(resolvedRoot, seeded);
      }
    } catch {
      // Ignore write error if rootDir does not exist yet
    }
    return sortEntries(seeded);
  }
}

export async function saveCostCenterRegistry(
  rootDir: string,
  entries: CostCenterEntry[],
): Promise<CostCenterEntry[]> {
  if (!rootDir?.trim()) {
    throw new Error('Kein Arbeitsordner festgelegt.');
  }
  const clean = sanitizeEntries(entries);
  return writeRegistryAtomic(rootDir, clean);
}

export async function syncRegistryFromWorkspace(
  rootDir: string,
  projects: ScannedProjectNode[],
): Promise<CostCenterEntry[]> {
  if (!rootDir?.trim()) return [];
  const current = await readCostCenterRegistry(rootDir);
  const byKey = new Map<string, CostCenterEntry>();
  for (const entry of current) {
    byKey.set(makeKey(entry.category, entry.projectName, entry.year), entry);
  }

  let changed = false;
  const nowIso = new Date().toISOString();

  for (const project of projects) {
    for (const yr of project.years) {
      const cc = yr.costCenter.trim();
      if (!cc) continue;
      const key = makeKey(project.category, project.displayName, yr.year);
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, {
          id: `cc_${Date.now()}_${Math.random().toString(16).slice(2, 7)}`,
          category: project.category,
          projectName: project.displayName,
          year: yr.year,
          costCenter: cc,
          updatedAt: nowIso,
        });
        changed = true;
      } else if (existing.costCenter !== cc) {
        byKey.set(key, {
          ...existing,
          costCenter: cc,
          updatedAt: nowIso,
        });
        changed = true;
      }
    }
  }

  if (!changed) {
    return current;
  }

  return writeRegistryAtomic(rootDir, Array.from(byKey.values()));
}

export async function upsertCostCenterInRegistry(
  rootDir: string,
  input: {
    category: string;
    projectName: string;
    year: string;
    costCenter: string;
  },
): Promise<void> {
  if (!rootDir?.trim()) return;
  const cleanCc = input.costCenter.trim();
  const cleanProj = input.projectName.trim();
  const cleanYear = input.year.trim();
  const cleanCat = input.category.trim() || 'Freizeiten';
  if (!cleanCc || !cleanProj || !cleanYear) return;

  const entries = await readCostCenterRegistry(rootDir);
  const key = makeKey(cleanCat, cleanProj, cleanYear);
  const idx = entries.findIndex((e) => makeKey(e.category, e.projectName, e.year) === key);
  const nowIso = new Date().toISOString();

  if (idx >= 0) {
    if (entries[idx].costCenter === cleanCc) return;
    entries[idx] = {
      ...entries[idx],
      costCenter: cleanCc,
      updatedAt: nowIso,
    };
  } else {
    entries.push({
      id: `cc_${Date.now()}_${Math.random().toString(16).slice(2, 7)}`,
      category: cleanCat,
      projectName: cleanProj,
      year: cleanYear,
      costCenter: cleanCc,
      updatedAt: nowIso,
    });
  }

  await writeRegistryAtomic(rootDir, entries);
}
