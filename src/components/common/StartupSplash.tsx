import clsx from 'clsx';
import ejsLogoUrl from '../../assets/ejs-logo.png';

export type BootPhase = 'booting' | 'exiting' | 'done';

interface StartupSplashProps {
  phase: BootPhase;
  progress: number;
  statusText: string;
  version: string;
}

export function StartupSplash({ phase, progress, statusText, version }: StartupSplashProps) {
  if (phase === 'done') {
    return null;
  }

  const clampedProgress = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <div
      className={clsx(
        'fixed inset-0 z-[100] flex items-center justify-center bg-slate-50/95 backdrop-blur-2xl transition-[opacity,transform] duration-[380ms] ease-[cubic-bezier(0.22,1,0.36,1)] dark:bg-slate-950/95',
        phase === 'exiting' ? 'pointer-events-none scale-[1.03] opacity-0' : 'scale-100 opacity-100',
      )}
    >
      <div className="ejs-splash-card relative flex flex-col items-center px-8 text-center">
        {/* Sanfte doppelte Licht-Aura hinter dem Logo */}
        <div
          aria-hidden="true"
          className="ejs-splash-aura pointer-events-none absolute -top-10 h-44 w-44 rounded-full bg-gradient-to-tr from-brand-500/25 via-sky-400/20 to-indigo-400/20 blur-3xl dark:from-brand-500/30 dark:via-sky-400/20 dark:to-indigo-500/25"
        />

        {/* Abgerundetes macOS Squircle mit Glas-Lichtreflex */}
        <div className="relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-[26px] border border-white/80 bg-white/90 p-3 shadow-[0_20px_50px_-15px_rgba(19,92,245,0.28),0_2px_8px_rgba(15,23,42,0.06)] ring-1 ring-slate-200/70 backdrop-blur-md dark:border-white/15 dark:bg-slate-900/90 dark:shadow-[0_24px_60px_-16px_rgba(42,124,255,0.35)] dark:ring-white/10">
          <img
            src={ejsLogoUrl}
            alt="ejsPDF Logo"
            className="relative z-10 h-full w-full object-contain"
          />
          <span
            aria-hidden="true"
            className="ejs-splash-sheen pointer-events-none absolute inset-y-0 left-0 z-20 w-10 bg-gradient-to-r from-transparent via-white/70 to-transparent opacity-0 dark:via-white/25"
          />
        </div>

        <div className="relative mt-6 flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            ejsPDF
          </h1>
          <span className="rounded-full border border-slate-200/80 bg-white/80 px-2 py-0.5 text-[11px] font-semibold text-slate-500 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300">
            v{version}
          </span>
        </div>

        <progress
          value={clampedProgress}
          max={100}
          aria-labelledby="ejs-splash-status"
          className="ejs-splash-progress relative mt-5 h-1.5 w-52"
        />

        <p
          id="ejs-splash-status"
          role="status"
          aria-live="polite"
          className="relative mt-3 min-h-[1.25rem] text-xs font-medium tracking-wide text-slate-500 dark:text-slate-400"
        >
          {statusText}
        </p>
      </div>
    </div>
  );
}
