import { Check, FileStack, Moon, Sparkles, Sun } from 'lucide-react';
import clsx from 'clsx';
import type { WorkflowStep } from '../types/models';

interface HeaderProps {
  activeStep: WorkflowStep;
  onStepChange: (step: WorkflowStep) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  selectedDocsCount: number;
  selectedPagesCount: number;
}

const STEPS: { id: WorkflowStep; number: number; label: string; badge?: string }[] = [
  { id: 'select', number: 1, label: 'Auswählen & Sortieren' },
  { id: 'review', number: 2, label: 'Belege prüfen', badge: 'Bald' },
  { id: 'export', number: 3, label: 'Übersicht & Export' },
];

export function Header({
  activeStep,
  onStepChange,
  darkMode,
  onToggleDarkMode,
  selectedDocsCount,
  selectedPagesCount,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
        {/* Branding */}
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
            <FileStack className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                ejsPDF
              </h1>
              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                v0.1 MVP
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              PDFs & Belege sauber zusammenführen
            </p>
          </div>
        </div>

        {/* 3-Stufen-Stepper */}
        <nav aria-label="Workflow-Schritte" className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {STEPS.map((step, index) => {
            const isActive = activeStep === step.id;
            const isReview = step.id === 'review';

            return (
              <div key={step.id} className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => onStepChange(step.id)}
                  className={clsx(
                    'flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700',
                  )}
                >
                  <span
                    className={clsx(
                      'flex h-5 w-5 items-center justify-center rounded-full text-xs font-semibold',
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
                    )}
                  >
                    {step.id === 'select' && selectedPagesCount > 0 && activeStep === 'export' ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      step.number
                    )}
                  </span>
                  <span>{step.label}</span>
                  {step.badge && (
                    <span
                      className={clsx(
                        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
                        isActive
                          ? 'bg-amber-300/20 text-amber-100'
                          : isReview
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                            : 'bg-slate-200 text-slate-600',
                      )}
                    >
                      <Sparkles className="h-2.5 w-2.5" />
                      {step.badge}
                    </span>
                  )}
                </button>
                {index < STEPS.length - 1 && (
                  <span className="hidden text-slate-300 dark:text-slate-700 sm:inline">→</span>
                )}
              </div>
            );
          })}
        </nav>

        {/* Rechte Aktionen */}
        <div className="flex items-center gap-2">
          {selectedDocsCount > 0 && (
            <span className="hidden rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 lg:inline-block">
              {selectedDocsCount} Dok. · {selectedPagesCount} Seiten
            </span>
          )}
          <button
            type="button"
            onClick={onToggleDarkMode}
            title={darkMode ? 'Zum hellen Modus wechseln' : 'Zum dunklen Modus wechseln'}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </header>
  );
}
