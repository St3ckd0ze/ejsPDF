import { useEffect, useMemo, useState } from 'react';
import { FolderPlus, Loader2, Plus, X } from 'lucide-react';
import type { CategoryName, CostCenterEntry, CreateProjectInput } from '../../types/accounting';
import { COST_CENTER_PRESETS } from '../../data/costCenterPresets';

interface CreateProjectModalProps {
  rootDir: string;
  categories: string[];
  costCenterEntries?: CostCenterEntry[];
  isOpen: boolean;
  onClose: () => void;
  onCreate: (input: CreateProjectInput) => Promise<void>;
}

const FALLBACK_CATEGORIES = ['Freizeiten', 'Projekte', 'Seminare'];

export function CreateProjectModal({
  rootDir,
  categories,
  costCenterEntries,
  isOpen,
  onClose,
  onCreate,
}: CreateProjectModalProps) {
  const availableCategories = useMemo(
    () => (categories.length > 0 ? categories : FALLBACK_CATEGORIES),
    [categories],
  );

  const [category, setCategory] = useState<CategoryName>(availableCategories[0]);
  const [useNewCategory, setUseNewCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [name, setName] = useState('');
  const [costCenter, setCostCenter] = useState('');
  const [year, setYear] = useState(() => String(new Date().getFullYear()));
  const [includeBavo, setIncludeBavo] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setCategory((prev) =>
      availableCategories.includes(prev) ? prev : availableCategories[0],
    );
    setUseNewCategory(false);
    setNewCategoryName('');
    setError(null);
  }, [availableCategories, isOpen]);

  const presetSource = useMemo(
    () =>
      costCenterEntries && costCenterEntries.length > 0
        ? costCenterEntries.map((e) => ({
            name: e.projectName,
            costCenter: e.costCenter,
            year: e.year,
            category: e.category,
          }))
        : COST_CENTER_PRESETS,
    [costCenterEntries],
  );

  useEffect(() => {
    if (!isOpen || submitting) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, submitting]);

  if (!isOpen) return null;

  const effectiveCategory = useNewCategory ? newCategoryName.trim() : category;
  const matchingPresets = presetSource.filter((p) => p.category === effectiveCategory);

  const handleApplyPreset = (presetKey: string) => {
    const found = presetSource.find((p) => `${p.year}:${p.costCenter}:${p.name}` === presetKey);
    if (!found) return;
    setCategory(found.category);
    setUseNewCategory(false);
    setName(found.name);
    setCostCenter(found.costCenter);
    setYear(found.year);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveCategory) {
      setError('Bitte eine Kategorie auswählen oder einen neuen Kategorienamen eingeben.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onCreate({
        rootDir,
        category: effectiveCategory,
        name: name.trim(),
        costCenter: costCenter.trim(),
        year: year.trim(),
        includeBavo,
      });
      setName('');
      setCostCenter('');
      setNewCategoryName('');
      setUseNewCategory(false);
      setIncludeBavo(false);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ordner konnte nicht angelegt werden.');
    } finally {
      setSubmitting(false);
    }
  };

  const previewCategory = effectiveCategory || 'Kategorie';
  const previewProject = name.trim() || 'Projektname';
  const previewYearFolder = costCenter.trim()
    ? `${year || 'YYYY'} - ${costCenter.trim()}`
    : year || 'YYYY';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-400">
              <FolderPlus className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Neues Projekt / neue Aktion anlegen
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Erstellt automatisch Kategorie-, Projekt-, Jahres-, BAAB- &amp; Andere-Ausgaben-Ordner
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Kategorie + Jahr */}
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Kategorie
                </label>
                <button
                  type="button"
                  onClick={() => setUseNewCategory((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-600 hover:underline dark:text-brand-400"
                >
                  <Plus className="h-3 w-3" />
                  <span>{useNewCategory ? 'Vorhandene wählen' : 'Neue Kategorie'}</span>
                </button>
              </div>
              {useNewCategory ? (
                <input
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="z. B. Jugendgruppen"
                  required
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              ) : (
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {availableCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Jahr
              </label>
              <input
                type="text"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                placeholder="2026"
                required
                pattern="\d{4}"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>

          {/* Name + Kostenstelle */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Projekt- / Aktionsname
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="z. B. Segeln, OpenAirKino oder Jugendtreff"
              required
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Kostenstellennummer (optional, empfohlen)
            </label>
            <input
              type="text"
              value={costCenter}
              onChange={(e) => setCostCenter(e.target.value)}
              placeholder="z. B. 11706005"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          {matchingPresets.length > 0 && (
            <details className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/40">
              <summary className="cursor-pointer font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200">
                Optionale Schnellauswahl aus bekannten Vorlagen
              </summary>
              <select
                value=""
                onChange={(e) => handleApplyPreset(e.target.value)}
                className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="">– Vorlage übernehmen (optional) –</option>
                {matchingPresets.map((preset) => {
                  const key = `${preset.year}:${preset.costCenter}:${preset.name}`;
                  return (
                    <option key={key} value={key}>
                      {preset.year} · {preset.costCenter} · {preset.name}
                    </option>
                  );
                })}
              </select>
            </details>
          )}

          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
            <input
              type="checkbox"
              checked={includeBavo}
              onChange={(e) => setIncludeBavo(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            />
            <span>Zusätzlich einen <strong>BAVO/</strong>-Ordner (Barvorschuss) anlegen</span>
          </label>

          {/* Pfad-Vorschau */}
          <div className="rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            Ordnerpfad: <code>{previewCategory}/{previewProject}/{previewYearFolder}/</code>{' '}
            (inkl. <code>BAAB/</code> &amp; <code>Andere Ausgaben/</code>)
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Ordnerstruktur anlegen</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
