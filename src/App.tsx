import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  AlertTriangle,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  BillingHistoryEntry,
  BillingSession,
  CloudSyncStatus,
  CostCenterEntry,
  CreateProjectInput,
  CreateYearInput,
  ScannedProjectNode,
  ScannedReceiptItem,
  TrashItem,
  UndoBillingResult,
  WorkspaceScanResult,
} from './types/accounting';
import type { AppUpdateState } from './types/updater';
import {
  createAccountingCategory,
  createAccountingProject,
  createAccountingYear,
  deleteAccountingCategory,
  getAppSettings,
  getCloudSyncStatus,
  getCostCenterRegistry,
  hasAccountingDesktopApi,
  launchNextcloudApp,
  listAppTrash,
  listBillingHistory,
  pickWorkspaceRootDir,
  saveCostCenterRegistry,
  scanAccountingWorkspace,
  subscribeToWorkspaceFsChanges,
  syncCloudWorkspace,
  undoBillingExport,
  updateAppSettings,
} from './services/accountingBridge';
import {
  checkForAppUpdates,
  downloadAppUpdate,
  getAppUpdateState,
  installAppUpdate,
  openAppReleasePage,
  subscribeToAppUpdateState,
} from './services/updaterBridge';
import { Sidebar, type NavSection } from './components/layout/Sidebar';
import { DashboardView } from './views/DashboardView';
import { ProjectYearDetailView } from './views/ProjectYearDetailView';
import { BaabOverviewView } from './views/BaabOverviewView';
import { BillingSessionView } from './views/BillingSessionView';
import { CostCentersView } from './views/CostCentersView';
import { SettingsView, type SettingsViewHandle } from './views/SettingsView';
import { PdfToolView } from './views/PdfToolView';
import { TrashView } from './views/TrashView';
import { CreateProjectModal } from './components/modals/CreateProjectModal';
import { CreateYearModal } from './components/modals/CreateYearModal';
import { ReceiptPreviewModal } from './components/modals/ReceiptPreviewModal';
import { useToast } from './components/common/ToastContext';
import { StartupSplash, type BootPhase } from './components/common/StartupSplash';
import ejsLogoUrl from './assets/ejs-logo.png';

const INITIAL_SETTINGS: AppSettings = {
  rootDir: '',
  outputDirRoot: '_Fertige_Abrechnungen',
  outputFolders: {
    baab: 'Barabrechnungen',
    bavo: 'Barvorschussabrechnungen',
    quittung: 'Quittungen',
  },
  profile: {
    fullName: '',
    address: '',
    iban: '',
    bic: '',
    parishName: 'Leverkusen-Schlebusch',
    city: 'Leverkusen',
    signatureFilePath: '',
  },
  ai: {
    provider: 'gemini',
    model: 'gemini-3.5-flash-lite',
    hasApiKey: false,
  },
  behavior: {
    stampOnQuittung: true,
    autoRenameDoneFiles: true,
    startMaximized: false,
  },
};

const INITIAL_WORKSPACE: WorkspaceScanResult = {
  rootDir: '',
  exists: false,
  scannedAt: '',
  categories: [],
  categoryDirs: {},
  projects: [],
  openBaabReceipts: [],
  summary: {
    totalProjects: 0,
    totalOpenBaab: 0,
    totalOpenBavo: 0,
    totalOpenQuittungen: 0,
    totalDoneQuittungen: 0,
  },
};

const INITIAL_UPDATE_STATE: AppUpdateState = {
  currentVersion: '0.3.0',
  platform: 'web',
  isPackaged: false,
  isPortable: false,
  canAutoUpdate: false,
  phase: 'idle',
};

function buildReceiptFingerprintMap(scan: WorkspaceScanResult): Map<string, string> {
  const map = new Map<string, string>();
  for (const project of scan.projects) {
    for (const year of project.years) {
      for (const r of year.receipts) {
        map.set(r.filePath, `${r.mtimeMs}:${r.sizeBytes}:${r.sha256}`);
      }
    }
  }
  return map;
}

