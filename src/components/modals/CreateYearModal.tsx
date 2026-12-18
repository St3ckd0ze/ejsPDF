import { useEffect, useState } from 'react';
import { CalendarPlus, Loader2, X } from 'lucide-react';
import type { CostCenterEntry, CreateYearInput, ScannedProjectNode } from '../../types/accounting';
import { suggestCostCenterForYear } from '../../data/costCenterPresets';

interface CreateYearModalProps {
  project: ScannedProjectNode | null;
  costCenterEntries?: CostCenterEntry[];
  onClose: () => void;
  onCreate: (input: CreateYearInput) => Promise<void>;
}

export function CreateYearModal({
  project,
  costCenterEntries,
  onClose,
  onCreate,
}: CreateYearModalProps) {
  const [year, setYear] = useState('2027');
  const [costCenter, setCostCenter] = useState('');
  const [includeBavo, setIncludeBavo] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const findKnownCostCenter = (targetYear: string): string => {
    if (project && costCenterEntries) {
      const exact = costCenterEntries.find(
        (e) =>
          e.year === targetYear &&
          e.projectName.toLowerCase() === project.displayName.toLowerCase(),
      );
      if (exact) return exact.costCenter;
    }
    const baseCc = project?.years[0]?.costCenter || project?.folderCostCenter || '';
    return suggestCostCenterForYear(baseCc, targetYear);
  };

  useEffect(() => {
    if (!project) return;
    const latestYear = project.years[0]?.year;
    const nextYear = latestYear && /^\d{4}$/.test(latestYear) ? String(Number(latestYear) + 1) : '2027';
    setYear(nextYear);
    setCostCenter(findKnownCostCenter(nextYear));
    setIncludeBavo(Boolean(project.years[0]?.hasBavoDir));
    setError(null);
  }, [project, costCenterEntries]);

  useEffect(() => {
    if (!project || submitting) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, project, submitting]);

  if (!project) return null;

  const handleYearChange = (nextVal: string) => {
    setYear(nextVal);
    if (/^\d{4}$/.test(nextVal.trim())) {
      setCostCenter(findKnownCostCenter(nextVal.trim()));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onCreate({
        projectDirPath: project.dirPath,
        year: year.trim(),
        costCenter: costCenter.trim(),
        includeBavo,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Jahresordner konnte nicht angelegt werden.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-400">
              <CalendarPlus className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Neues Jahr anlegen
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">{project.displayName}</p>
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
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Jahr
            </label>
            <input
              type="text"
              value={year}
              onChange={(e) => handleYearChange(e.target.value)}
              required
              pattern="\d{4}"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Kostenstelle für {year || 'dieses Jahr'}
            </label>
            <input
              type="text"
              value={costCenter}
              onChange={(e) => setCostCenter(e.target.value)}
              placeholder="z. B. 11707005"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Wird in der <code>.abrechnung_meta.json</code> dieses Jahres gespeichert (überschreibt
              ggf. die Ordner-Kostenstelle).
            </p>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
            <input
              type="checkbox"
              checked={includeBavo}
              onChange={(e) => setIncludeBavo(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            />
            <span>Zusätzlich einen <strong>BAVO/</strong>-Ordner anlegen</span>
          </label>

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
              <span>Jahr anlegen</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
