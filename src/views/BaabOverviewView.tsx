import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  CheckSquare,
  Eye,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Receipt,
  Search,
  Square,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  BillingHistoryEntry,
  BillingSession,
  CategoryName,
  ReceiptMetaPatch,
  ScannedReceiptItem,
  UndoBillingResult,
  WorkspaceScanResult,
} from '../types/accounting';
import { formatBytes, formatDateShort } from '../services/documentSorting';
import { saveReceiptsMetadata } from '../services/accountingBridge';
import { extractReceiptsBatchForUi } from '../services/aiClientHelper';
import { openFolderInExplorer } from '../services/fileSystemBridge';
import { formatEuro } from '../utils/currency';
import { BillingHistoryCard } from '../components/common/BillingHistoryCard';
import { useToast } from '../components/common/ToastContext';

interface BaabOverviewViewProps {
  settings: AppSettings;
  workspace: WorkspaceScanResult;
  billingHistory: BillingHistoryEntry[];
  onUndoBilling: (historyId: string) => Promise<UndoBillingResult>;
  onOpenProjectYear: (projectDirPath: string, year: string) => void;
  onGoToDashboard: () => void;
  onPreviewReceipt: (receipt: ScannedReceiptItem) => void;
  onStartBillingSession: (session: BillingSession) => void;
  onRefreshWorkspace: () => Promise<void>;
}

