import { useMemo, useState } from 'react';
import {
  Check,
  Download,
  FolderOpen,
  Hash,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { CategoryName, CostCenterEntry } from '../types/accounting';
import { openFolderInExplorer } from '../services/fileSystemBridge';

interface CostCentersViewProps {
  rootDir: string;
  entries: CostCenterEntry[];
  categories: CategoryName[];
  onSaveEntries: (next: CostCenterEntry[]) => Promise<void>;
}

const DEFAULT_CATEGORIES: CategoryName[] = ['Freizeiten', 'Projekte', 'Seminare'];

function escapeCsvCell(val: string): string {
  const clean = (val ?? '').replace(/\r?\n/g, ' ');
  if (clean.includes(';') || clean.includes('"')) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}

export function CostCentersView({
  rootDir,
  entries,
  categories,
  onSaveEntries,
}: CostCentersViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');

  const [newYear, setNewYear] = useState(() => String(new Date().getFullYear()));
  const [newCategory, setNewCategory] = useState<string>(categories[0] || DEFAULT_CATEGORIES[0]);
  const [newProjectName, setNewProjectName] = useState('');
  const [newCostCenter, setNewCostCenter] = useState('');
  const [newNotes, setNewNotes] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<CostCenterEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const availableCategories = useMemo(() => {
    const set = new Set<string>(categories.length > 0 ? categories : DEFAULT_CATEGORIES);
    for (const e of entries) set.add(e.category);
    return Array.from(set);
  }, [categories, entries]);

  const availableYears = useMemo(() => {
    const set = new Set<string>();
    for (const e of entries) set.add(e.year);
    return Array.from(set).sort((a, b) => b.localeCompare(a, 'de', { numeric: true }));
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((e) => {
      if (selectedYear !== 'ALL' && e.year !== selectedYear) return false;
      if (selectedCategory !== 'ALL' && e.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        e.projectName.toLowerCase().includes(q) ||
        e.costCenter.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        (e.notes ?? '').toLowerCase().includes(q)
      );
    });
  }, [entries, searchQuery, selectedCategory, selectedYear]);

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const projectName = newProjectName.trim();
    const costCenter = newCostCenter.trim();
    const year = newYear.trim();
    const category = newCategory.trim() || 'Freizeiten';
    if (!projectName || !costCenter || !/^\d{4}$/.test(year)) {
      setError('Bitte Jahr (4-stellig), Freizeit-/Projektname und Kostenstelle angeben.');
      return;
    }

    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const nowIso = new Date().toISOString();
      const existingIdx = entries.findIndex(
        (item) =>
          item.category.toLowerCase() === category.toLowerCase() &&
          item.projectName.toLowerCase() === projectName.toLowerCase() &&
          item.year === year,
      );
      const next = [...entries];
      if (existingIdx >= 0) {
        next[existingIdx] = {
          ...next[existingIdx],
          costCenter,
          notes: newNotes.trim() || undefined,
          updatedAt: nowIso,
        };
      } else {
        next.push({
          id: `cc_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
          category,
          projectName,
          year,
          costCenter,
          notes: newNotes.trim() || undefined,
          updatedAt: nowIso,
        });
      }
      await onSaveEntries(next);
      setNewProjectName('');
      setNewCostCenter('');
      setNewNotes('');
      setFeedback('Kostenstelle gespeichert und in .kostenstellen.json synchronisiert.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kostenstelle konnte nicht gespeichert werden.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editDraft) return;
    if (!editDraft.projectName.trim() || !editDraft.costCenter.trim() || !editDraft.year.trim()) {
      setError('Jahr, Name und Kostenstelle dürfen nicht leer sein.');
      return;
    }
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const next = entries.map((item) =>
        item.id === editDraft.id
          ? {
              ...editDraft,
              projectName: editDraft.projectName.trim(),
              costCenter: editDraft.costCenter.trim(),
              year: editDraft.year.trim(),
              category: editDraft.category.trim() || 'Freizeiten',
              notes: editDraft.notes?.trim() || undefined,
              updatedAt: new Date().toISOString(),
            }
          : item,
      );
      await onSaveEntries(next);
      setEditingId(null);
      setEditDraft(null);
      setFeedback('Eintrag aktualisiert.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Eintrag konnte nicht aktualisiert werden.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteEntry = async (id: string) => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await onSaveEntries(entries.filter((e) => e.id !== id));
      setFeedback('Eintrag aus .kostenstellen.json entfernt.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Eintrag konnte nicht gelöscht werden.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    const header = ['Jahr', 'Kategorie', 'Projekt / Freizeit', 'Kostenstelle', 'Notiz'];
    const lines = [
      header.join(';'),
      ...filteredEntries.map((e) =>
        [e.year, e.category, e.projectName, e.costCenter, e.notes ?? ''].map(escapeCsvCell).join(';'),
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Kostenstellen_${selectedYear === 'ALL' ? 'Alle' : selectedYear}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Kostenstellen-Übersicht
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Wird als versteckte Datei <code>.kostenstellen.json</code> im Hauptordner gespeichert und
            beim Anlegen neuer Projekte/Jahre automatisch fortgeschrieben.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {rootDir && (
            <button
              type="button"
              onClick={() => void openFolderInExplorer(rootDir)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Hauptordner öffnen</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredEntries.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" />
            <span>CSV exportieren</span>
          </button>
        </div>
      </div>

      {!rootDir && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          Lege zuerst einen Hauptordner in den Einstellungen fest, damit die Datei{' '}
          <code>.kostenstellen.json</code> dort gespeichert werden kann.
        </div>
      )}

      {feedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          {feedback}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          {error}
        </div>
      )}

      {/* Neuen Eintrag anlegen */}
      <form
        onSubmit={handleAddEntry}
        className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          <Plus className="h-3.5 w-3.5 text-brand-600" />
          <span>Neuen Kostenstellen-Eintrag hinzufügen</span>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-12">
          <div className="sm:col-span-2">
            <input
              type="text"
              value={newYear}
              onChange={(e) => setNewYear(e.target.value)}
              placeholder="Jahr (2026)"
              pattern="\d{4}"
              required
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
          <div className="sm:col-span-2">
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              {availableCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <input
              type="text"
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              placeholder="Freizeit / Projekt (z. B. Segeln)"
              required
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
          <div className="sm:col-span-2">
            <input
              type="text"
              value={newCostCenter}
              onChange={(e) => setNewCostCenter(e.target.value)}
              placeholder="KSt. (11706005)"
              required
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
          <div className="sm:col-span-2">
            <input
              type="text"
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder="Notiz (optional)"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
          <div className="sm:col-span-1">
            <button
              type="submit"
              disabled={!rootDir || busy}
              className="flex w-full items-center justify-center gap-1 rounded-xl bg-brand-600 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </form>

      {/* Filter */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="ALL">Alle Jahre ({entries.length})</option>
            {availableYears.map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="ALL">Alle Kategorien</option>
            {availableCategories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Name oder KSt. suchen..."
            className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </div>
      </section>

      {/* Tabelle */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {filteredEntries.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            <Hash className="mx-auto mb-2 h-7 w-7 text-slate-400" />
            Keine Kostenstellen-Einträge passend zum Filter gefunden.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Jahr</th>
                  <th className="px-4 py-3">Kategorie</th>
                  <th className="px-4 py-3">Projekt / Freizeit</th>
                  <th className="px-4 py-3">Kostenstelle</th>
                  <th className="px-4 py-3">Notiz</th>
                  <th className="px-4 py-3 text-right">Aktionen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredEntries.map((item) => {
                  const isEditing = editingId === item.id && editDraft !== null;
                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-4 py-2.5 font-bold text-slate-900 dark:text-white">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editDraft.year}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, year: e.target.value })
                            }
                            className="w-16 rounded border border-brand-400 bg-white px-2 py-1 text-xs dark:bg-slate-800"
                          />
                        ) : (
                          item.year
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editDraft.category}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, category: e.target.value })
                            }
                            className="w-28 rounded border border-brand-400 bg-white px-2 py-1 text-xs dark:bg-slate-800"
                          />
                        ) : (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {item.category}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editDraft.projectName}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, projectName: e.target.value })
                            }
                            className="w-48 rounded border border-brand-400 bg-white px-2 py-1 text-xs dark:bg-slate-800"
                          />
                        ) : (
                          item.projectName
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editDraft.costCenter}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, costCenter: e.target.value })
                            }
                            className="w-28 rounded border border-brand-400 bg-white px-2 py-1 font-mono text-xs dark:bg-slate-800"
                          />
                        ) : (
                          <code className="rounded bg-brand-50 px-2 py-0.5 font-mono text-xs font-bold text-brand-700 dark:bg-brand-950/60 dark:text-brand-300">
                            {item.costCenter}
                          </code>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editDraft.notes ?? ''}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, notes: e.target.value })
                            }
                            className="w-40 rounded border border-brand-400 bg-white px-2 py-1 text-xs dark:bg-slate-800"
                          />
                        ) : (
                          item.notes || '–'
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleSaveEdit()}
                              disabled={busy}
                              className="rounded bg-emerald-600 p-1 text-white hover:bg-emerald-700"
                              title="Speichern"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setEditDraft(null);
                              }}
                              className="rounded bg-slate-200 p-1 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                              title="Abbrechen"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={!rootDir || busy}
                              onClick={() => {
                                setEditingId(item.id);
                                setEditDraft({ ...item });
                              }}
                              title="Bearbeiten"
                              className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 dark:hover:bg-slate-800"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={!rootDir || busy}
                              onClick={() => void handleDeleteEntry(item.id)}
                              title="Eintrag löschen"
                              className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
