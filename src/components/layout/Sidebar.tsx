import {
  Download,
  Hash,
  LayoutDashboard,
  Loader2,
  Moon,
  Receipt,
  RefreshCw,
  Settings,
  Sun,
  Trash2,
  Wrench,
} from 'lucide-react';
import clsx from 'clsx';
import type { CloudSyncStatus } from '../../types/accounting';
import type { AppUpdateState } from '../../types/updater';
import ejsLogoUrl from '../../assets/ejs-logo.png';

export type NavSection =
  | 'dashboard'
  | 'baab'
  | 'cost-centers'
  | 'pdf-tool'
  | 'trash'
  | 'settings';

interface SidebarProps {
  activeNav: NavSection;
  onSelectNav: (nav: NavSection) => void;
  openBaabCount: number;
  trashCount: number;
  isScanning: boolean;
  onRefreshWorkspace: () => void;
  updateState: AppUpdateState;
  onCheckUpdates: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  hasRootDir: boolean;
  cloudSyncStatus?: CloudSyncStatus | null;
  isCloudSyncing?: boolean;
}

export function Sidebar({
  activeNav,
  onSelectNav,
  openBaabCount,
  trashCount,
  isScanning,
  onRefreshWorkspace,
  updateState,
  onCheckUpdates,
  darkMode,
  onToggleDarkMode,
  hasRootDir,
  cloudSyncStatus,
  isCloudSyncing = false,
}: SidebarProps) {
  const navItems: {
    id: NavSection;
    label: string;
    subtitle: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }[] = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      subtitle: 'Freizeiten, Projekte & Seminare',
      icon: LayoutDashboard,
    },
    {
      id: 'baab',
      label: 'Barabrechnungen',
      subtitle: 'Offene BAAB-Belege gesamt',
      icon: Receipt,
      badge: openBaabCount > 0 ? openBaabCount : undefined,
    },
    {
      id: 'cost-centers',
      label: 'Kostenstellen',
      subtitle: 'Projekte & Nummern verwalten',
      icon: Hash,
    },
    {
      id: 'pdf-tool',
      label: 'PDF-Werkzeug',
      subtitle: 'Sortieren, Split & Leerseiten',
      icon: Wrench,
    },
    {
      id: 'trash',
      label: 'Papierkorb',
      subtitle: 'Gelöschte Belege verwalten',
      icon: Trash2,
      badge: trashCount > 0 ? trashCount : undefined,
    },
    {
      id: 'settings',
      label: 'Einstellungen',
      subtitle: 'Profil, Pfade, Unterschrift & KI',
      icon: Settings,
    },
  ];

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      {/* Branding mit EJS-Logo */}
      <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-4 dark:border-slate-800">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-sm dark:border-slate-700">
          <img
            src={ejsLogoUrl}
            alt="Evangelische Jugend Schlebusch"
            className="h-full w-full object-contain"
          />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
              ejsPDF
            </h1>
            <span className="rounded bg-brand-100 px-1.5 py-0.5 text-[10px] font-semibold text-brand-800 dark:bg-brand-950 dark:text-brand-200">
              v{updateState.currentVersion}
            </span>
          </div>
          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
            Abrechnungs- & PDF-Suite
          </p>
        </div>
      </div>

      {/* Navigation */}
      <nav aria-label="Hauptnavigation" className="flex-1 space-y-1.5 p-3">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectNav(item.id)}
              className={clsx(
                'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors',
                isActive
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
              )}
            >
              <Icon
                className={clsx(
                  'h-4 w-4 shrink-0',
                  isActive ? 'text-white' : 'text-slate-500 dark:text-slate-400',
                )}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold">{item.label}</span>
                  {item.badge !== undefined && (
                    <span
                      className={clsx(
                        'rounded-full px-2 py-0.5 text-[11px] font-bold',
                        isActive
                          ? 'bg-white/20 text-white'
                          : item.id === 'trash'
                            ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200',
                      )}
                    >
                      {item.badge}
                    </span>
                  )}
                </div>
                <p
                  className={clsx(
                    'truncate text-[11px]',
                    isActive ? 'text-brand-100' : 'text-slate-400 dark:text-slate-500',
                  )}
                >
                  {item.subtitle}
                </p>
              </div>
            </button>
          );
        })}
      </nav>

      {/* Footer-Aktionen */}
      <div className="space-y-2 border-t border-slate-100 p-3 dark:border-slate-800">
        {hasRootDir && (() => {
          const hasCloudIssue = Boolean(
            cloudSyncStatus?.isNextcloudFolder &&
              (cloudSyncStatus.conflictFiles.length > 0 ||
                cloudSyncStatus.nextcloudAppRunning === false ||
                cloudSyncStatus.syncPaused),
          );
          const busy = isScanning || isCloudSyncing;
          return (
            <button
              type="button"
              onClick={onRefreshWorkspace}
              disabled={busy}
              title={
                cloudSyncStatus?.conflictFiles.length
                  ? `${cloudSyncStatus.conflictFiles.length} Nextcloud-Konflikt(e) erkannt`
                  : cloudSyncStatus?.nextcloudAppRunning === false
                    ? 'Nextcloud-App läuft aktuell nicht'
                    : cloudSyncStatus?.syncPaused
                      ? 'Nextcloud-Sync ist pausiert'
                      : 'Ordner neu einlesen'
              }
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <RefreshCw className={clsx('h-3.5 w-3.5 shrink-0', busy && 'animate-spin')} />
              <span>{busy ? 'Aktualisiere...' : 'Ordner neu einlesen'}</span>
              {hasCloudIssue && !busy && (
                <span
                  className={clsx(
                    'h-2 w-2 shrink-0 rounded-full',
                    cloudSyncStatus?.conflictFiles.length ? 'bg-rose-500' : 'bg-amber-500',
                  )}
                />
              )}
            </button>
          );
        })()}

        <button
          type="button"
          onClick={onCheckUpdates}
          disabled={updateState.phase === 'checking' || updateState.phase === 'downloading'}
          title={updateState.message || `Version v${updateState.currentVersion} auf Updates prüfen`}
          className={clsx(
            'flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-60',
            updateState.phase === 'available' || updateState.phase === 'downloaded'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800',
          )}
        >
          {updateState.phase === 'checking' || updateState.phase === 'downloading' ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          ) : (
            <Download className="h-3.5 w-3.5 shrink-0" />
          )}
          <span className="truncate">
            {updateState.phase === 'checking'
              ? 'Suche Updates...'
              : updateState.phase === 'downloading'
                ? `Lädt (${updateState.downloadProgress ?? 0}%)`
                : updateState.phase === 'downloaded'
                  ? `Update v${updateState.availableVersion} bereit`
                  : updateState.phase === 'available'
                    ? `Update v${updateState.availableVersion}`
                    : 'Updates suchen'}
          </span>
          {(updateState.phase === 'available' || updateState.phase === 'downloaded') && (
            <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
          )}
        </button>

        <button
          type="button"
          onClick={onToggleDarkMode}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          <span>{darkMode ? 'Heller Modus' : 'Dunkler Modus'}</span>
        </button>
      </div>
    </aside>
  );
}
