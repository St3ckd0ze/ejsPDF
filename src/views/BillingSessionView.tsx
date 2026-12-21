import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Eye,
  FileDown,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  GripVertical,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Loader2,
  Receipt,
  RotateCcw,
  Save,
  X,
} from 'lucide-react';
import clsx from 'clsx';
import type {
  AppSettings,
  BillingExportResult,
  BillingMode,
  BillingSession,
  CoverBox,
  ExtraStamp,
  PageScaleMode,
  ReceiptMetaPatch,
  ScannedReceiptItem,
  StampPosition,
} from '../types/accounting';
import {
  exportBillingSession,
  saveReceiptsMetadata,
  undoBillingExport,
} from '../services/accountingBridge';
import {
  extractReceiptsBatchForUi,
  extractSingleReceiptForUi,
} from '../services/aiClientHelper';
import { buildSuggestedBillingFileName } from '../utils/billingFileName';
import { formatEuro, parseGermanAmount } from '../utils/currency';
import { openFolderInExplorer } from '../services/fileSystemBridge';
import { ReceiptCanvasPreview } from '../components/review/ReceiptCanvasPreview';
import { DatePicker } from '../components/common/DatePicker';
import { ExportConfirmModal } from '../components/modals/ExportConfirmModal';
import { useToast } from '../components/common/ToastContext';

interface BillingSessionViewProps {
  session: BillingSession;
  settings: AppSettings;
  onBack: () => void;
  onPreviewReceipt: (receipt: ScannedReceiptItem) => void;
  onRefreshWorkspace: () => Promise<void>;
}

interface SessionRowState {
  receipt: ScannedReceiptItem;
  included: boolean;
  receiptDate: string;
  purpose: string;
  costCenter: string;
  amountText: string;
  stampPosition: StampPosition;
  stampEnabled: boolean;
  extraStamps: ExtraStamp[];
  coverBoxes: CoverBox[];
  pageScaleMode: PageScaleMode;
  selectedPages?: number[];
  pageRotations?: Record<number, 0 | 90 | 180 | 270>;
  aiExtracted: boolean;
  preloaded: boolean;
  aiWarning?: string;
}

const MODE_LABELS: Record<BillingMode, { title: string; coverInfo: string; badgeClass: string }> = {
  BAAB: {
    title: 'BAAB – Barabrechnung',
    coverInfo: 'Detailliertes Deckblatt nach Vorlage (inkl. Profil, Bankdaten & Unterschrift)',
    badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200',
  },
  BAVO: {
    title: 'BAVO – Barvorschuss',
    coverInfo: 'Detailliertes Deckblatt nach Vorlage (inkl. Profil, Bankdaten & Unterschrift)',
    badgeClass: 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200',
  },
  QUITTUNG: {
    title: 'Quittung – Gesamtabrechnung',
    coverInfo:
      'Einfaches Deckblatt (reine Positionstabelle + Gesamtsumme ohne Privat-/Bankdaten)',
    badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200',
  },
};

function amountToInputText(amount: number | null): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return '';
  return amount.toFixed(2).replace('.', ',');
}