export default function App() {
  const toast = useToast();
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const stored = localStorage.getItem('ejspdf-theme');
    if (stored) return stored === 'dark';
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });

  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [selectedTarget, setSelectedTarget] = useState<{
    projectDirPath: string;
    year: string;
  } | null>(null);
  const [activeBillingSession, setActiveBillingSession] = useState<BillingSession | null>(null);
  const [previewReceipt, setPreviewReceipt] = useState<ScannedReceiptItem | null>(null);

  const [settings, setSettings] = useState<AppSettings>(INITIAL_SETTINGS);
  const [workspace, setWorkspace] = useState<WorkspaceScanResult>(INITIAL_WORKSPACE);
  const [costCenterEntries, setCostCenterEntries] = useState<CostCenterEntry[]>([]);
  const [trashItems, setTrashItems] = useState<TrashItem[]>([]);
  const [billingHistory, setBillingHistory] = useState<BillingHistoryEntry[]>([]);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus | null>(null);
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const [isScanning, setIsScanning] = useState(false);

  const [bootPhase, setBootPhase] = useState<BootPhase>('booting');
  const [bootProgress, setBootProgress] = useState(15);
  const [bootStatus, setBootStatus] = useState('Lade Einstellungen…');

  const [updateState, setUpdateState] = useState<AppUpdateState>(INITIAL_UPDATE_STATE);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);

  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [createYearProject, setCreateYearProject] = useState<ScannedProjectNode | null>(null);

  const settingsViewRef = useRef<SettingsViewHandle>(null);
  const lastScanAtRef = useRef(0);
  const scanningInFlightRef = useRef(false);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [pendingNavAction, setPendingNavAction] = useState<(() => void) | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('ejspdf-theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('ejspdf-theme', 'light');
    }
    void window.ejsApi?.setNativeTheme?.(darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    if (!settingsDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [settingsDirty]);

  const scanAndStoreWorkspace = useCallback(
    async (customRootDir?: string): Promise<WorkspaceScanResult> => {
      scanningInFlightRef.current = true;
      setIsScanning(true);
      try {
        const [scan, trash, registry, history] = await Promise.all([
          scanAccountingWorkspace(customRootDir),
          listAppTrash(),
          getCostCenterRegistry(customRootDir),
          listBillingHistory(),
        ]);
        setWorkspace(scan);
        setTrashItems(trash);
        setCostCenterEntries(registry);
        setBillingHistory(history);
        lastScanAtRef.current = Date.now();
        return scan;
      } finally {
        scanningInFlightRef.current = false;
        setIsScanning(false);
      }
    },
    [],
  );

  const refreshWorkspace = useCallback(
    async (customRootDir?: string): Promise<void> => {
      await scanAndStoreWorkspace(customRootDir);
    },
    [scanAndStoreWorkspace],
  );

  const refreshCloudSyncStatus = useCallback(async (customRootDir?: string) => {
    try {
      const status = await getCloudSyncStatus(customRootDir);
      if (status) {
        setCloudSyncStatus((prev) => ({
          ...status,
          lastSyncedAt: status.lastSyncedAt ?? prev?.lastSyncedAt,
        }));
      }
    } catch {
      // Cloud-Status-Fehler blockieren nie die App-Nutzung
    }
  }, []);

  const triggerAutoRefresh = useCallback(
    (minIntervalMs = 2000) => {
      if (!settings.rootDir || scanningInFlightRef.current) return;
      if (Date.now() - lastScanAtRef.current < minIntervalMs) return;
      void refreshWorkspace(settings.rootDir);
    },
    [refreshWorkspace, settings.rootDir],
  );

  useEffect(() => {
    const unsubscribeFs = subscribeToWorkspaceFsChanges(() => {
      if (activeBillingSession || activeNav === 'settings') return;
      triggerAutoRefresh(1000);
      if (settings.rootDir) {
        void refreshCloudSyncStatus(settings.rootDir);
      }
    });
    return unsubscribeFs;
  }, [activeBillingSession, activeNav, refreshCloudSyncStatus, settings.rootDir, triggerAutoRefresh]);

  useEffect(() => {
    const handleFocus = () => {
      if (activeBillingSession || activeNav === 'settings') return;
      triggerAutoRefresh(3000);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !activeBillingSession && activeNav !== 'settings') {
        triggerAutoRefresh(3000);
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [activeBillingSession, activeNav, triggerAutoRefresh]);

  useEffect(() => {
    let cancelled = false;
    let exitTimer: number | undefined;
    let doneTimer: number | undefined;

    const init = async () => {
      const startedAt = Date.now();
      const prefersReducedMotion =
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      const minSplashMs = prefersReducedMotion ? 150 : 750;

      try {
        setBootProgress(20);
        setBootStatus('Lade Einstellungen…');
        const [loaded, upd] = await Promise.all([getAppSettings(), getAppUpdateState()]);
        if (cancelled) return;
        setSettings(loaded);
        setUpdateState(upd);

        if (loaded.rootDir) {
          setBootProgress(55);
          setBootStatus('Lese Abrechnungsordner ein…');
          await Promise.all([
            refreshWorkspace(loaded.rootDir).catch(() => {}),
            refreshCloudSyncStatus(loaded.rootDir),
          ]);
        }
      } finally {
        window.ejsApi?.notifyAppReady();
        if (!cancelled) {
          setBootProgress(100);
          setBootStatus('Bereit');
          const elapsed = Date.now() - startedAt;
          const remaining = Math.max(0, minSplashMs - elapsed);
          exitTimer = window.setTimeout(() => {
            if (cancelled) return;
            setBootPhase('exiting');
            doneTimer = window.setTimeout(() => {
              if (!cancelled) {
                setBootPhase('done');
              }
            }, prefersReducedMotion ? 50 : 380);
          }, remaining);
        }
      }
    };
    void init();

    const unsubscribe = subscribeToAppUpdateState((nextState) => {
      setUpdateState(nextState);
      if (nextState.phase === 'available' || nextState.phase === 'downloaded') {
        setUpdateBannerDismissed(false);
      }
    });
    return () => {
      cancelled = true;
      if (exitTimer !== undefined) window.clearTimeout(exitTimer);
      if (doneTimer !== undefined) window.clearTimeout(doneTimer);
      unsubscribe();
    };
  }, [refreshCloudSyncStatus, refreshWorkspace]);

  const handleSettingsUpdated = async (next: AppSettings) => {
    setSettings(next);
    if (next.rootDir) {
      await Promise.all([
        refreshWorkspace(next.rootDir),
        refreshCloudSyncStatus(next.rootDir),
      ]);
    } else {
      setWorkspace(INITIAL_WORKSPACE);
      setCloudSyncStatus(null);
    }
  };

  const handlePickRootDirAndSave = async () => {
    const picked = await pickWorkspaceRootDir();
    if (!picked) return;
    const updated = await updateAppSettings({ rootDir: picked });
    await handleSettingsUpdated(updated);
  };

  const handleCreateCategory = async (name: string) => {
    await createAccountingCategory(settings.rootDir, name);
    await refreshWorkspace(settings.rootDir);
  };

  const handleDeleteCategory = async (name: string) => {
    await deleteAccountingCategory(settings.rootDir, name);
    await refreshWorkspace(settings.rootDir);
  };

  const handleCreateProject = async (input: CreateProjectInput) => {
    await createAccountingProject(input);
    await refreshWorkspace(settings.rootDir);
  };

  const handleCreateYear = async (input: CreateYearInput) => {
    await createAccountingYear(input);
    await refreshWorkspace(settings.rootDir);
  };

  const activeDetail = useMemo(() => {
    if (!selectedTarget) return null;
    const project = workspace.projects.find(
      (p) => p.dirPath === selectedTarget.projectDirPath,
    );
    const yearNode = project?.years.find((y) => y.year === selectedTarget.year);
    if (!project || !yearNode) return null;
    return { project, yearNode };
  }, [selectedTarget, workspace.projects]);

  const handleSelectNav = (nav: NavSection) => {
    if (nav === activeNav && !selectedTarget && !activeBillingSession) return;
    const execute = () => {
      setActiveNav(nav);
      setSelectedTarget(null);
      setActiveBillingSession(null);
      if (nav === 'dashboard' || nav === 'baab' || nav === 'cost-centers' || nav === 'trash') {
        triggerAutoRefresh(1500);
      }
    };
    if (activeNav === 'settings' && settingsDirty && nav !== 'settings') {
      setPendingNavAction(() => execute);
      return;
    }
    execute();
  };

  const handleOpenProjectYear = (projectDirPath: string, year: string) => {
    const execute = () => {
      setActiveBillingSession(null);
      setSelectedTarget({ projectDirPath, year });
      setActiveNav('dashboard');
    };
    if (activeNav === 'settings' && settingsDirty) {
      setPendingNavAction(() => execute);
      return;
    }
    execute();
  };

  const handleSaveCostCenters = async (next: CostCenterEntry[]) => {
    const saved = await saveCostCenterRegistry(settings.rootDir, next);
    setCostCenterEntries(saved);
  };

  const handleUndoBilling = async (historyId: string): Promise<UndoBillingResult> => {
    const res = await undoBillingExport(historyId);
    await refreshWorkspace(settings.rootDir);
    return res;
  };

  const handleActiveSyncAndRefresh = useCallback(async () => {
    if (!settings.rootDir) {
      await refreshWorkspace();
      return;
    }

    const prevMap = buildReceiptFingerprintMap(workspace);
    let downloadedCount = 0;

    if (cloudSyncStatus?.isNextcloudFolder && hasAccountingDesktopApi()) {
      setIsCloudSyncing(true);
      try {
        const res = await syncCloudWorkspace(settings.rootDir);
        setCloudSyncStatus(res.status);
        downloadedCount = res.materializedCount;
        const nextScan = await scanAndStoreWorkspace(settings.rootDir);
        const nextMap = buildReceiptFingerprintMap(nextScan);

        let addedCount = 0;
        let updatedCount = 0;
        let removedCount = 0;
        for (const [filePath, fp] of nextMap.entries()) {
          const prevFp = prevMap.get(filePath);
          if (prevFp === undefined) {
            addedCount += 1;
          } else if (prevFp !== fp) {
            updatedCount += 1;
          }
        }
        for (const filePath of prevMap.keys()) {
          if (!nextMap.has(filePath)) {
            removedCount += 1;
          }
        }

        const totalReceipts = nextMap.size;
        const parts: string[] = [];
        if (addedCount > 0) parts.push(`+${addedCount} neue Datei(en)`);
        if (updatedCount > 0) parts.push(`${updatedCount} geändert`);
        if (removedCount > 0) parts.push(`${removedCount} entfernt`);
        if (downloadedCount > 0) parts.push(`${downloadedCount} aus Cloud geladen`);

        if (parts.length > 0) {
          toast.success(`Ordner aktualisiert: ${parts.join(', ')} (${totalReceipts} Belege gesamt).`);
        } else {
          toast.info(
            `Ordner neu eingelesen – alles aktuell, keine neuen Dateien (${totalReceipts} Belege geprüft).`,
          );
        }

        if (res.status.conflictFiles.length > 0) {
          toast.warning(
            `${res.status.conflictFiles.length} Konfliktdatei(en) im Nextcloud-Ordner erkannt.`,
            'Sync-Konflikt',
          );
        }
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : 'Ordner konnte nicht aktualisiert werden.',
        );
        await refreshWorkspace(settings.rootDir);
      } finally {
        setIsCloudSyncing(false);
      }
      return;
    }

    const [nextScan] = await Promise.all([
      scanAndStoreWorkspace(settings.rootDir),
      refreshCloudSyncStatus(settings.rootDir),
    ]);
    const nextMap = buildReceiptFingerprintMap(nextScan);
    let addedCount = 0;
    let updatedCount = 0;
    let removedCount = 0;
    for (const [filePath, fp] of nextMap.entries()) {
      const prevFp = prevMap.get(filePath);
      if (prevFp === undefined) {
        addedCount += 1;
      } else if (prevFp !== fp) {
        updatedCount += 1;
      }
    }
    for (const filePath of prevMap.keys()) {
      if (!nextMap.has(filePath)) {
        removedCount += 1;
      }
    }
    const totalReceipts = nextMap.size;
    const parts: string[] = [];
    if (addedCount > 0) parts.push(`+${addedCount} neue Datei(en)`);
    if (updatedCount > 0) parts.push(`${updatedCount} geändert`);
    if (removedCount > 0) parts.push(`${removedCount} entfernt`);
    if (parts.length > 0) {
      toast.success(`Ordner aktualisiert: ${parts.join(', ')} (${totalReceipts} Belege gesamt).`);
    } else {
      toast.info(
        `Ordner neu eingelesen – alles aktuell, keine neuen Dateien (${totalReceipts} Belege geprüft).`,
      );
    }
  }, [
    cloudSyncStatus?.isNextcloudFolder,
    refreshCloudSyncStatus,
    refreshWorkspace,
    scanAndStoreWorkspace,
    settings.rootDir,
    toast,
    workspace,
  ]);

  const handleLaunchNextcloud = useCallback(async () => {
    const res = await launchNextcloudApp();
    if (res.ok) {
      toast.info(res.message);
      window.setTimeout(() => {
        if (settings.rootDir) {
          void refreshCloudSyncStatus(settings.rootDir);
        }
      }, 3000);
    } else {
      toast.error(res.message, 'Nextcloud');
    }
  }, [refreshCloudSyncStatus, settings.rootDir, toast]);

  const handleCheckUpdates = async () => {
    setUpdateBannerDismissed(false);
    const next = await checkForAppUpdates();
    setUpdateState(next);
    if (next.phase === 'available') {
      toast.info(
        next.message || `Neue Version v${next.availableVersion} ist verfügbar.`,
        'Update verfügbar',
      );
    } else if (next.phase === 'downloaded') {
      toast.success(
        next.message || `Update v${next.availableVersion} ist bereit zur Installation.`,
        'Update bereit',
      );
    } else if (next.phase === 'not-available') {
      toast.success(next.message || `ejsPDF v${next.currentVersion} ist aktuell.`);
    } else if (next.phase === 'error') {
      toast.error(next.message || 'Update-Prüfung fehlgeschlagen.', 'Update-Fehler');
    } else if (next.phase === 'unsupported' && next.message) {
      toast.info(next.message);
    }
  };

  const showUpdateBanner =
    !updateBannerDismissed &&
    (updateState.phase === 'available' ||
      updateState.phase === 'downloading' ||
      updateState.phase === 'downloaded' ||
      updateState.phase === 'not-available' ||
      updateState.phase === 'error');

  const useInWindowSplash = !window.ejsApi?.isElectron;
  const isWindowsDesktop = Boolean(
    window.ejsApi?.isElectron && window.ejsApi?.platform === 'win32',
  );

  return (
    <>
      {useInWindowSplash && (
        <StartupSplash
          phase={bootPhase}
          progress={bootProgress}
          statusText={bootStatus}
          version={updateState.currentVersion}
        />
      )}
      <div
        aria-hidden={useInWindowSplash && bootPhase !== 'done'}
        className="flex h-screen flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100"
      >
        {isWindowsDesktop && (
          <header
            style={{ WebkitAppRegion: 'drag' } as CSSProperties}
            className="flex h-9 shrink-0 select-none items-center gap-2 border-b border-slate-200 bg-white px-3 pr-36 dark:border-slate-800 dark:bg-slate-900"
          >
            <img
              src={ejsLogoUrl}
              alt="ejsPDF"
              draggable={false}
              className="h-5 w-5 rounded object-contain"
            />
            <span className="text-xs font-semibold tracking-tight text-slate-700 dark:text-slate-200">
              ejsPDF
            </span>
          </header>
        )}
        <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          activeNav={activeNav}
          onSelectNav={handleSelectNav}
          openBaabCount={workspace.summary.totalOpenBaab}
          trashCount={trashItems.length}
          isScanning={isScanning}
          onRefreshWorkspace={() => void handleActiveSyncAndRefresh()}
          updateState={updateState}
          onCheckUpdates={() => void handleCheckUpdates()}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          hasRootDir={Boolean(settings.rootDir)}
          cloudSyncStatus={cloudSyncStatus}
          isCloudSyncing={isCloudSyncing}
        />

      <main className="flex-1 overflow-y-auto px-6 py-6">
        <div className={activeBillingSession ? 'mx-auto max-w-[1480px]' : 'mx-auto max-w-6xl'}>
          {showUpdateBanner && (
            <div
              className={
                updateState.phase === 'error'
                  ? 'mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200'
                  : updateState.phase === 'available' ||
                      updateState.phase === 'downloading' ||
                      updateState.phase === 'downloaded'
                    ? 'mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                    : 'mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
              }
            >
              <div className="flex items-center gap-2 font-medium">
                {updateState.phase === 'downloading' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4 shrink-0" />
                )}
                <span>
                  {updateState.message ||
                    (updateState.phase === 'available'
                      ? `Neue Version v${updateState.availableVersion} verfügbar!`
                      : '')}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {updateState.phase === 'available' && updateState.canAutoUpdate && (
                  <button
                    type="button"
                    onClick={() => void downloadAppUpdate()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Jetzt herunterladen</span>
                  </button>
                )}
                {updateState.phase === 'available' && !updateState.canAutoUpdate && (
                  <button
                    type="button"
                    onClick={() => void openAppReleasePage()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 font-semibold text-white hover:bg-brand-700"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Auf GitHub laden</span>
                  </button>
                )}
                {updateState.phase === 'downloaded' && (
                  <button
                    type="button"
                    onClick={() => void installAppUpdate()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Neu starten &amp; installieren</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setUpdateBannerDismissed(true)}
                  className="rounded-lg p-1 opacity-70 hover:opacity-100"
                  title="Hinweis schließen"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {activeBillingSession ? (
            <BillingSessionView
              session={activeBillingSession}
              settings={settings}
              onBack={() => {
                setActiveBillingSession(null);
                triggerAutoRefresh(1000);
              }}
              onPreviewReceipt={setPreviewReceipt}
              onRefreshWorkspace={() => refreshWorkspace(settings.rootDir)}
            />
          ) : activeNav === 'dashboard' && activeDetail ? (
            <ProjectYearDetailView
              project={activeDetail.project}
              yearNode={activeDetail.yearNode}
              billingHistory={billingHistory}
              onUndoBilling={handleUndoBilling}
              onBack={() => {
                setSelectedTarget(null);
                triggerAutoRefresh(1000);
              }}
              onRefreshWorkspace={() => refreshWorkspace(settings.rootDir)}
              onPreviewReceipt={setPreviewReceipt}
              onStartBillingSession={setActiveBillingSession}
            />
          ) : activeNav === 'dashboard' ? (
            <DashboardView
              settings={settings}
              workspace={workspace}
              appVersion={updateState.currentVersion}
              isScanning={isScanning}
              cloudSyncStatus={cloudSyncStatus}
              onLaunchNextcloud={() => void handleLaunchNextcloud()}
              billingHistory={billingHistory}
              onUndoBilling={handleUndoBilling}
              hasDesktopApi={hasAccountingDesktopApi()}
              onPickRootDirAndSave={handlePickRootDirAndSave}
              onNavigate={handleSelectNav}
              onOpenProjectYear={handleOpenProjectYear}
              onOpenCreateProject={() => setCreateProjectOpen(true)}
              onOpenCreateYear={(project) => setCreateYearProject(project)}
              onStartBillingSession={setActiveBillingSession}
              onCreateCategory={handleCreateCategory}
              onDeleteCategory={handleDeleteCategory}
              onRefreshWorkspace={() => refreshWorkspace(settings.rootDir)}
            />
          ) : activeNav === 'baab' ? (
            <BaabOverviewView
              settings={settings}
              workspace={workspace}
              billingHistory={billingHistory}
              onUndoBilling={handleUndoBilling}
              onOpenProjectYear={handleOpenProjectYear}
              onPreviewReceipt={setPreviewReceipt}
              onStartBillingSession={setActiveBillingSession}
              onRefreshWorkspace={() => refreshWorkspace(settings.rootDir)}
            />
          ) : activeNav === 'cost-centers' ? (
            <CostCentersView
              rootDir={settings.rootDir}
              entries={costCenterEntries}
              categories={workspace.categories}
              onSaveEntries={handleSaveCostCenters}
            />
          ) : activeNav === 'pdf-tool' ? (
            <PdfToolView
              onFilesSaved={() => refreshWorkspace(settings.rootDir)}
              signatureDataUrl={settings.profile.signatureDataUrl}
              costCenterEntries={costCenterEntries}
            />
          ) : activeNav === 'trash' ? (
            <TrashView
              items={trashItems}
              rootDir={settings.rootDir}
              onRefreshAll={() => refreshWorkspace(settings.rootDir)}
            />
          ) : (
            <SettingsView
              ref={settingsViewRef}
              settings={settings}
              onSettingsUpdated={handleSettingsUpdated}
              onDirtyChange={setSettingsDirty}
              updateState={updateState}
              onCheckUpdates={handleCheckUpdates}
              onDownloadUpdate={downloadAppUpdate}
              onInstallUpdate={installAppUpdate}
              onOpenReleasePage={openAppReleasePage}
            />
          )}
        </div>
      </main>

      <CreateProjectModal
        rootDir={settings.rootDir}
        categories={workspace.categories}
        costCenterEntries={costCenterEntries}
        isOpen={createProjectOpen}
        onClose={() => setCreateProjectOpen(false)}
        onCreate={handleCreateProject}
      />

      <CreateYearModal
        project={createYearProject}
        costCenterEntries={costCenterEntries}
        onClose={() => setCreateYearProject(null)}
        onCreate={handleCreateYear}
      />

      <ReceiptPreviewModal
        receipt={previewReceipt}
        onClose={() => setPreviewReceipt(null)}
      />

      {pendingNavAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Ungespeicherte Einstellungen
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Du hast Änderungen in den Einstellungen vorgenommen, die noch nicht gespeichert
                  wurden. Möchtest du sie vor dem Verlassen speichern?
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingNavAction(null)}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <X className="h-3.5 w-3.5" />
                <span>Abbrechen</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = pendingNavAction;
                  settingsViewRef.current?.resetForm();
                  setSettingsDirty(false);
                  setPendingNavAction(null);
                  action();
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Verwerfen</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ok = await settingsViewRef.current?.saveSettings();
                  if (ok) {
                    const action = pendingNavAction;
                    setSettingsDirty(false);
                    setPendingNavAction(null);
                    action();
                  } else {
                    setPendingNavAction(null);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700"
              >
                <Save className="h-3.5 w-3.5" />
                <span>Speichern</span>
              </button>
            </div>
          </div>
        </div>
      )}
        </div>
      </div>
    </>
  );
}
