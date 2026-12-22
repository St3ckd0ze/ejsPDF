import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { CostCenterEntry, ScannedProjectNode } from '../types';

export const COST_CENTER_REGISTRY_FILE = '.kostenstellen.json';

interface CostCenterRegistryFile {
  version: 1;
  entries: CostCenterEntry[];
}

function normalizeText(value: string): string {
  return value.normalize('NFC').trim();
}

function makeKey(category: string, projectName: string, year: string): string {
  return `${normalizeText(category).toLowerCase()}::${normalizeText(projectName).toLowerCase()}::${normalizeText(year)}`;
}

function sanitizeEntries(raw: unknown): CostCenterEntry[] {
  if (!Array.isArray(raw)) return [];
  const nowIso = new Date().toISOString();
  const seen = new Set<string>();
  const clean: CostCenterEntry[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<CostCenterEntry>;
    const projectName = typeof obj.projectName === 'string' ? normalizeText(obj.projectName) : '';
    const year = typeof obj.year === 'string' ? normalizeText(obj.year) : '';
    const costCenter = typeof obj.costCenter === 'string' ? normalizeText(obj.costCenter) : '';
    const category =
      typeof obj.category === 'string' && normalizeText(obj.category)
        ? normalizeText(obj.category)
        : 'Freizeiten';
    const notes = typeof obj.notes === 'string' ? normalizeText(obj.notes) : '';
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
      ...(notes ? { notes } : {}),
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
    return [];
  }
  const resolvedRoot = path.resolve(rootDir);
  const filePath = path.join(resolvedRoot, COST_CENTER_REGISTRY_FILE);
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<CostCenterRegistryFile>;
    return sanitizeEntries(parsed.entries);
  } catch {
    try {
      const stat = await fs.stat(resolvedRoot);
      if (stat.isDirectory()) {
        return await writeRegistryAtomic(resolvedRoot, []);
      }
    } catch {
      // Ignore write error if rootDir does not exist yet
    }
    return [];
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
    const category = normalizeText(project.category);
    const projectName = normalizeText(project.displayName);
    for (const yr of project.years) {
      const cc = normalizeText(yr.costCenter);
      const year = normalizeText(yr.year);
      if (!cc) continue;
      const key = makeKey(category, projectName, year);
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, {
          id: `cc_${Date.now()}_${Math.random().toString(16).slice(2, 7)}`,
          category,
          projectName,
          year,
          costCenter: cc,
          updatedAt: nowIso,
        });
        changed = true;
      } else if (existing.costCenter !== cc) {
        byKey.set(key, {
          ...existing,
          category,
          projectName,
          year,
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
  const cleanCc = normalizeText(input.costCenter);
  const cleanProj = normalizeText(input.projectName);
  const cleanYear = normalizeText(input.year);
  const cleanCat = normalizeText(input.category) || 'Freizeiten';
  if (!cleanCc || !cleanProj || !cleanYear) return;

  const entries = await readCostCenterRegistry(rootDir);
  const key = makeKey(cleanCat, cleanProj, cleanYear);
  const idx = entries.findIndex((e) => makeKey(e.category, e.projectName, e.year) === key);
  const nowIso = new Date().toISOString();

  if (idx >= 0) {
    if (entries[idx].costCenter === cleanCc) return;
    entries[idx] = {
      ...entries[idx],
      category: cleanCat,
      projectName: cleanProj,
      year: cleanYear,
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
