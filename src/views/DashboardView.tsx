import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  ExternalLink,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import clsx from 'clsx';
import type {
  AppSettings,
  BillingHistoryEntry,
  BillingSession,
  CategoryName,
  CloudSyncStatus,
  ReceiptMetaPatch,
  ScannedProjectNode,
  ScannedReceiptItem,
  ScannedYearNode,
  UndoBillingResult,
  WorkspaceScanResult,
} from '../types/accounting';
import type { NavSection } from '../components/layout/Sidebar';
import {
  saveReceiptsMetadata,
  updateYearAdvanceAmount,
} from '../services/accountingBridge';
import { extractReceiptsBatchForUi } from '../services/aiClientHelper';
import { formatEuro, parseGermanAmount } from '../utils/currency';
import { openFolderInExplorer } from '../services/fileSystemBridge';
import { BillingHistoryCard } from '../components/common/BillingHistoryCard';
import { useToast } from '../components/common/ToastContext';

interface DashboardViewProps {
  settings: AppSettings;
  workspace: WorkspaceScanResult;
  isScanning?: boolean;
  cloudSyncStatus?: CloudSyncStatus | null;
  isCloudSyncing?: boolean;
  onActiveSync?: () => void;
  onLaunchNextcloud?: () => void;
  billingHistory: BillingHistoryEntry[];
  onUndoBilling: (historyId: string) => Promise<UndoBillingResult>;
  hasDesktopApi: boolean;
  onPickRootDirAndSave: () => Promise<void>;
  onNavigate: (nav: NavSection) => void;
  onOpenProjectYear: (projectDirPath: string, year: string) => void;
  onOpenCreateProject: () => void;
  onOpenCreateYear: (project: ScannedProjectNode) => void;
  onStartBillingSession: (session: BillingSession) => void;
  onCreateCategory: (name: string) => Promise<void>;
  onDeleteCategory: (name: string) => Promise<void>;
  onRefreshWorkspace: () => Promise<void>;
}

const DEFAULT_CATEGORIES: CategoryName[] = ['Freizeiten', 'Projekte', 'Seminare'];