export function BillingSessionView({
  session,
  settings,
  onBack,
  onPreviewReceipt,
  onRefreshWorkspace,
}: BillingSessionViewProps) {
  const toast = useToast();
  const [viewMode, setViewMode] = useState<'split' | 'table'>('split');
  const [rows, setRows] = useState<SessionRowState[]>(() =>
    session.receipts.map((receipt) => ({
      receipt,
      included: true,
      receiptDate: receipt.receiptDate,
      purpose: receipt.purpose,
      costCenter: receipt.costCenter,
      amountText: amountToInputText(receipt.amount),
      stampPosition: receipt.stampPosition ?? { xPercent: 72, yPercent: 4 },
      stampEnabled: receipt.stampEnabled ?? true,
      extraStamps: receipt.extraStamps ?? [],
      coverBoxes: receipt.coverBoxes ?? [],
      pageScaleMode: receipt.pageScaleMode ?? 'receipt',
      selectedPages: receipt.selectedPages,
      pageRotations: receipt.pageRotations,
      aiExtracted: receipt.aiExtracted,
      preloaded: Boolean(
        receipt.receiptDate || receipt.purpose || receipt.amount !== null || receipt.aiExtracted,
      ),
    })),
  );
  const [activeIndex, setActiveIndex] = useState(0);

  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [isScanningAll, setIsScanningAll] = useState(false);
  const [isScanningSingle, setIsScanningSingle] = useState(false);
  const [exportExcel, setExportExcel] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportResult, setExportResult] = useState<BillingExportResult | null>(null);
  const [exportSuccessModalOpen, setExportSuccessModalOpen] = useState(false);
  const [confirmUndoExport, setConfirmUndoExport] = useState(false);
  const [isUndoingExport, setIsUndoingExport] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
    fileName: string;
  } | null>(null);
  const cancelBatchRef = useRef(false);

  const modeMeta = MODE_LABELS[session.mode];
  const showStamp = session.mode !== 'QUITTUNG' || settings.behavior.stampOnQuittung;

  const stats = useMemo(() => {
    const active = rows.filter((r) => r.included);
    let totalAmount = 0;
    let missingAmount = 0;
    let preloadedCount = 0;
    let unscannedCount = 0;
    const incompleteIndices: number[] = [];

    rows.forEach((r, idx) => {
      if (!r.included) return;
      if (r.preloaded) preloadedCount += 1;
      const parsed = parseGermanAmount(r.amountText);
      if (parsed === null) {
        missingAmount += 1;
        unscannedCount += 1;
      } else {
        totalAmount += parsed;
      }
      if (parsed === null || !r.purpose.trim() || !r.receiptDate.trim()) {
        incompleteIndices.push(idx);
      }
    });

    return {
      activeCount: active.length,
      totalCount: rows.length,
      totalAmount: Math.round(totalAmount * 100) / 100,
      missingAmount,
      preloadedCount,
      unscannedCount,
      incompleteIndices,
    };
  }, [rows]);

  const suggestedFileName = useMemo(() => {
    const activeDates = rows.filter((r) => r.included).map((r) => r.receiptDate);
    return buildSuggestedBillingFileName({
      mode: session.mode,
      projectDisplayName: session.projectDisplayName,
      year: session.year,
      receiptDates: activeDates,
    });
  }, [rows, session.mode, session.projectDisplayName, session.year]);

  const targetFolderDisplay = useMemo(() => {
    const sub =
      session.mode === 'BAAB'
        ? settings.outputFolders.baab
        : session.mode === 'BAVO'
          ? settings.outputFolders.bavo
          : settings.outputFolders.quittung;
    return `${settings.outputDirRoot || '_Fertige_Abrechnungen'}/${sub}`;
  }, [session.mode, settings.outputDirRoot, settings.outputFolders]);

  const activeRow = rows[activeIndex] ?? rows[0];

  const updateRow = (index: number, patch: Partial<SessionRowState>) => {
    setSaveMessage(null);
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  const moveRow = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= rows.length) return;
    setRows((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
    if (activeIndex === index) setActiveIndex(target);
    else if (activeIndex === target) setActiveIndex(index);
  };

  const handleDropRow = (dropIndex: number) => {
    if (dragIndex === null || dragIndex === dropIndex) {
      setDragIndex(null);
      setDragOverIndex(null);
      return;
    }
    const activeId = activeRow?.receipt.id;
    setRows((prev) => {
      const next = [...prev];
      const [moved] = next.splice(dragIndex, 1);
      next.splice(dropIndex, 0, moved);
      if (activeId) {
        const nextActive = next.findIndex((r) => r.receipt.id === activeId);
        if (nextActive >= 0) setActiveIndex(nextActive);
      }
      return next;
    });
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const toPatch = (row: SessionRowState): ReceiptMetaPatch => ({
    yearDirPath: row.receipt.yearDirPath,
    relativeToYear: row.receipt.relativeToYear,
    receiptDate: row.receiptDate.trim(),
    purpose: row.purpose.trim(),
    costCenter: row.costCenter.trim(),
    amount: parseGermanAmount(row.amountText),
    stampPosition: row.stampPosition,
    stampEnabled: row.stampEnabled,
    extraStamps: row.extraStamps,
    coverBoxes: row.coverBoxes,
    pageScaleMode: row.pageScaleMode,
    selectedPages: row.selectedPages,
    pageRotations: row.pageRotations,
    aiExtracted: row.aiExtracted,
  });

  const handleSaveMeta = async (customMsg?: string) => {
    setSaving(true);
    setSaveMessage(null);
    setErrorMessage(null);

    try {
      await saveReceiptsMetadata(rows.map(toPatch));
      await onRefreshWorkspace();
      const msg =
        customMsg ??
        'Alle Felder & Stempelpositionen wurden in .abrechnung_meta.json gespeichert.';
      setSaveMessage(msg);
      toast.success(msg);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Metadaten konnten nicht gespeichert werden.';
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMetaRef = useRef(handleSaveMeta);
  handleSaveMetaRef.current = handleSaveMeta;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!saving && rows.length > 0) {
          void handleSaveMetaRef.current();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rows.length, saving]);

  useEffect(() => {
    if (!exportSuccessModalOpen || isUndoingExport) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setExportSuccessModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exportSuccessModalOpen, isUndoingExport]);

  const runAiForRowIndex = async (index: number): Promise<{ ok: boolean; fallbackReason?: string }> => {
    const targetRow = rows[index];
    if (!targetRow) return { ok: false };

    const res = await extractSingleReceiptForUi(targetRow.receipt, settings.ai.provider);
    if (res.ok) {
      const updatedPatch: Partial<SessionRowState> = {
        receiptDate: res.receiptDate || targetRow.receiptDate,
        purpose: res.purpose || targetRow.purpose,
        amountText:
          res.amount !== null && res.amount !== undefined
            ? amountToInputText(res.amount)
            : targetRow.amountText,
        aiExtracted: true,
        aiWarning: undefined,
      };
      updateRow(index, updatedPatch);

      // Sofort persistieren
      await saveReceiptsMetadata([
        toPatch({ ...targetRow, ...updatedPatch }),
      ]);
      return { ok: true };
    }

    updateRow(index, { aiWarning: res.fallbackReason });
    return { ok: false, fallbackReason: res.fallbackReason };
  };

  const handleScanSingle = async () => {
    if (!activeRow) return;
    setIsScanningSingle(true);
    setErrorMessage(null);
    try {
      await runAiForRowIndex(activeIndex);
      await onRefreshWorkspace();
    } finally {
      setIsScanningSingle(false);
    }
  };

  const handleScanAllUnscanned = async () => {
    const indices = rows
      .map((r, idx) => ({ r, idx }))
      .filter(({ r }) => r.included && parseGermanAmount(r.amountText) === null)
      .map(({ idx }) => idx);

    if (indices.length === 0) return;

    cancelBatchRef.current = false;
    setIsScanningAll(true);
    setSaveMessage(null);
    setErrorMessage(null);

    let successCount = 0;
    let lastWarning: string | undefined;

    try {
      const targetReceipts = indices.map((idx) => rows[idx].receipt);
      const resultMap = await extractReceiptsBatchForUi(
        targetReceipts,
        settings.ai.provider,
        (progress) => {
          setBatchProgress({
            current: progress.current,
            total: progress.total,
            fileName: progress.label,
          });
        },
        () => cancelBatchRef.current,
      );

      const patches: ReceiptMetaPatch[] = [];
      const rowUpdates = new Map<number, Partial<SessionRowState>>();

      for (const idx of indices) {
        const targetRow = rows[idx];
        const res = resultMap.get(targetRow.receipt.id);
        if (!res) continue;

        if (res.ok) {
          successCount += 1;
          const updatedPatch: Partial<SessionRowState> = {
            receiptDate: res.receiptDate || targetRow.receiptDate,
            purpose: res.purpose || targetRow.purpose,
            amountText:
              res.amount !== null && res.amount !== undefined
                ? amountToInputText(res.amount)
                : targetRow.amountText,
            aiExtracted: true,
            aiWarning: undefined,
          };
          rowUpdates.set(idx, updatedPatch);
          patches.push(toPatch({ ...targetRow, ...updatedPatch }));
        } else {
          rowUpdates.set(idx, { aiWarning: res.fallbackReason });
          if (!lastWarning) {
            lastWarning = res.fallbackReason;
          }
        }
      }

      if (rowUpdates.size > 0) {
        setRows((prev) =>
          prev.map((row, i) => {
            const patch = rowUpdates.get(i);
            return patch ? { ...row, ...patch } : row;
          }),
        );
      }

      if (patches.length > 0) {
        await saveReceiptsMetadata(patches);
      }

      await onRefreshWorkspace();

      if (successCount > 0) {
        const msg = `${successCount} Beleg(e) per KI ausgelesen und gespeichert.`;
        setSaveMessage(msg);
        toast.success(msg);
      } else if (lastWarning) {
        setErrorMessage(lastWarning);
        toast.warning(lastWarning, 'KI-Scan');
      }
    } finally {
      setIsScanningAll(false);
      setBatchProgress(null);
    }
  };

  const handleSaveAndNext = async () => {
    if (activeRow) {
      await saveReceiptsMetadata([toPatch(activeRow)]);
      await onRefreshWorkspace();
    }
    if (activeIndex < rows.length - 1) {
      setActiveIndex((i) => i + 1);
      return;
    }

    if (stats.activeCount === 0) {
      setErrorMessage('Bitte mindestens einen aktiven Beleg auswählen.');
      return;
    }

    if (stats.incompleteIndices.length > 0) {
      const firstMissing = stats.incompleteIndices[0];
      if (firstMissing !== activeIndex) {
        setActiveIndex(firstMissing);
      }
      setErrorMessage(
        `Noch ${stats.incompleteIndices.length} aktive(r) Beleg(e) unvollständig (Datum, Zweck und Betrag ausfüllen).`,
      );
      return;
    }

    setErrorMessage(null);
    setExportModalOpen(true);
  };

  const handleConfirmExport = async (options: {
    fileNameBase: string;
    skipCoverSheet: boolean;
  }) => {
    setIsExporting(true);
    setErrorMessage(null);
    setSaveMessage(null);
    try {
      const activeRows = rows.filter((r) => r.included);
      const res = await exportBillingSession({
        mode: session.mode,
        projectDisplayName: session.projectDisplayName,
        year: session.year,
        yearDirPath: session.yearDirPath,
        exportExcel,
        customFileName: options.fileNameBase,
        skipCoverSheet: options.skipCoverSheet,
        receipts: activeRows.map((row) => ({
          yearDirPath: row.receipt.yearDirPath,
          relativeToYear: row.receipt.relativeToYear,
          filePath: row.receipt.filePath,
          fileName: row.receipt.fileName,
          fileType: row.receipt.fileType,
          receiptDate: row.receiptDate.trim(),
          purpose: row.purpose.trim(),
          costCenter: row.costCenter.trim(),
          amount: parseGermanAmount(row.amountText),
          stampPosition: row.stampPosition,
          stampEnabled: row.stampEnabled,
          extraStamps: row.extraStamps,
          coverBoxes: row.coverBoxes,
          pageScaleMode: row.pageScaleMode,
          selectedPages: row.selectedPages,
          pageRotations: row.pageRotations,
          aiExtracted: row.aiExtracted,
        })),
      });
      setExportModalOpen(false);
      setExportResult(res);
      setExportSuccessModalOpen(true);
      toast.success(
        `Abrechnung erstellt (${res.billedCount} Belege${res.renamedCount > 0 ? ` · ${res.renamedCount} umbenannt` : ''}).`,
        'Abrechnung fertig',
      );
      if (res.updatedReceipts && res.updatedReceipts.length > 0) {
        const byOldPath = new Map(
          res.updatedReceipts.map((item) => [item.oldFilePath, item]),
        );
        setRows((prev) =>
          prev.map((row) => {
            const renamed = byOldPath.get(row.receipt.filePath);
            if (!renamed) return row;
            return {
              ...row,
              receipt: {
                ...row.receipt,
                filePath: renamed.newFilePath,
                fileName: renamed.newFileName,
                relativeToYear: renamed.newRelativeToYear,
                status: 'done',
              },
            };
          }),
        );
      }
      await onRefreshWorkspace();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Abrechnung konnte nicht generiert werden.';
      setErrorMessage(msg);
      toast.error(msg, 'Export fehlgeschlagen');
    } finally {
      setIsExporting(false);
    }
  };

  const handleUndoCurrentExport = async () => {
    if (!exportResult?.historyId) return;
    setIsUndoingExport(true);
    setErrorMessage(null);
    try {
      const undoRes = await undoBillingExport(exportResult.historyId);
      setExportResult(null);
      setExportSuccessModalOpen(false);
      setConfirmUndoExport(false);
      if (undoRes.restoredReceipts && undoRes.restoredReceipts.length > 0) {
        const byOldPath = new Map(
          undoRes.restoredReceipts.map((item) => [item.oldFilePath, item]),
        );
        setRows((prev) =>
          prev.map((row) => {
            const restored = byOldPath.get(row.receipt.filePath);
            if (!restored) return row;
            return {
              ...row,
              receipt: {
                ...row.receipt,
                filePath: restored.newFilePath,
                fileName: restored.newFileName,
                relativeToYear: restored.newRelativeToYear,
                status: 'open',
              },
            };
          }),
        );
      }
      await onRefreshWorkspace();
      const undoMsg = `Abrechnung vollständig rückgängig gemacht: ${undoRes.deletedFiles.length} Ausgabedatei(en) gelöscht, ${undoRes.restoredReceiptsCount} Beleg(e) zurückgesetzt.`;
      setSaveMessage(undoMsg);
      toast.success(undoMsg, 'Rückgängig gemacht');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Abrechnung konnte nicht rückgängig gemacht werden.';
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsUndoingExport(false);
    }
  };

  return (
    <div className="space-y-4 pb-6">
      {/* Kopfzeile */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Zurück zur Auswahl</span>
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">{session.title}</h2>
            <span className={clsx('rounded-full px-2.5 py-0.5 text-xs font-bold', modeMeta.badgeClass)}>
              {modeMeta.title}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">{modeMeta.coverInfo}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {session.yearDirPath && (
            <button
              type="button"
              onClick={() => void openFolderInExplorer(session.yearDirPath!)}
              title="Jahresordner öffnen"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Ordner öffnen</span>
            </button>
          )}
          {/* Ansicht umschalten */}
          <div className="flex items-center rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setViewMode('split')}
              className={clsx(
                'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold',
                viewMode === 'split'
                  ? 'bg-brand-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
              )}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>Split-View & Stempel</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={clsx(
                'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold',
                viewMode === 'table'
                  ? 'bg-brand-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
              )}
            >
              <List className="h-3.5 w-3.5" />
              <span>Listenansicht</span>
            </button>
          </div>

          {stats.unscannedCount > 0 && (
            <button
              type="button"
              onClick={handleScanAllUnscanned}
              disabled={isScanningAll}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
            >
              {isScanningAll ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Bot className="h-3.5 w-3.5" />
              )}
              <span>Alle ungescannten per KI auslesen ({stats.unscannedCount})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleSaveMeta()}
            disabled={saving || rows.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-brand-700 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            <span>Speichern</span>
          </button>
        </div>
      </div>

      {/* Live-Summen-Leiste */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <span>
            Aktive Belege:{' '}
            <strong className="text-slate-900 dark:text-white">
              {stats.activeCount} / {stats.totalCount}
            </strong>
          </span>
          <span>·</span>
          <span>
            Vorgeladen:{' '}
            <strong className="text-emerald-600 dark:text-emerald-400">
              {stats.preloadedCount}
            </strong>
          </span>
          {stats.missingAmount > 0 && (
            <>
              <span>·</span>
              <span className="font-medium text-amber-600 dark:text-amber-400">
                {stats.missingAmount} ohne Betrag
              </span>
            </>
          )}
        </div>

        <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          Gesamtsumme:{' '}
          <span className="text-lg font-bold text-brand-600 dark:text-brand-400">
            {formatEuro(stats.totalAmount)}
          </span>
        </div>
      </section>

      {batchProgress && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-medium text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200">
          <div className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>
              KI-Scan {batchProgress.current} von {batchProgress.total}:{' '}
              <strong>{batchProgress.fileName}</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              cancelBatchRef.current = true;
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-white/80 px-2.5 py-1 text-xs font-semibold text-indigo-800 dark:bg-slate-800 dark:text-indigo-200"
          >
            <X className="h-3 w-3" />
            <span>Abbrechen</span>
          </button>
        </div>
      )}

      {exportResult && !exportSuccessModalOpen && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          <div className="flex min-w-0 items-center gap-2 font-semibold">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span className="truncate">
              Abrechnung erstellt ({exportResult.billedCount} Belege)
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {window.ejsApi?.isElectron && (
              <>
                <button
                  type="button"
                  onClick={() => void window.ejsApi?.openPath(exportResult.pdfPath)}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-700"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>PDF</span>
                </button>
                {exportResult.excelPath && (
                  <button
                    type="button"
                    onClick={() =>
                      exportResult.excelPath &&
                      void window.ejsApi?.openPath(exportResult.excelPath)
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-800"
                  >
                    <FileSpreadsheet className="h-3 w-3" />
                    <span>Excel</span>
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() => setExportSuccessModalOpen(true)}
              className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-200"
            >
              Details
            </button>
            <button
              type="button"
              onClick={onBack}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              Fertig &amp; Zurück
            </button>
          </div>
        </div>
      )}

      {saveMessage && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{saveMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
          <Receipt className="mx-auto mb-2 h-8 w-8 text-slate-400" />
          Keine Belege in dieser Sitzung vorhanden.
        </div>
      ) : viewMode === 'split' && activeRow ? (
        <div className="grid gap-4 lg:grid-cols-12" style={{ minHeight: '600px' }}>
          {/* Links: Sortierbare Beleg-Queue */}
          <aside className="flex flex-col rounded-2xl border border-slate-200 bg-white p-2.5 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:col-span-3 xl:col-span-2">
            <div className="mb-2 flex items-center justify-between px-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Reihenfolge ({rows.length})
              </span>
              <span className="text-[11px] text-slate-400">Drag & Drop</span>
            </div>

            <div className="max-h-[560px] flex-1 space-y-1.5 overflow-y-auto pr-1">
              {rows.map((row, idx) => {
                const isSelected = idx === activeIndex;
                const amt = parseGermanAmount(row.amountText);

                return (
                  <div
                    key={row.receipt.id}
                    draggable
                    onDragStart={() => setDragIndex(idx)}
                    onDragOver={(e) => {
                      if (dragIndex === null) return;
                      e.preventDefault();
                      setDragOverIndex(idx);
                    }}
                    onDrop={() => handleDropRow(idx)}
                    onDragEnd={() => {
                      setDragIndex(null);
                      setDragOverIndex(null);
                    }}
                    onClick={() => setActiveIndex(idx)}
                    className={clsx(
                      'cursor-pointer rounded-xl border p-2 transition-all',
                      dragOverIndex === idx && dragIndex !== null && dragIndex !== idx
                        ? 'border-brand-500 ring-2 ring-brand-500/30'
                        : isSelected
                          ? 'border-brand-500 bg-brand-50/70 dark:border-brand-500 dark:bg-brand-950/40'
                          : 'border-slate-100 bg-slate-50/60 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:bg-slate-800/70',
                      !row.included && 'opacity-50',
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-slate-400" />
                      <input
                        type="checkbox"
                        checked={row.included}
                        onChange={(e) => updateRow(idx, { included: e.target.checked })}
                        onClick={(e) => e.stopPropagation()}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600"
                      />
                      <span className="text-[11px] font-bold text-slate-400">{idx + 1}.</span>
                      <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {row.receipt.fileName}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between pl-6 text-[11px]">
                      <span className="truncate text-slate-500 dark:text-slate-400">
                        {row.receiptDate || 'Datum offen'}
                      </span>
                      <span
                        className={clsx(
                          'font-bold',
                          amt !== null
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400',
                        )}
                      >
                        {amt !== null ? formatEuro(amt) : 'Betrag?'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>

          {/* Mitte: Vorschau + verschiebbarer Stempel */}
          <div className="min-h-[580px] lg:col-span-6 xl:col-span-7">
            <ReceiptCanvasPreview
              receipt={activeRow.receipt}
              costCenter={activeRow.costCenter}
              stampPosition={activeRow.stampPosition}
              onStampPositionChange={(pos) => updateRow(activeIndex, { stampPosition: pos })}
              stampEnabled={activeRow.stampEnabled}
              onStampEnabledChange={(enabled) => updateRow(activeIndex, { stampEnabled: enabled })}
              extraStamps={activeRow.extraStamps}
              onExtraStampsChange={(stamps) => updateRow(activeIndex, { extraStamps: stamps })}
              coverBoxes={activeRow.coverBoxes}
              onCoverBoxesChange={(boxes) => updateRow(activeIndex, { coverBoxes: boxes })}
              pageScaleMode={activeRow.pageScaleMode}
              onPageScaleModeChange={(mode) => updateRow(activeIndex, { pageScaleMode: mode })}
              showStamp={showStamp}
              signatureDataUrl={settings.profile.signatureDataUrl}
              selectedPages={activeRow.selectedPages}
              pageRotations={activeRow.pageRotations}
              onUpdatePageSettings={(selectedPages, pageRotations) =>
                updateRow(activeIndex, { selectedPages, pageRotations })
              }
            />
          </div>

          {/* Rechts: Editierbare Beleg-Felder */}
          <section className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:col-span-3">
            <div className="space-y-3.5">
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                <div className="min-w-0">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-brand-600 dark:text-brand-400">
                    Beleg {activeIndex + 1} von {rows.length}
                  </span>
                  <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                    {activeRow.receipt.fileName}
                  </h3>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    {activeRow.receipt.category} / {activeRow.receipt.projectDisplayName} (
                    {activeRow.receipt.year})
                  </p>
                </div>

                <div className="flex items-center gap-1">
                  {window.ejsApi?.isElectron && (
                    <button
                      type="button"
                      onClick={() => void window.ejsApi?.showInFolder(activeRow.receipt.filePath)}
                      title="Im Finder / Explorer zeigen"
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                    >
                      <FolderOpen className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onPreviewReceipt(activeRow.receipt)}
                    title="Vollbild-Vorschau"
                    className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                  >
                    <Eye className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Einzel-KI-Scan */}
              <button
                type="button"
                onClick={handleScanSingle}
                disabled={isScanningSingle || isScanningAll}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200"
              >
                {isScanningSingle ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Bot className="h-3.5 w-3.5" />
                )}
                <span>Diesen Beleg per KI auslesen</span>
              </button>

              {activeRow.aiWarning && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                  {activeRow.aiWarning}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Belegdatum
                </label>
                <DatePicker
                  value={activeRow.receiptDate}
                  onChange={(val) => updateRow(activeIndex, { receiptDate: val })}
                  size="md"
                  ariaLabel="Belegdatum"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Verwendungszweck (Spalte „Zweck“)
                </label>
                <input
                  type="text"
                  value={activeRow.purpose}
                  onChange={(e) => updateRow(activeIndex, { purpose: e.target.value })}
                  placeholder="z. B. Lebensmittel & Verbrauchsmaterial (METRO)"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Kontierung (KSt.)
                </label>
                <input
                  type="text"
                  value={activeRow.costCenter}
                  onChange={(e) => updateRow(activeIndex, { costCenter: e.target.value })}
                  placeholder="z. B. 11706005"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Ausgabe / Gesamtbetrag (€)
                </label>
                <input
                  type="text"
                  value={activeRow.amountText}
                  onChange={(e) => updateRow(activeIndex, { amountText: e.target.value })}
                  placeholder="0,00"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-right text-base font-bold text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>

            {/* Vor/Zurück-Navigation */}
            <div className="mt-5 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                disabled={activeIndex === 0}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Vorheriger</span>
              </button>

              {activeIndex < rows.length - 1 ? (
                <button
                  type="button"
                  onClick={() => void handleSaveAndNext()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700"
                >
                  <span>Speichern &amp; Nächster</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              ) : stats.activeCount > 0 && stats.incompleteIndices.length === 0 ? (
                <button
                  type="button"
                  onClick={() => void handleSaveAndNext()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  <span>Speichern &amp; Abrechnung generieren</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSaveAndNext()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  <span>
                    Offene Felder prüfen ({stats.incompleteIndices.length})
                  </span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </section>
        </div>
      ) : (
        /* Listenansicht für schnelle Übersicht */
        <div className="space-y-2.5">
          {rows.map((row, idx) => {
            const { receipt } = row;
            return (
              <article
                key={receipt.id}
                draggable
                onDragStart={() => setDragIndex(idx)}
                onDragOver={(e) => {
                  if (dragIndex === null) return;
                  e.preventDefault();
                  setDragOverIndex(idx);
                }}
                onDrop={() => handleDropRow(idx)}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                className={clsx(
                  'rounded-2xl border p-3.5 transition-all',
                  dragOverIndex === idx && dragIndex !== null && dragIndex !== idx
                    ? 'border-brand-500 ring-2 ring-brand-500/30'
                    : row.included
                      ? 'border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900'
                      : 'border-slate-200/70 bg-slate-100/70 opacity-60 dark:border-slate-800/70 dark:bg-slate-900/40',
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-slate-400" />
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-xs font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {idx + 1}
                    </span>
                    <input
                      type="checkbox"
                      checked={row.included}
                      onChange={(e) => updateRow(idx, { included: e.target.checked })}
                      className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                    />
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {receipt.fileType === 'pdf' ? (
                        <FileText className="h-4 w-4 text-rose-500" />
                      ) : (
                        <ImageIcon className="h-4 w-4 text-sky-500" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {receipt.fileName}
                      </span>
                      <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {receipt.category} / {receipt.projectDisplayName} ({receipt.year})
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => moveRow(idx, -1)}
                      disabled={idx === 0}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                    >
                      <ChevronUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveRow(idx, 1)}
                      disabled={idx === rows.length - 1}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                    >
                      <ChevronDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveIndex(idx);
                        setViewMode('split');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <span>Im Split-View öffnen</span>
                    </button>
                  </div>
                </div>

                <div className="mt-3 grid gap-2.5 border-t border-slate-100 pt-3 dark:border-slate-800 sm:grid-cols-12">
                  <div className="sm:col-span-3">
                    <DatePicker
                      value={row.receiptDate}
                      onChange={(val) => updateRow(idx, { receiptDate: val })}
                      size="sm"
                      ariaLabel={`Belegdatum Beleg ${idx + 1}`}
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <input
                      type="text"
                      value={row.purpose}
                      onChange={(e) => updateRow(idx, { purpose: e.target.value })}
                      placeholder="Verwendungszweck"
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <input
                      type="text"
                      value={row.costCenter}
                      onChange={(e) => updateRow(idx, { costCenter: e.target.value })}
                      placeholder="KSt."
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <input
                      type="text"
                      value={row.amountText}
                      onChange={(e) => updateRow(idx, { amountText: e.target.value })}
                      placeholder="0,00 €"
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-right text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Export-Leiste (Meilenstein 4) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {exportResult ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span>
                Abrechnung erstellt ({exportResult.billedCount} Belege)
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setExportSuccessModalOpen(true)}
                className="rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
              >
                Ergebnis &amp; Aktionen anzeigen
              </button>
              <button
                type="button"
                onClick={onBack}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Fertig &amp; Zurück
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={exportExcel}
                onChange={(e) => setExportExcel(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              <span>Übersicht zusätzlich als Excel-Datei (.xlsx) speichern</span>
            </label>

            <button
              type="button"
              disabled={isExporting || stats.activeCount === 0}
              onClick={() => setExportModalOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isExporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileDown className="h-4 w-4" />
              )}
              <span>
                {isExporting
                  ? 'Erstelle Deckblatt & PDF...'
                  : `Abrechnung jetzt generieren (${stats.activeCount} Belege · ${formatEuro(stats.totalAmount)})`}
              </span>
            </button>
          </div>
        )}
      </section>

      <ExportConfirmModal
        isOpen={exportModalOpen}
        mode={session.mode}
        suggestedFileName={suggestedFileName}
        targetFolderDisplay={targetFolderDisplay}
        activeCount={stats.activeCount}
        totalAmount={stats.totalAmount}
        exportExcel={exportExcel}
        onExportExcelChange={setExportExcel}
        isExporting={isExporting}
        onClose={() => !isExporting && setExportModalOpen(false)}
        onConfirm={handleConfirmExport}
      />

      {exportResult && exportSuccessModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-emerald-200 bg-white p-6 shadow-2xl dark:border-emerald-900/70 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Abrechnung erfolgreich erstellt
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {exportResult.billedCount}{' '}
                    {exportResult.billedCount === 1 ? 'Beleg' : 'Belege'}
                    {exportResult.renamedCount > 0
                      ? ` · ${exportResult.renamedCount} Originaldatei(en) als erledigt umbenannt`
                      : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isUndoingExport}
                onClick={() => setExportSuccessModalOpen(false)}
                aria-label="Dialog schließen"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-1.5 rounded-xl bg-slate-100 px-3.5 py-2.5 text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <p className="break-all">
                <span className="font-semibold">PDF:</span> <code>{exportResult.pdfPath}</code>
              </p>
              {exportResult.excelPath && (
                <p className="break-all">
                  <span className="font-semibold">Excel:</span>{' '}
                  <code>{exportResult.excelPath}</code>
                </p>
              )}
            </div>

            {window.ejsApi?.isElectron && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void window.ejsApi?.openPath(exportResult.pdfPath)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>PDF öffnen</span>
                </button>
                {exportResult.excelPath && (
                  <button
                    type="button"
                    onClick={() =>
                      exportResult.excelPath &&
                      void window.ejsApi?.openPath(exportResult.excelPath)
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    <span>Excel öffnen</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void window.ejsApi?.showInFolder(exportResult.pdfPath)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-200"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>Im Ordner zeigen</span>
                </button>
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div>
                {exportResult.historyId &&
                  (confirmUndoExport ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isUndoingExport}
                        onClick={() => void handleUndoCurrentExport()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                      >
                        {isUndoingExport && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        <span>Endgültig rückgängig</span>
                      </button>
                      <button
                        type="button"
                        disabled={isUndoingExport}
                        onClick={() => setConfirmUndoExport(false)}
                        className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      >
                        Abbrechen
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmUndoExport(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Rückgängig machen</span>
                    </button>
                  ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setExportSuccessModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Weiter ansehen
                </button>
                <button
                  type="button"
                  onClick={onBack}
                  className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700"
                >
                  Fertig &amp; Zurück
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
