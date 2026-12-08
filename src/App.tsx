import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Save, Trash2, X } from 'lucide-react';
import type {
  AppSettings,
  BillingSession,
  CostCenterEntry,
  CreateProjectInput,
  CreateYearInput,
  ScannedProjectNode,
  ScannedReceiptItem,
  TrashItem,
  WorkspaceScanResult,
} from './types/accounting';
import {
  createAccountingCategory,
  createAccountingProject,
  createAccountingYear,
  deleteAccountingCategory,
  getAppSettings,
  getCostCenterRegistry,
  hasAccountingDesktopApi,
  listAppTrash,
  pickWorkspaceRootDir,
  saveCostCenterRegistry,
  scanAccountingWorkspace,
  updateAppSettings,
} from './services/accountingBridge';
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

export default function App() {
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
  const [isScanning, setIsScanning] = useState(false);

  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [createYearProject, setCreateYearProject] = useState<ScannedProjectNode | null>(null);

  const settingsViewRef = useRef<SettingsViewHandle>(null);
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

  const refreshWorkspace = useCallback(async (customRootDir?: string) => {
    setIsScanning(true);
    try {
      const [scan, trash, registry] = await Promise.all([
        scanAccountingWorkspace(customRootDir),
        listAppTrash(),
        getCostCenterRegistry(customRootDir),
      ]);
      setWorkspace(scan);
      setTrashItems(trash);
      setCostCenterEntries(registry);
    } finally {
      setIsScanning(false);
    }
  }, []);

  useEffect(() => {
    const init = async () => {
      const loaded = await getAppSettings();
      setSettings(loaded);
      if (loaded.rootDir) {
        await refreshWorkspace(loaded.rootDir);
      }
    };
    void init();
  }, [refreshWorkspace]);

  const handleSettingsUpdated = async (next: AppSettings) => {
    setSettings(next);
    if (next.rootDir) {
      await refreshWorkspace(next.rootDir);
    } else {
      setWorkspace(INITIAL_WORKSPACE);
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

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <Sidebar
        activeNav={activeNav}
        onSelectNav={handleSelectNav}
        openBaabCount={workspace.summary.totalOpenBaab}
        trashCount={trashItems.length}
        isScanning={isScanning}
        onRefreshWorkspace={() => void refreshWorkspace(settings.rootDir)}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        hasRootDir={Boolean(settings.rootDir)}
      />

      <main className="flex-1 overflow-y-auto px-6 py-6">
        <div className={activeBillingSession ? 'mx-auto max-w-[1480px]' : 'mx-auto max-w-6xl'}>
          {activeBillingSession ? (
            <BillingSessionView
              session={activeBillingSession}
              settings={settings}
              onBack={() => setActiveBillingSession(null)}
              onPreviewReceipt={setPreviewReceipt}
              onRefreshWorkspace={() => refreshWorkspace(settings.rootDir)}
            />
          ) : activeNav === 'dashboard' && activeDetail ? (
            <ProjectYearDetailView
              project={activeDetail.project}
              yearNode={activeDetail.yearNode}
              onBack={() => setSelectedTarget(null)}
              onRefreshWorkspace={() => refreshWorkspace(settings.rootDir)}
              onPreviewReceipt={setPreviewReceipt}
              onStartBillingSession={setActiveBillingSession}
            />
          ) : activeNav === 'dashboard' ? (
            <DashboardView
              settings={settings}
              workspace={workspace}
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
              onOpenProjectYear={handleOpenProjectYear}
              onGoToDashboard={() => handleSelectNav('dashboard')}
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
            <PdfToolView />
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
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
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
  );
}