export function DashboardView({
  settings,
  workspace,
  isScanning = false,
  cloudSyncStatus,
  isCloudSyncing = false,
  onActiveSync,
  onLaunchNextcloud,
  billingHistory,
  onUndoBilling,
  hasDesktopApi,
  onPickRootDirAndSave,
  onNavigate,
  onOpenProjectYear,
  onOpenCreateProject,
  onOpenCreateYear,
  onStartBillingSession,
  onCreateCategory,
  onDeleteCategory,
  onRefreshWorkspace,
}: DashboardViewProps) {
  const toast = useToast();
  const [selectedCategory, setSelectedCategory] = useState<CategoryName | 'ALL'>('ALL');
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddCategory, setShowAddCategory] = useState(false);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [categoryBusy, setCategoryBusy] = useState(false);

  const [editingAdvanceDir, setEditingAdvanceDir] = useState<string | null>(null);
  const [advanceDraft, setAdvanceDraft] = useState('');
  const [savingAdvance, setSavingAdvance] = useState(false);

  const [isScanningReceipts, setIsScanningReceipts] = useState(false);
  const [scanProgress, setScanProgress] = useState<{
    current: number;
    total: number;
    label: string;
  } | null>(null);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [dismissedKeepDownloadedTip, setDismissedKeepDownloadedTip] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ejspdf-dismiss-keep-downloaded-tip') === '1';
    } catch {
      return false;
    }
  });
  const [scanError, setScanError] = useState<string | null>(null);
  const cancelScanRef = useRef(false);

  const availableCategories = useMemo(() => {
    const merged = new Set<string>(
      workspace.categories.length > 0 ? workspace.categories : DEFAULT_CATEGORIES,
    );
    for (const p of workspace.projects) {
      merged.add(p.category);
    }
    return Array.from(merged);
  }, [workspace.categories, workspace.projects]);

  const availableYears = useMemo(() => {
    const yrs = new Set<string>();
    for (const p of workspace.projects) {
      for (const y of p.years) {
        yrs.add(y.year);
      }
    }
    return Array.from(yrs).sort((a, b) => b.localeCompare(a, 'de', { numeric: true }));
  }, [workspace.projects]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return workspace.projects
      .filter((p) => (selectedCategory === 'ALL' ? true : p.category === selectedCategory))
      .map((p) => {
        const matchingYears = p.years.filter((y) =>
          selectedYear === 'ALL' ? true : y.year === selectedYear,
        );
        return { ...p, years: matchingYears };
      })
      .filter((p) => {
        if (selectedYear !== 'ALL' && p.years.length === 0) return false;
        if (!q) return true;
        return (
          p.displayName.toLowerCase().includes(q) ||
          p.folderName.toLowerCase().includes(q) ||
          p.folderCostCenter.toLowerCase().includes(q) ||
          p.years.some((y) => y.costCenter.toLowerCase().includes(q))
        );
      });
  }, [searchQuery, selectedCategory, selectedYear, workspace.projects]);

  const filteredFinancials = useMemo(() => {
    let baabOpenAmount = 0;
    let bavoOpenAmount = 0;
    let otherOpenAmount = 0;
    let advanceTotal = 0;
    let openBaab = 0;
    let doneBaab = 0;
    let openBavo = 0;
    let openOtherCount = 0;
    const unscannedReceipts: ScannedReceiptItem[] = [];
    const untreatedReceipts: ScannedReceiptItem[] = [];

    for (const p of filteredProjects) {
      for (const y of p.years) {
        if (typeof y.bavoAdvanceAmount === 'number') {
          advanceTotal += y.bavoAdvanceAmount;
        }
        openBaab += y.baabOpenCount;
        doneBaab += y.baabDoneCount;
        openBavo += y.bavoOpenCount;
        for (const r of y.receipts) {
          if (r.status === 'open') {
            const amount = typeof r.amount === 'number' && !Number.isNaN(r.amount) ? r.amount : 0;
            if (r.bucket === 'BAAB') {
              baabOpenAmount += amount;
            } else if (r.bucket === 'BAVO') {
              bavoOpenAmount += amount;
            } else {
              otherOpenAmount += amount;
              openOtherCount += 1;
            }
            if (r.amount === null) {
              unscannedReceipts.push(r);
            }
            if (r.amount === null || !r.purpose.trim() || !r.receiptDate.trim()) {
              untreatedReceipts.push(r);
            }
          }
        }
      }
    }

    return {
      baabOpenAmount: Math.round(baabOpenAmount * 100) / 100,
      bavoOpenAmount: Math.round(bavoOpenAmount * 100) / 100,
      otherOpenAmount: Math.round(otherOpenAmount * 100) / 100,
      advanceTotal: Math.round(advanceTotal * 100) / 100,
      openBaab,
      doneBaab,
      openBavo,
      openOtherCount,
      unscannedReceipts,
      untreatedReceipts,
    };
  }, [filteredProjects]);

  const handleScanReceiptList = async (targets: ScannedReceiptItem[], scopeLabel: string) => {
    if (targets.length === 0 || isScanningReceipts) return;
    cancelScanRef.current = false;
    setIsScanningReceipts(true);
    setScanError(null);
    setScanMessage(null);
    setScanProgress({ current: 0, total: targets.length, label: targets[0].fileName });

    try {
      const resultMap = await extractReceiptsBatchForUi(
        targets,
        settings.ai.provider,
        (progress) => {
          setScanProgress({
            current: progress.current,
            total: progress.total,
            label: progress.label,
          });
        },
        () => cancelScanRef.current,
      );

      const patches: ReceiptMetaPatch[] = [];
      let successCount = 0;
      let lastError: string | undefined;

      for (const receipt of targets) {
        const res = resultMap.get(receipt.id);
        if (!res) continue;
        if (res.ok) {
          successCount += 1;
          patches.push({
            yearDirPath: receipt.yearDirPath,
            relativeToYear: receipt.relativeToYear,
            receiptDate: res.receiptDate || receipt.receiptDate,
            purpose: res.purpose || receipt.purpose,
            amount: res.amount !== undefined ? res.amount : receipt.amount,
            costCenter: receipt.costCenter,
            stampPosition: receipt.stampPosition,
            stampEnabled: receipt.stampEnabled,
            extraStamps: receipt.extraStamps,
            coverBoxes: receipt.coverBoxes,
            pageScaleMode: receipt.pageScaleMode,
            selectedPages: receipt.selectedPages,
            pageRotations: receipt.pageRotations,
            aiExtracted: true,
          });
        } else if (!lastError && res.fallbackReason) {
          lastError = res.fallbackReason;
        }
      }

      if (patches.length > 0) {
        await saveReceiptsMetadata(patches);
      }
      await onRefreshWorkspace();

      if (successCount > 0) {
        const msg = `${scopeLabel}: ${successCount} von ${targets.length} Beleg(en) ausgelesen & gespeichert.`;
        setScanMessage(msg);
        toast.success(msg);
      } else if (lastError) {
        setScanError(lastError);
        toast.warning(lastError, 'KI-Scan');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Scan fehlgeschlagen.';
      setScanError(msg);
      toast.error(msg, 'KI-Scan fehlgeschlagen');
    } finally {
      setIsScanningReceipts(false);
      setScanProgress(null);
    }
  };

  const handleSaveYearAdvance = async (yearDirPath: string) => {
    setSavingAdvance(true);
    setScanError(null);
    try {
      const trimmed = advanceDraft.trim();
      const parsed = trimmed === '' ? null : parseGermanAmount(trimmed);
      if (trimmed !== '' && parsed === null) {
        const msg = 'Bitte einen gültigen Barvorschuss-Betrag eingeben (z. B. 500,00).';
        setScanError(msg);
        toast.warning(msg);
        return;
      }
      await updateYearAdvanceAmount(yearDirPath, parsed);
      setEditingAdvanceDir(null);
      await onRefreshWorkspace();
      toast.success('Barvorschuss wurde gespeichert.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Barvorschuss konnte nicht gespeichert werden.';
      setScanError(msg);
      toast.error(msg);
    } finally {
      setSavingAdvance(false);
    }
  };

  const groupedByCategory = useMemo(() => {
    const catsToShow =
      selectedCategory === 'ALL'
        ? availableCategories
        : availableCategories.filter((cat) => cat === selectedCategory);
    const hasActiveFilter = selectedYear !== 'ALL' || searchQuery.trim().length > 0;
    return catsToShow
      .map((cat) => ({
        category: cat,
        dirPath: workspace.categoryDirs[cat] ?? '',
        projects: filteredProjects.filter((p) => p.category === cat),
      }))
      .filter((g) => g.projects.length > 0 || (!hasActiveFilter && Boolean(g.dirPath)));
  }, [availableCategories, filteredProjects, searchQuery, selectedCategory, selectedYear, workspace.categoryDirs]);

  const handleSubmitNewCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCategoryInput.trim();
    if (!trimmed) return;
    setCategoryError(null);
    setCategoryBusy(true);
    try {
      await onCreateCategory(trimmed);
      setNewCategoryInput('');
      setShowAddCategory(false);
    } catch (err) {
      setCategoryError(err instanceof Error ? err.message : 'Kategorie konnte nicht angelegt werden.');
    } finally {
      setCategoryBusy(false);
    }
  };

  const handleRemoveEmptyCategory = async (cat: string) => {
    setCategoryError(null);
    setCategoryBusy(true);
    try {
      await onDeleteCategory(cat);
      if (selectedCategory === cat) setSelectedCategory('ALL');
    } catch (err) {
      setCategoryError(err instanceof Error ? err.message : 'Kategorie konnte nicht entfernt werden.');
    } finally {
      setCategoryBusy(false);
    }
  };

  if (!hasDesktopApi) {
    return (
      <div className="mx-auto max-w-3xl rounded-2xl border border-amber-200 bg-amber-50 p-6 dark:border-amber-900/60 dark:bg-amber-950/30">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          Desktop-Modus erforderlich für Nextcloud-Ordner
        </h2>
        <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">
          Du öffnest die App gerade im Browser. Das automatische Scannen und Verwalten deiner
          lokalen Abrechnungsordner benötigt die Desktop-App (Electron via{' '}
          <code>npm run dev</code>). Das <strong>PDF-Werkzeug</strong> in der Seitenleiste
          funktioniert auch direkt hier im Browser.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('pdf-tool')}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
        >
          <span>Zum PDF-Werkzeug</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    );
  }

  if (!settings.rootDir) {
    return (
      <div className="mx-auto max-w-2xl rounded-3xl border-2 border-dashed border-slate-300 bg-white p-10 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-400">
          <FolderSearch className="h-8 w-8" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          Willkommen bei ejsPDF
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">
          Wähle deinen lokalen Nextcloud-Abrechnungsordner (z. B. <code>/Abrechnung</code> mit
          <code> Freizeiten/</code>, <code>Projekte/</code>, <code>Seminare/</code>), um alle
          offenen Belege und Projekte direkt auf dem Dashboard zu sehen.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onPickRootDirAndSave}
            className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-brand-700"
          >
            <FolderOpen className="h-4 w-4" />
            <span>Hauptordner auswählen...</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Settings className="h-4 w-4" />
            <span>Einstellungen öffnen</span>
          </button>
        </div>
      </div>
    );
  }

  if (!workspace.exists && (!isScanning || Boolean(workspace.scannedAt))) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-rose-200 bg-rose-50 p-6 dark:border-rose-900/60 dark:bg-rose-950/30">
        <h2 className="text-base font-bold text-rose-900 dark:text-rose-200">
          Konfigurierter Hauptordner nicht gefunden
        </h2>
        <p className="mt-1 text-sm text-rose-800 dark:text-rose-300">
          Der Pfad <code>{settings.rootDir}</code> existiert auf diesem Rechner aktuell nicht.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onPickRootDirAndSave}
            className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            <FolderOpen className="h-4 w-4" />
            <span>Anderen Ordner wählen...</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Zu den Einstellungen
          </button>
        </div>
      </div>
    );
  }

  const renderYearRow = (project: ScannedProjectNode, yr: ScannedYearNode) => {
    const totalFiles = yr.receipts.length;
    const isEditingAdvance = editingAdvanceDir === yr.yearDirPath;
    const hasAdvance = yr.bavoAdvanceAmount !== null && yr.bavoAdvanceAmount !== undefined;
    const advanceBudget = yr.bavoAdvanceAmount ?? 0;
    const advanceRemaining = hasAdvance
      ? Math.round((advanceBudget - yr.bavoTotalAmount) * 100) / 100
      : null;
    const advancePercent =
      hasAdvance && advanceBudget > 0
        ? Math.min(100, Math.round((yr.bavoTotalAmount / advanceBudget) * 100))
        : 0;

    return (
      <div
        key={yr.yearDirPath}
        className="space-y-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/50"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg bg-slate-200/80 px-2.5 py-1 text-xs font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-100">
              {yr.year}
            </span>
            {yr.costCenter ? (
              <span className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700 dark:bg-brand-950/60 dark:text-brand-300">
                KSt. {yr.costCenter}
              </span>
            ) : (
              <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                Keine KSt.
              </span>
            )}

            {/* Status BAAB */}
            <span
              className={clsx(
                'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium',
                yr.baabOpenCount > 0
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'
                  : yr.baabDoneCount > 0
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                    : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
              )}
            >
              <span>BAAB:</span>
              {yr.baabOpenCount > 0 ? (
                <strong>{yr.baabOpenCount} offen</strong>
              ) : yr.baabDoneCount > 0 ? (
                <span>{yr.baabDoneCount} erl.</span>
              ) : (
                <span>0</span>
              )}
              {yr.baabOpenCount > 0 && yr.baabDoneCount > 0 && (
                <span className="opacity-75">({yr.baabDoneCount} erl.)</span>
              )}
            </span>

            {/* Status BAVO */}
            {yr.hasBavoDir && (
              <span
                className={clsx(
                  'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium',
                  yr.bavoOpenCount > 0
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'
                    : yr.bavoDoneCount > 0
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                      : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
                )}
              >
                <span>BAVO:</span>
                {yr.bavoOpenCount > 0 ? (
                  <strong>{yr.bavoOpenCount} offen</strong>
                ) : yr.bavoDoneCount > 0 ? (
                  <span>{yr.bavoDoneCount} erl.</span>
                ) : (
                  <span>0</span>
                )}
              </span>
            )}

            {/* Andere Ausgaben */}
            {(yr.hasOtherDir || yr.otherCount > 0) && (
              <span className="rounded-full bg-slate-200/80 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                Andere: {yr.otherCount}
              </span>
            )}

            {/* Lose Rechnungen */}
            {yr.looseCount > 0 && (
              <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-medium text-sky-800 dark:bg-sky-900/40 dark:text-sky-200">
                {yr.looseCount} Lose
              </span>
            )}

            {/* Status Quittung + Datum + Belegzahl + Neue seit Quittung */}
            <span
              className={clsx(
                'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium',
                yr.quittungStatus === 'done'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                  : totalFiles === 0
                    ? 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
                    : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
              )}
            >
              {yr.quittungStatus === 'done' ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : (
                <Clock className="h-3 w-3" />
              )}
              <span>
                {yr.quittungStatus === 'done' && yr.quittungCreatedAt
                  ? `Quittung · ${new Date(yr.quittungCreatedAt).toLocaleDateString('de-DE')}${typeof yr.quittungBilledCount === 'number' ? ` (${yr.quittungBilledCount})` : ''}`
                  : totalFiles === 0
                    ? 'Quittung: leer'
                    : 'Quittung: offen'}
              </span>
            </span>

            {yr.quittungStatus === 'done' && yr.quittungOutputPath && window.ejsApi?.isElectron && (
              <button
                type="button"
                onClick={() => void window.ejsApi?.openPath(yr.quittungOutputPath!)}
                title={`Fertige Quittung öffnen (${yr.quittungOutputFile ?? ''})`}
                className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300"
              >
                <ExternalLink className="h-2.5 w-2.5" />
                <span>Öffnen</span>
              </button>
            )}

            {yr.newReceiptsSinceQuittung > 0 && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                +{yr.newReceiptsSinceQuittung} neue Belege
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {yr.unscannedCount > 0 && (
              <button
                type="button"
                disabled={isScanningReceipts}
                onClick={() =>
                  void handleScanReceiptList(
                    yr.receipts.filter((r) => r.amount === null),
                    `${project.displayName} (${yr.year})`,
                  )
                }
                title="Ungescannte Belege in diesem Jahr jetzt per KI auslesen"
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-45 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200"
              >
                <Bot className="h-3.5 w-3.5" />
                <span>Scannen ({yr.unscannedCount})</span>
              </button>
            )}
            {yr.hasBavoDir && yr.bavoOpenCount > 0 && (
              <button
                type="button"
                onClick={() =>
                  onStartBillingSession({
                    mode: 'BAVO',
                    title: `BAVO · ${project.displayName} (${yr.year})`,
                    projectDisplayName: project.displayName,
                    projectDirPath: project.dirPath,
                    year: yr.year,
                    yearDirPath: yr.yearDirPath,
                    costCenter: yr.costCenter,
                    receipts: yr.receipts.filter((r) => r.bucket === 'BAVO' && r.status === 'open'),
                  })
                }
                className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200"
              >
                BAVO ({yr.bavoOpenCount})
              </button>
            )}
            {totalFiles > 0 && (
              <button
                type="button"
                onClick={() =>
                  onStartBillingSession({
                    mode: 'QUITTUNG',
                    title: `Quittung · ${project.displayName} (${yr.year})`,
                    projectDisplayName: project.displayName,
                    projectDirPath: project.dirPath,
                    year: yr.year,
                    yearDirPath: yr.yearDirPath,
                    costCenter: yr.costCenter,
                    receipts: yr.receipts,
                  })
                }
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
              >
                Quittung
              </button>
            )}
            <button
              type="button"
              onClick={() => void openFolderInExplorer(yr.yearDirPath)}
              title={`Jahresordner öffnen (${yr.yearDirPath})`}
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 transition-colors hover:border-brand-400 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <FolderOpen className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onOpenProjectYear(project.dirPath, yr.year)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-brand-400 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-brand-600 dark:hover:text-brand-300"
            >
              <span>Belege verwalten ({totalFiles})</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Finanz- & Barvorschuss-Zeile pro Freizeit/Jahr */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 pt-2 text-[11px] dark:border-slate-800/80">
          <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300">
            <span>
              BAAB: <strong className="text-slate-800 dark:text-slate-100">{formatEuro(yr.baabTotalAmount)}</strong>
            </span>
            {(yr.hasBavoDir || yr.bavoTotalAmount > 0) && (
              <>
                <span>·</span>
                <span>
                  BAVO: <strong className="text-slate-800 dark:text-slate-100">{formatEuro(yr.bavoTotalAmount)}</strong>
                </span>
              </>
            )}
            <span>·</span>
            <span>
              Andere: <strong className="text-slate-800 dark:text-slate-100">{formatEuro(yr.otherTotalAmount)}</strong>
            </span>
            <span>·</span>
            <span className="font-semibold text-brand-700 dark:text-brand-300">
              Jahressumme: <strong>{formatEuro(yr.totalAmount)}</strong>
            </span>
            {yr.unscannedCount > 0 && (
              <span className="text-amber-600 dark:text-amber-400">
                ({yr.unscannedCount} ohne Betrag)
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isEditingAdvance ? (
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-slate-600 dark:text-slate-300">Barvorschuss (€):</span>
                <input
                  type="text"
                  value={advanceDraft}
                  onChange={(e) => setAdvanceDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSaveYearAdvance(yr.yearDirPath);
                    if (e.key === 'Escape') setEditingAdvanceDir(null);
                  }}
                  placeholder="z. B. 500,00"
                  autoFocus
                  className="w-24 rounded-lg border border-brand-400 bg-white px-2 py-0.5 text-right text-xs font-semibold text-slate-900 focus:outline-none dark:bg-slate-800 dark:text-white"
                />
                <button
                  type="button"
                  disabled={savingAdvance}
                  onClick={() => void handleSaveYearAdvance(yr.yearDirPath)}
                  className="rounded-md bg-emerald-600 p-1 text-white hover:bg-emerald-700"
                  title="Barvorschuss speichern"
                >
                  <Check className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditingAdvanceDir(null)}
                  className="rounded-md bg-slate-200 p-1 text-slate-600 dark:bg-slate-700 dark:text-slate-200"
                  title="Abbrechen"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ) : hasAdvance ? (
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <Wallet className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Barvorschuss: {formatEuro(yr.bavoTotalAmount)} / {formatEuro(advanceBudget)}
                  </span>
                </div>
                <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className={clsx(
                      'h-full rounded-full transition-all',
                      advanceRemaining !== null && advanceRemaining < 0
                        ? 'bg-rose-500'
                        : 'bg-sky-500',
                    )}
                    style={{ width: `${advancePercent}%` }}
                  />
                </div>
                {advanceRemaining !== null && (
                  <span
                    className={clsx(
                      'rounded-full px-2 py-0.5 font-bold',
                      advanceRemaining >= 0
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                        : 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200',
                    )}
                  >
                    {advanceRemaining >= 0
                      ? `übrig: ${formatEuro(advanceRemaining)}`
                      : `überzogen: ${formatEuro(Math.abs(advanceRemaining))}`}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditingAdvanceDir(yr.yearDirPath);
                    setAdvanceDraft(advanceBudget.toFixed(2).replace('.', ','));
                  }}
                  title="Barvorschuss anpassen"
                  className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-800"
                >
                  <Pencil className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setEditingAdvanceDir(yr.yearDirPath);
                  setAdvanceDraft('');
                }}
                className="inline-flex items-center gap-1 rounded-md border border-dashed border-slate-300 px-2 py-0.5 text-[11px] font-medium text-slate-500 hover:border-sky-400 hover:text-sky-700 dark:border-slate-700 dark:text-slate-400 dark:hover:text-sky-300"
              >
                <Wallet className="h-3 w-3" />
                <span>+ Barvorschuss eintragen</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Kopfzeile + Hauptaktion */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Abrechnungs-Dashboard
          </h2>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>
              Arbeitsordner: <code>{workspace.rootDir}</code>
            </span>
            {workspace.rootDir && (
              <button
                type="button"
                onClick={() => void openFolderInExplorer(workspace.rootDir)}
                title="Arbeitsordner im Finder / Explorer öffnen"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <FolderOpen className="h-3 w-3" />
                <span>Ordner öffnen</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {filteredFinancials.unscannedReceipts.length > 0 && (
            <button
              type="button"
              disabled={isScanningReceipts}
              onClick={() =>
                void handleScanReceiptList(
                  filteredFinancials.unscannedReceipts,
                  selectedYear === 'ALL' ? 'Alle Jahre' : `Jahr ${selectedYear}`,
                )
              }
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:opacity-50"
            >
              {isScanningReceipts ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Bot className="h-4 w-4" />
              )}
              <span>
                Neue Belege scannen ({filteredFinancials.unscannedReceipts.length})
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenCreateProject}
            className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-700"
          >
            <FolderPlus className="h-4 w-4" />
            <span>Neues Projekt / Freizeit anlegen</span>
          </button>
        </div>
      </div>

      {scanProgress && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-medium text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200">
          <div className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>
              KI-Scan {scanProgress.current} von {scanProgress.total}:{' '}
              <strong>{scanProgress.label}</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              cancelScanRef.current = true;
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-white/80 px-2.5 py-1 text-xs font-semibold text-indigo-800 dark:bg-slate-800 dark:text-indigo-200"
          >
            <X className="h-3 w-3" />
            <span>Abbrechen</span>
          </button>
        </div>
      )}

      {scanMessage && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{scanMessage}</span>
        </div>
      )}

      {scanError && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          {scanError}
        </div>
      )}

      {/* Dezente Nextcloud-Hinweise (nur bei Konflikt, pausierter/beendeter App oder Tipp) */}
      {cloudSyncStatus && cloudSyncStatus.conflictFiles.length > 0 && (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <div className="min-w-0 space-y-1">
              <p className="font-bold">
                {cloudSyncStatus.conflictFiles.length} Nextcloud-Konfliktdatei
                {cloudSyncStatus.conflictFiles.length === 1 ? '' : 'en'} erkannt
              </p>
              <p className="text-[11px] text-rose-800 dark:text-rose-300">
                Bitte kurz prüfen, welche Version aktuell ist:
              </p>
              <ul className="space-y-0.5 text-[11px]">
                {cloudSyncStatus.conflictFiles.slice(0, 3).map((file) => (
                  <li key={file} className="truncate">
                    <code>{file}</code>
                  </li>
                ))}
                {cloudSyncStatus.conflictFiles.length > 3 && (
                  <li className="opacity-75">
                    … und {cloudSyncStatus.conflictFiles.length - 3} weitere
                  </li>
                )}
              </ul>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void openFolderInExplorer(settings.rootDir)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-200"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Im Ordner zeigen</span>
          </button>
        </div>
      )}

      {cloudSyncStatus?.isNextcloudFolder &&
        (cloudSyncStatus.nextcloudAppRunning === false || cloudSyncStatus.syncPaused) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <Cloud className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <div>
                <p className="font-bold">
                  {cloudSyncStatus.nextcloudAppRunning === false
                    ? 'Nextcloud-Desktop-App läuft aktuell nicht'
                    : 'Nextcloud-Synchronisierung ist pausiert'}
                </p>
                <p className="text-[11px] text-amber-800 dark:text-amber-300">
                  {cloudSyncStatus.nextcloudAppRunning === false
                    ? 'Änderungen von Kolleg:innen werden erst wieder abgeglichen, wenn Nextcloud läuft.'
                    : 'Bitte die Synchronisierung in der Nextcloud-App wieder fortsetzen.'}
                </p>
              </div>
            </div>
            {cloudSyncStatus.nextcloudAppRunning === false && onLaunchNextcloud && (
              <button
                type="button"
                onClick={onLaunchNextcloud}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
              >
                <Cloud className="h-3.5 w-3.5" />
                <span>Nextcloud starten</span>
              </button>
            )}
          </div>
        )}

      {cloudSyncStatus?.provider === 'macos-fileprovider' &&
        cloudSyncStatus.keepDownloaded === false &&
        !dismissedKeepDownloadedTip && (
          <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50/90 px-4 py-3 text-xs text-sky-950 dark:border-sky-900/60 dark:bg-sky-950/35 dark:text-sky-100">
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
              <div className="space-y-0.5">
                <p className="font-bold">Tipp für zuverlässige Nextcloud-Sync auf dem Mac</p>
                <p className="text-[11px] leading-relaxed text-sky-800 dark:text-sky-200/90">
                  macOS hält diesen CloudStorage-Ordner nur bei Bedarf lokal. Klicke im Finder mit
                  Rechtsklick auf <code>Abrechnung</code> und wähle{' '}
                  <strong>„Download behalten“</strong>, damit neue Belege automatisch und vollständig
                  auf deinem Mac landen.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {onActiveSync && (
                <button
                  type="button"
                  disabled={isCloudSyncing || isScanning}
                  onClick={onActiveSync}
                  className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  <RefreshCw className={clsx('h-3.5 w-3.5', isCloudSyncing && 'animate-spin')} />
                  <span>{isCloudSyncing ? 'Aktualisiere…' : 'Ordner prüfen'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void openFolderInExplorer(settings.rootDir)}
                className="inline-flex items-center gap-1 rounded-xl border border-sky-300 bg-white px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-slate-900 dark:text-sky-200"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>Im Finder zeigen</span>
              </button>
              <button
                type="button"
                aria-label="Hinweis ausblenden"
                onClick={() => {
                  setDismissedKeepDownloadedTip(true);
                  try {
                    localStorage.setItem('ejspdf-dismiss-keep-downloaded-tip', '1');
                  } catch {
                    // Ignore storage errors
                  }
                }}
                className="rounded-lg p-1.5 text-sky-600 hover:bg-sky-100 dark:text-sky-300 dark:hover:bg-sky-900/50"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

      {/* KPI-Leiste: Nur offene Beträge + unbehandelte Belege */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('baab')}
          className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-amber-400 dark:border-slate-800 dark:bg-slate-900"
        >
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              BAAB (Offen)
            </p>
            <p className="mt-1 text-xl font-bold text-amber-600 dark:text-amber-400">
              {formatEuro(filteredFinancials.baabOpenAmount)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {filteredFinancials.openBaab} offen · {filteredFinancials.doneBaab} erl.
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400">
            <Receipt className="h-5 w-5" />
          </div>
        </button>

        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              BAVO (Offen)
            </p>
            <p className="mt-1 text-xl font-bold text-sky-700 dark:text-sky-300">
              {formatEuro(filteredFinancials.bavoOpenAmount)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {filteredFinancials.openBavo} offen
              {filteredFinancials.advanceTotal > 0
                ? ` · Vorschuss ${formatEuro(filteredFinancials.advanceTotal)}`
                : ''}
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-950/50 dark:text-sky-400">
            <Layers className="h-5 w-5" />
          </div>
        </div>

        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Andere Ausgaben (Offen)
            </p>
            <p className="mt-1 text-xl font-bold text-slate-900 dark:text-white">
              {formatEuro(filteredFinancials.otherOpenAmount)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {filteredFinancials.openOtherCount}{' '}
              {filteredFinancials.openOtherCount === 1 ? 'offener Beleg' : 'offene Belege'} (ohne BAAB/BAVO)
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            <FolderOpen className="h-5 w-5" />
          </div>
        </div>

        <button
          type="button"
          disabled={filteredFinancials.unscannedReceipts.length === 0 || isScanningReceipts}
          onClick={() =>
            void handleScanReceiptList(
              filteredFinancials.unscannedReceipts,
              selectedYear === 'ALL' ? 'Alle Jahre' : selectedYear,
            )
          }
          title={
            filteredFinancials.unscannedReceipts.length > 0
              ? 'Klicken, um alle offenen Belege ohne Betrag per KI zu scannen'
              : 'Alle offenen Belege haben bereits einen Betrag'
          }
          className={clsx(
            'flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition dark:border-slate-800 dark:bg-slate-900',
            filteredFinancials.unscannedReceipts.length > 0 && !isScanningReceipts
              ? 'cursor-pointer hover:border-indigo-400'
              : 'cursor-default',
          )}
        >
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Unbehandelte Belege
            </p>
            <p
              className={clsx(
                'mt-1 text-xl font-bold',
                filteredFinancials.untreatedReceipts.length > 0
                  ? 'text-indigo-700 dark:text-indigo-300'
                  : 'text-emerald-700 dark:text-emerald-400',
              )}
            >
              {filteredFinancials.untreatedReceipts.length}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {filteredFinancials.untreatedReceipts.length === 0
                ? 'Alle offenen Belege erfasst'
                : filteredFinancials.unscannedReceipts.length > 0
                  ? `${filteredFinancials.unscannedReceipts.length} ohne Betrag · Klick für KI-Scan`
                  : `${filteredFinancials.untreatedReceipts.length} ohne Datum/Zweck`}
            </p>
          </div>
          <div
            className={clsx(
              'flex h-10 w-10 items-center justify-center rounded-xl',
              filteredFinancials.untreatedReceipts.length > 0
                ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-400'
                : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400',
            )}
          >
            {filteredFinancials.untreatedReceipts.length > 0 ? (
              <Bot className="h-5 w-5" />
            ) : (
              <CheckCircle2 className="h-5 w-5" />
            )}
          </div>
        </button>
      </section>

      {/* Filter- & Suchleiste + Kategorieverwaltung */}
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['ALL', ...availableCategories] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={clsx(
                  'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                  selectedCategory === cat
                    ? 'bg-brand-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700',
                )}
              >
                {cat === 'ALL' ? 'Alle Kategorien' : cat}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setShowAddCategory((v) => !v);
                setCategoryError(null);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-dashed border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:border-brand-400 hover:text-brand-700 dark:border-slate-700 dark:text-slate-300 dark:hover:border-brand-500 dark:hover:text-brand-300"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Kategorie</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="ALL">Alle Jahre</option>
              {availableYears.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Projekt oder Kostenstelle..."
                className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>
        </div>

        {showAddCategory && (
          <form
            onSubmit={handleSubmitNewCategory}
            className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800"
          >
            <input
              type="text"
              value={newCategoryInput}
              onChange={(e) => setNewCategoryInput(e.target.value)}
              placeholder="Neue Kategorie (z. B. Jugendgruppen, Sondermittel)..."
              required
              className="min-w-[240px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
            <button
              type="submit"
              disabled={categoryBusy}
              className="rounded-xl bg-brand-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              Kategorie anlegen
            </button>
            <button
              type="button"
              onClick={() => setShowAddCategory(false)}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
            >
              Abbrechen
            </button>
          </form>
        )}

        {categoryError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
            {categoryError}
          </div>
        )}
      </section>

      {/* Projektliste nach Kategorien */}
      {groupedByCategory.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
          Keine passenden Projekte oder Kategorien gefunden. Lege eine neue Kategorie oder ein
          neues Projekt an.
        </div>
      ) : (
        <div className="space-y-6">
          {groupedByCategory.map((group) => (
            <section key={group.category} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {group.category} ({group.projects.length})
                </h3>

                <div className="flex items-center gap-2">
                  {group.dirPath && (
                    <button
                      type="button"
                      onClick={() => void openFolderInExplorer(group.dirPath)}
                      title={`Kategorie-Ordner „${group.category}“ öffnen`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>Ordner öffnen</span>
                    </button>
                  )}
                  {group.projects.length === 0 && group.dirPath && (
                    <button
                      type="button"
                      disabled={categoryBusy}
                      onClick={() => void handleRemoveEmptyCategory(group.category)}
                      title="Leere Kategorie entfernen"
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Entfernen</span>
                    </button>
                  )}
                </div>
              </div>

              {group.projects.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-white/60 px-4 py-5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-400">
                  Diese Kategorie ist noch leer – erstelle über „Neues Projekt / Freizeit anlegen“
                  das erste Projekt darin oder entferne die Kategorie.
                </div>
              ) : (
                <div className="space-y-3">
                  {group.projects.map((project) => (
                    <article
                      key={project.id}
                      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h4 className="text-base font-bold text-slate-900 dark:text-white">
                            {project.displayName}
                          </h4>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void openFolderInExplorer(project.dirPath)}
                            title={`Projektordner öffnen (${project.dirPath})`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                            <span>Ordner</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenCreateYear(project)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                          >
                            <CalendarPlus className="h-3.5 w-3.5" />
                            <span>+ Jahr</span>
                          </button>
                        </div>
                      </div>

                      {project.years.length === 0 ? (
                        <p className="mt-2 text-xs text-slate-400">
                          Noch keine Jahresordner vorhanden.
                        </p>
                      ) : (
                        <div className="mt-3 space-y-2">
                          {project.years.map((yr) => renderYearRow(project, yr))}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      <BillingHistoryCard
        entries={billingHistory}
        title="Letzte fertige Abrechnungen"
        onUndoBilling={onUndoBilling}
      />
    </div>
  );
}