export function BaabOverviewView({
  settings,
  workspace,
  billingHistory,
  onUndoBilling,
  onOpenProjectYear,
  onGoToDashboard,
  onPreviewReceipt,
  onStartBillingSession,
  onRefreshWorkspace,
}: BaabOverviewViewProps) {
  const toast = useToast();
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | CategoryName>('ALL');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(workspace.openBaabReceipts.map((r) => r.id)),
  );

  const [isScanningAi, setIsScanningAi] = useState(false);
  const [scanProgress, setScanProgress] = useState<{
    current: number;
    total: number;
    fileName: string;
  } | null>(null);
  const [scanNotice, setScanNotice] = useState<{
    type: 'success' | 'warning';
    text: string;
  } | null>(null);
  const cancelScanRef = useRef(false);

  useEffect(() => {
    const validIds = new Set(workspace.openBaabReceipts.map((r) => r.id));
    setSelectedIds((prev) => {
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
      }
      if (prev.size === 0 && validIds.size > 0) {
        return validIds;
      }
      return next;
    });
  }, [workspace.openBaabReceipts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workspace.openBaabReceipts.filter((item) => {
      if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.fileName.toLowerCase().includes(q) ||
        item.projectDisplayName.toLowerCase().includes(q) ||
        item.costCenter.toLowerCase().includes(q) ||
        item.purpose.toLowerCase().includes(q)
      );
    });
  }, [categoryFilter, search, workspace.openBaabReceipts]);

  const selectedReceipts = useMemo(
    () => workspace.openBaabReceipts.filter((r) => selectedIds.has(r.id)),
    [selectedIds, workspace.openBaabReceipts],
  );

  const unextractedCount = useMemo(
    () => workspace.openBaabReceipts.filter((r) => r.amount === null).length,
    [workspace.openBaabReceipts],
  );

  const liveSummary = useMemo(() => {
    let sum = 0;
    let missingAmountCount = 0;
    for (const item of selectedReceipts) {
      if (item.amount === null || item.amount === undefined) {
        missingAmountCount += 1;
      } else {
        sum += item.amount;
      }
    }
    return {
      sum: Math.round(sum * 100) / 100,
      missingAmountCount,
    };
  }, [selectedReceipts]);

  const toggleItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const selectFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const item of filtered) {
        next.add(item.id);
      }
      return next;
    });
  };

  const deselectAll = () => {
    setSelectedIds(new Set());
  };

  const handleBatchAiScan = async () => {
    const targets = workspace.openBaabReceipts.filter((r) => r.amount === null);
    if (targets.length === 0) return;

    cancelScanRef.current = false;
    setIsScanningAi(true);
    setScanNotice(null);

    let successCount = 0;
    let lastFallback: string | undefined;

    try {
      const resultMap = await extractReceiptsBatchForUi(
        targets,
        settings.ai.provider,
        (progress) => {
          setScanProgress({
            current: progress.current,
            total: progress.total,
            fileName: progress.label,
          });
        },
        () => cancelScanRef.current,
      );

      const patches: ReceiptMetaPatch[] = [];
      for (const item of targets) {
        const res = resultMap.get(item.id);
        if (res?.ok) {
          successCount += 1;
          patches.push({
            yearDirPath: item.yearDirPath,
            relativeToYear: item.relativeToYear,
            receiptDate: res.receiptDate || item.receiptDate,
            purpose: res.purpose || item.purpose,
            amount: res.amount ?? item.amount,
            costCenter: item.costCenter,
            aiExtracted: true,
          });
        } else if (res?.fallbackReason && !lastFallback) {
          lastFallback = res.fallbackReason;
        }
      }

      if (patches.length > 0) {
        await saveReceiptsMetadata(patches);
      }

      await onRefreshWorkspace();

      if (successCount > 0) {
        const msg = `${successCount} von ${targets.length} Belegen erfolgreich per KI ausgelesen. Die Live-Summe wurde aktualisiert.`;
        setScanNotice({
          type: 'success',
          text: msg,
        });
        toast.success(msg);
      } else if (lastFallback) {
        const msg = `${lastFallback} Du kannst auf „Review & Stempel öffnen“ klicken und Beträge im Split-View manuell eintragen.`;
        setScanNotice({
          type: 'warning',
          text: msg,
        });
        toast.warning(msg, 'KI-Scan');
      }
    } finally {
      setIsScanningAi(false);
      setScanProgress(null);
    }
  };

  const handleLaunchBaab = () => {
    if (selectedReceipts.length === 0) return;
    onStartBillingSession({
      mode: 'BAAB',
      title: `Barabrechnung (${selectedReceipts.length} Belege)`,
      receipts: selectedReceipts,
    });
  };

  return (
    <div className="space-y-5 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Barabrechnungen (BAAB)
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Lies neue Belege per KI aus, wähle gewünschte Belege per Checkbox aus und behalte
            die Live-Summe im Blick.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {unextractedCount > 0 && (
            <button
              type="button"
              onClick={handleBatchAiScan}
              disabled={isScanningAi}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
            >
              {isScanningAi ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Bot className="h-3.5 w-3.5" />
              )}
              <span>Neue Belege per KI auslesen ({unextractedCount})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void openFolderInExplorer(settings.rootDir)}
            disabled={!settings.rootDir}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Arbeitsordner öffnen</span>
          </button>

          <button
            type="button"
            onClick={onGoToDashboard}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Zum Dashboard
          </button>
        </div>
      </div>

      {/* Fortschritt / Hinweise vom KI-Scan */}
      {scanProgress && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs font-medium text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200">
          <div className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>
              KI-Scan ({scanProgress.current}/{scanProgress.total}):{' '}
              <strong>{scanProgress.fileName}</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              cancelScanRef.current = true;
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-white/80 px-2.5 py-1 text-xs font-semibold text-indigo-800 hover:bg-white dark:bg-slate-800 dark:text-indigo-200"
          >
            <X className="h-3 w-3" />
            <span>Abbrechen</span>
          </button>
        </div>
      )}

      {scanNotice && (
        <div
          className={
            scanNotice.type === 'success'
              ? 'flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
              : 'flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200'
          }
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{scanNotice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setScanNotice(null)}
            className="text-xs underline"
          >
            Schließen
          </button>
        </div>
      )}

      {/* Filter & Auswahl-Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', ...Array.from(new Set([...workspace.categories, ...workspace.openBaabReceipts.map((r) => r.category)]))] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={
                categoryFilter === cat
                  ? 'rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white'
                  : 'rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }
            >
              {cat === 'ALL' ? `Alle (${workspace.openBaabReceipts.length})` : cat}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={selectFiltered}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <CheckSquare className="h-3.5 w-3.5" />
            <span>Sichtbare wählen</span>
          </button>
          <button
            type="button"
            onClick={deselectAll}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Square className="h-3.5 w-3.5" />
            <span>Keine wählen</span>
          </button>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Beleg, Projekt, Zweck, KSt..."
              className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/70 p-12 text-center dark:border-slate-800 dark:bg-slate-900/50">
          <Receipt className="mb-3 h-10 w-10 text-slate-400" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            Keine offenen BAAB-Belege gefunden
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Lege Belege in einem <code>BAAB/</code>-Ordner ab oder füge sie über ein Projekt auf dem
            Dashboard hinzu.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => {
            const isChecked = selectedIds.has(item.id);
            return (
              <article
                key={item.id}
                onClick={() => toggleItem(item.id)}
                className={
                  isChecked
                    ? 'flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-300 bg-white px-4 py-3 shadow-sm transition-colors dark:border-brand-700 dark:bg-slate-900'
                    : 'flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white/75 px-4 py-3 opacity-75 transition-colors hover:opacity-100 dark:border-slate-800 dark:bg-slate-900/60'
                }
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => toggleItem(item.id)}
                    onClick={(e) => e.stopPropagation()}
                    className="h-4 w-4 cursor-pointer rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />

                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400">
                    {item.fileType === 'pdf' ? (
                      <FileText className="h-4 w-4" />
                    ) : (
                      <ImageIcon className="h-4 w-4" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {item.fileName}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {item.fileType}
                      </span>
                      <span className="rounded-md bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 dark:bg-brand-950/60 dark:text-brand-300">
                        KSt. {item.costCenter || '–'}
                      </span>
                      {item.amount !== null ? (
                        <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                          {formatEuro(item.amount)}
                        </span>
                      ) : (
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                          Betrag offen
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>
                        {item.category} / {item.projectDisplayName} ({item.year})
                      </span>
                      {item.purpose && (
                        <>
                          <span>·</span>
                          <span className="text-slate-700 dark:text-slate-300">{item.purpose}</span>
                        </>
                      )}
                      <span>·</span>
                      <span>{item.receiptDate || formatDateShort(item.mtimeMs)}</span>
                      <span>·</span>
                      <span>{formatBytes(item.sizeBytes)}</span>
                    </div>
                  </div>
                </div>

                <div
                  className="flex items-center gap-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onPreviewReceipt(item)}
                    title="Vorschau öffnen"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>Vorschau</span>
                  </button>

                  {window.ejsApi?.isElectron && (
                    <button
                      type="button"
                      onClick={() => void window.ejsApi?.showInFolder(item.filePath)}
                      title="Im Finder / Explorer zeigen"
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                    >
                      <FolderOpen className="h-4 w-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenProjectYear(item.projectDirPath, item.year)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <span>Projekt</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Fixierte Summen- & Startleiste unten */}
      {workspace.openBaabReceipts.length > 0 && (
        <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white/95 px-5 py-3.5 shadow-lg backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <span className="text-slate-600 dark:text-slate-300">
              <strong className="text-slate-900 dark:text-white">{selectedReceipts.length}</strong>{' '}
              von {workspace.openBaabReceipts.length} offenen Belegen ausgewählt
            </span>
            <span className="h-4 w-px bg-slate-200 dark:bg-slate-700" />
            <span className="text-slate-600 dark:text-slate-300">
              Live-Summe:{' '}
              <strong className="text-base text-brand-600 dark:text-brand-400">
                {formatEuro(liveSummary.sum)}
              </strong>
            </span>
            {liveSummary.missingAmountCount > 0 && (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                {liveSummary.missingAmountCount} noch ohne Betrag
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={handleLaunchBaab}
            disabled={selectedReceipts.length === 0}
            className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span>Review & Stempel öffnen ({selectedReceipts.length})</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      )}

      <BillingHistoryCard
        entries={billingHistory.filter((e) => e.mode === 'BAAB')}
        title="Erstellte Barabrechnungen (BAAB)"
        onUndoBilling={onUndoBilling}
      />
    </div>
  );
}
