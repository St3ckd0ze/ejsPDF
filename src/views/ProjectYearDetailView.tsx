import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  FilePlus2,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Pencil,
  Receipt,
  RotateCcw,
  Save,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import clsx from 'clsx';
import type {
  BillingHistoryEntry,
  BillingSession,
  ReceiptBucket,
  ScannedProjectNode,
  ScannedReceiptItem,
  ScannedYearNode,
  UndoBillingResult,
} from '../types/accounting';
import {
  addFilesToProjectBucket,
  deleteReceiptFile,
  moveReceiptFile,
  pickReceiptFilesForProject,
  renameReceiptFile,
  setReceiptStatus,
  updateYearAdvanceAmount,
  updateYearCostCenter,
} from '../services/accountingBridge';
import { formatBytes, formatDateShort } from '../services/documentSorting';
import { openFolderInExplorer } from '../services/fileSystemBridge';
import { formatEuro, parseGermanAmount } from '../utils/currency';
import { BillingHistoryCard } from '../components/common/BillingHistoryCard';
import { useToast } from '../components/common/ToastContext';

interface ProjectYearDetailViewProps {
  project: ScannedProjectNode;
  yearNode: ScannedYearNode;
  billingHistory: BillingHistoryEntry[];
  onUndoBilling: (historyId: string) => Promise<UndoBillingResult>;
  onBack: () => void;
  onRefreshWorkspace: () => Promise<void>;
  onPreviewReceipt: (receipt: ScannedReceiptItem) => void;
  onStartBillingSession: (session: BillingSession) => void;
}

const BUCKET_LABELS: Record<ReceiptBucket, string> = {
  BAAB: 'BAAB (Barabrechnung)',
  BAVO: 'BAVO (Barvorschuss)',
  OTHER: 'Andere Ausgaben',
  LOOSE: 'Lose Rechnungen',
};

export function ProjectYearDetailView({
  project,
  yearNode,
  billingHistory,
  onUndoBilling,
  onBack,
  onRefreshWorkspace,
  onPreviewReceipt,
  onStartBillingSession,
}: ProjectYearDetailViewProps) {
  const toast = useToast();
  const [bucketFilter, setBucketFilter] = useState<'ALL' | ReceiptBucket>('ALL');
  const [costCenterInput, setCostCenterInput] = useState(yearNode.costCenter);
  const [savingCostCenter, setSavingCostCenter] = useState(false);
  const [advanceInput, setAdvanceInput] = useState(
    yearNode.bavoAdvanceAmount !== null && yearNode.bavoAdvanceAmount !== undefined
      ? yearNode.bavoAdvanceAmount.toFixed(2).replace('.', ',')
      : '',
  );
  const [savingAdvance, setSavingAdvance] = useState(false);

  useEffect(() => {
    setCostCenterInput(yearNode.costCenter);
    setAdvanceInput(
      yearNode.bavoAdvanceAmount !== null && yearNode.bavoAdvanceAmount !== undefined
        ? yearNode.bavoAdvanceAmount.toFixed(2).replace('.', ',')
        : '',
    );
  }, [yearNode.bavoAdvanceAmount, yearNode.costCenter, yearNode.yearDirPath]);

  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const filteredReceipts = yearNode.receipts.filter((r) =>
    bucketFilter === 'ALL' ? true : r.bucket === bucketFilter,
  );

  const targetUploadBucket: ReceiptBucket = bucketFilter === 'ALL' ? 'BAAB' : bucketFilter;

  const handleSaveCostCenter = async () => {
    setSavingCostCenter(true);
    setErrorBanner(null);
    try {
      const res = await updateYearCostCenter(yearNode.yearDirPath, costCenterInput.trim());
      setCostCenterInput(res.costCenter);
      await onRefreshWorkspace();
      toast.success('Kostenstelle gespeichert.');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Kostenstelle konnte nicht gespeichert werden.';
      setErrorBanner(msg);
      toast.error(msg);
    } finally {
      setSavingCostCenter(false);
    }
  };

  const handleSaveAdvance = async () => {
    setSavingAdvance(true);
    setErrorBanner(null);
    try {
      const trimmed = advanceInput.trim();
      const parsed = trimmed === '' ? null : parseGermanAmount(trimmed);
      if (trimmed !== '' && parsed === null) {
        const msg = 'Bitte einen gültigen Barvorschuss-Betrag eingeben (z. B. 500,00).';
        setErrorBanner(msg);
        toast.warning(msg);
        return;
      }
      await updateYearAdvanceAmount(yearNode.yearDirPath, parsed);
      await onRefreshWorkspace();
      toast.success('Barvorschuss gespeichert.');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Barvorschuss konnte nicht gespeichert werden.';
      setErrorBanner(msg);
      toast.error(msg);
    } finally {
      setSavingAdvance(false);
    }
  };

  const handleAddFilesDialog = async () => {
    setErrorBanner(null);
    try {
      const files = await pickReceiptFilesForProject();
      if (files.length === 0) return;
      setBusyMessage('Kopiere Belege...');
      await addFilesToProjectBucket(yearNode.yearDirPath, targetUploadBucket, files);
      await onRefreshWorkspace();
      toast.success(`${files.length} Beleg(e) hinzugefügt.`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Dateien konnten nicht hinzugefügt werden.';
      setErrorBanner(msg);
      toast.error(msg);
    } finally {
      setBusyMessage(null);
    }
  };

  const handleDropFiles = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFiles(false);
    if (!e.dataTransfer.files.length || !window.ejsApi) return;

    const nativePaths = Array.from(e.dataTransfer.files)
      .map((f) => window.ejsApi?.getPathForFile(f) ?? '')
      .filter(Boolean);
    if (nativePaths.length === 0) return;

    setErrorBanner(null);
    setBusyMessage('Kopiere abgelegte Belege...');
    try {
      await addFilesToProjectBucket(yearNode.yearDirPath, targetUploadBucket, nativePaths);
      await onRefreshWorkspace();
      toast.success(`${nativePaths.length} Beleg(e) abgelegt.`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Abgelegte Dateien konnten nicht kopiert werden.';
      setErrorBanner(msg);
      toast.error(msg);
    } finally {
      setBusyMessage(null);
    }
  };

  const handleToggleStatus = async (item: ScannedReceiptItem) => {
    setErrorBanner(null);
    const nextStatus = item.status === 'done' ? 'open' : 'done';
    try {
      await setReceiptStatus(yearNode.yearDirPath, item.relativeToYear, nextStatus);
      await onRefreshWorkspace();
      toast.success(nextStatus === 'done' ? 'Als erledigt markiert.' : 'Wieder geöffnet.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Status konnte nicht geändert werden.';
      setErrorBanner(msg);
      toast.error(msg);
    }
  };

  const handleMoveBucket = async (item: ScannedReceiptItem, targetBucket: ReceiptBucket) => {
    if (item.bucket === targetBucket) return;
    setErrorBanner(null);
    try {
      await moveReceiptFile(yearNode.yearDirPath, item.relativeToYear, targetBucket);
      await onRefreshWorkspace();
      toast.success(`Nach ${BUCKET_LABELS[targetBucket]} verschoben.`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Datei konnte nicht verschoben werden.';
      setErrorBanner(msg);
      toast.error(msg);
    }
  };

  const handleConfirmRename = async (item: ScannedReceiptItem) => {
    if (!renameValue.trim()) return;
    setErrorBanner(null);
    try {
      await renameReceiptFile(yearNode.yearDirPath, item.relativeToYear, renameValue.trim());
      setRenamingKey(null);
      await onRefreshWorkspace();
      toast.success('Datei umbenannt.');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Datei konnte nicht umbenannt werden.';
      setErrorBanner(msg);
      toast.error(msg);
    }
  };

  const handleDelete = async (item: ScannedReceiptItem) => {
    setErrorBanner(null);
    try {
      await deleteReceiptFile(yearNode.yearDirPath, item.relativeToYear, {
        category: project.category,
        projectDisplayName: project.displayName,
        year: yearNode.year,
      });
      setConfirmDeleteKey(null);
      await onRefreshWorkspace();
      toast.info('In den Papierkorb verschoben.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Datei konnte nicht gelöscht werden.';
      setErrorBanner(msg);
      toast.error(msg);
    }
  };

  const baabCount = yearNode.receipts.filter((r) => r.bucket === 'BAAB').length;
  const bavoCount = yearNode.receipts.filter((r) => r.bucket === 'BAVO').length;
  const otherCount = yearNode.receipts.filter((r) => r.bucket === 'OTHER').length;
  const looseCount = yearNode.receipts.filter((r) => r.bucket === 'LOOSE').length;

  const savedAdvanceStr =
    yearNode.bavoAdvanceAmount !== null && yearNode.bavoAdvanceAmount !== undefined
      ? yearNode.bavoAdvanceAmount.toFixed(2).replace('.', ',')
      : '';
  const advanceRemaining =
    yearNode.bavoAdvanceAmount !== null && yearNode.bavoAdvanceAmount !== undefined
      ? Math.round((yearNode.bavoAdvanceAmount - yearNode.bavoTotalAmount) * 100) / 100
      : null;

  return (
    <div
      className="space-y-5"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setIsDraggingFiles(true);
        }
      }}
      onDragLeave={() => setIsDraggingFiles(false)}
      onDrop={handleDropFiles}
    >
      {/* Breadcrumb & Titel */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Zurück zum Dashboard</span>
          </button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
              {project.displayName} · {yearNode.year}
            </h2>
            <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {project.category}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>
              Ordner: <code>{yearNode.yearDirPath}</code>
            </span>
            <button
              type="button"
              onClick={() => {
                const subDir =
                  bucketFilter === 'BAAB' && yearNode.hasBaabDir
                    ? `${yearNode.yearDirPath}/BAAB`
                    : bucketFilter === 'BAVO' && yearNode.hasBavoDir
                      ? `${yearNode.yearDirPath}/BAVO`
                      : bucketFilter === 'OTHER' && yearNode.hasOtherDir
                        ? `${yearNode.yearDirPath}/Andere Ausgaben`
                        : yearNode.yearDirPath;
                void openFolderInExplorer(subDir);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <FolderOpen className="h-3 w-3" />
              <span>
                {bucketFilter === 'BAAB' && yearNode.hasBaabDir
                  ? 'BAAB-Ordner öffnen'
                  : bucketFilter === 'BAVO' && yearNode.hasBavoDir
                    ? 'BAVO-Ordner öffnen'
                    : bucketFilter === 'OTHER' && yearNode.hasOtherDir
                      ? 'Andere-Ausgaben-Ordner öffnen'
                      : 'Jahresordner öffnen'}
              </span>
            </button>
          </div>
        </div>

        {/* Kostenstelle & Barvorschuss bearbeiten */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <label
              htmlFor="year-cc-input"
              className="text-xs font-semibold text-slate-600 dark:text-slate-300"
            >
              Kostenstelle:
            </label>
            <input
              id="year-cc-input"
              type="text"
              value={costCenterInput}
              onChange={(e) => setCostCenterInput(e.target.value)}
              placeholder="z. B. 11706005"
              className="w-28 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
            <button
              type="button"
              onClick={handleSaveCostCenter}
              disabled={savingCostCenter || costCenterInput.trim() === yearNode.costCenter}
              className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-40"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Speichern</span>
            </button>
          </div>

          <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <label
              htmlFor="year-advance-input"
              className="text-xs font-semibold text-slate-600 dark:text-slate-300"
            >
              Barvorschuss (€):
            </label>
            <input
              id="year-advance-input"
              type="text"
              value={advanceInput}
              onChange={(e) => setAdvanceInput(e.target.value)}
              placeholder="z. B. 500,00"
              className="w-24 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-right text-xs font-semibold text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
            <button
              type="button"
              onClick={() => void handleSaveAdvance()}
              disabled={savingAdvance || advanceInput.trim() === savedAdvanceStr}
              className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-40"
            >
              <Save className="h-3.5 w-3.5" />
              <span>OK</span>
            </button>
          </div>
        </div>
      </div>

      {/* Finanz- & Quittungs-Zusammenfassung */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300">
          <span>
            BAAB: <strong className="text-slate-900 dark:text-white">{formatEuro(yearNode.baabTotalAmount)}</strong>
          </span>
          <span>·</span>
          <span>
            BAVO: <strong className="text-slate-900 dark:text-white">{formatEuro(yearNode.bavoTotalAmount)}</strong>
          </span>
          <span>·</span>
          <span>
            Andere: <strong className="text-slate-900 dark:text-white">{formatEuro(yearNode.otherTotalAmount)}</strong>
          </span>
          <span>·</span>
          <span className="font-semibold text-brand-700 dark:text-brand-300">
            Gesamt: <strong>{formatEuro(yearNode.totalAmount)}</strong>
          </span>
          {advanceRemaining !== null && (
            <>
              <span>·</span>
              <span
                className={clsx(
                  'rounded-full px-2.5 py-0.5 font-semibold',
                  advanceRemaining >= 0
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
                )}
              >
                Vorschuss {formatEuro(yearNode.bavoTotalAmount)} /{' '}
                {formatEuro(yearNode.bavoAdvanceAmount ?? 0)} ({advanceRemaining >= 0 ? 'übrig: ' : 'überzogen: '}
                {formatEuro(Math.abs(advanceRemaining))})
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {yearNode.quittungStatus === 'done' && yearNode.quittungCreatedAt && (
            <>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
                <CheckCircle2 className="h-3 w-3" />
                <span>
                  Quittung vom{' '}
                  {new Date(yearNode.quittungCreatedAt).toLocaleDateString('de-DE')}
                  {typeof yearNode.quittungBilledCount === 'number'
                    ? ` (${yearNode.quittungBilledCount} Belege)`
                    : ''}
                </span>
              </span>
              {yearNode.quittungOutputPath && window.ejsApi?.isElectron && (
                <button
                  type="button"
                  onClick={() => void window.ejsApi?.openPath(yearNode.quittungOutputPath!)}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
                >
                  <Eye className="h-3 w-3" />
                  <span>Quittung öffnen</span>
                </button>
              )}
              {yearNode.newReceiptsSinceQuittung > 0 && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                  +{yearNode.newReceiptsSinceQuittung} neue Belege seit letzter Quittung
                </span>
              )}
            </>
          )}
        </div>
      </section>

      {errorBanner && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          {errorBanner}
        </div>
      )}

      {/* Bucket-Tabs & Dateien hinzufügen */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'ALL', label: `Alle (${yearNode.receipts.length})` },
              { id: 'BAAB', label: `BAAB (${baabCount})` },
              { id: 'BAVO', label: `BAVO (${bavoCount})` },
              { id: 'OTHER', label: `Andere Ausgaben (${otherCount})` },
              ...(looseCount > 0 ? [{ id: 'LOOSE' as const, label: `Lose / Alt (${looseCount})` }] : []),
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setBucketFilter(tab.id)}
              className={clsx(
                'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                bucketFilter === tab.id
                  ? 'bg-brand-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {busyMessage && <span className="text-xs text-brand-600">{busyMessage}</span>}
          <button
            type="button"
            onClick={handleAddFilesDialog}
            className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-700"
          >
            <FilePlus2 className="h-4 w-4" />
            <span>
              Dateien in{' '}
              {targetUploadBucket === 'OTHER' ? 'Andere Ausgaben' : targetUploadBucket}{' '}
              hinzufügen...
            </span>
          </button>
        </div>
      </section>

      {/* Drag & Drop Hinweis */}
      {isDraggingFiles && (
        <div className="flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand-500 bg-brand-50/90 py-8 text-sm font-semibold text-brand-800 dark:bg-brand-950/50 dark:text-brand-200">
          <UploadCloud className="h-5 w-5" />
          <span>Dateien hier ablegen, um sie in {targetUploadBucket} zu kopieren</span>
        </div>
      )}

      {/* Beleg-Liste */}
      {filteredReceipts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
          In dieser Ansicht sind noch keine Belege vorhanden. Du kannst Dateien oben hinzufügen oder
          direkt per Drag & Drop in dieses Fenster ziehen.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredReceipts.map((item) => {
            const isRenaming = renamingKey === item.relativeToYear;
            const isConfirmingDelete = confirmDeleteKey === item.relativeToYear;

            return (
              <article
                key={item.relativeToYear}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div
                    className={clsx(
                      'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                      item.fileType === 'pdf'
                        ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400'
                        : 'bg-sky-50 text-sky-600 dark:bg-sky-950/50 dark:text-sky-400',
                    )}
                  >
                    {item.fileType === 'pdf' ? (
                      <FileText className="h-4 w-4" />
                    ) : (
                      <ImageIcon className="h-4 w-4" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    {isRenaming ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleConfirmRename(item);
                            if (e.key === 'Escape') setRenamingKey(null);
                          }}
                          autoFocus
                          className="w-64 rounded-lg border border-brand-400 bg-white px-2.5 py-1 text-sm text-slate-900 focus:outline-none dark:bg-slate-800 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleConfirmRename(item)}
                          className="rounded-lg bg-brand-600 px-2.5 py-1 text-xs font-semibold text-white"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingKey(null)}
                          className="rounded-lg bg-slate-100 px-2 py-1 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {item.fileName}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {item.fileType}
                        </span>
                        <span
                          className={clsx(
                            'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold',
                            item.status === 'done'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
                          )}
                        >
                          {item.status === 'done' ? 'Erledigt' : 'Offen'}
                        </span>
                      </div>
                    )}

                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>{BUCKET_LABELS[item.bucket]}</span>
                      <span>·</span>
                      <span>KSt. {item.costCenter || '–'}</span>
                      {item.amount !== null && (
                        <>
                          <span>·</span>
                          <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                            {formatEuro(item.amount)}
                          </span>
                        </>
                      )}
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

                {/* Datei-Aktionen */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onPreviewReceipt(item)}
                    title="Vorschau öffnen"
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-brand-600 dark:text-slate-400 dark:hover:bg-slate-800"
                  >
                    <Eye className="h-4 w-4" />
                  </button>

                  <select
                    value={item.bucket}
                    onChange={(e) => handleMoveBucket(item, e.target.value as ReceiptBucket)}
                    title="In anderen Ordner verschieben"
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <option value="BAAB">Ordner: BAAB</option>
                    <option value="BAVO">Ordner: BAVO</option>
                    <option value="OTHER">Ordner: Andere Ausgaben</option>
                    {item.bucket === 'LOOSE' && <option value="LOOSE">Ordner: Lose (Alt)</option>}
                  </select>

                  <button
                    type="button"
                    onClick={() => handleToggleStatus(item)}
                    title={
                      item.status === 'done'
                        ? 'Status wieder auf Offen zurücksetzen'
                        : 'Manuell als Erledigt markieren'
                    }
                    className={clsx(
                      'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors',
                      item.status === 'done'
                        ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200',
                    )}
                  >
                    {item.status === 'done' ? (
                      <>
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Zurücksetzen</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Erledigt</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setRenamingKey(item.relativeToYear);
                      setRenameValue(item.fileName);
                    }}
                    title="Umbenennen"
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>

                  {window.ejsApi?.isElectron && (
                    <button
                      type="button"
                      onClick={() => void window.ejsApi?.showInFolder(item.filePath)}
                      title="Im Finder / Explorer zeigen"
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800"
                    >
                      <FolderOpen className="h-4 w-4" />
                    </button>
                  )}

                  {isConfirmingDelete ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-700"
                      >
                        Papierkorb
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteKey(null)}
                        className="rounded-lg bg-slate-100 px-2 py-1 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                      >
                        Abbrechen
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteKey(item.relativeToYear)}
                      title="In den Papierkorb verschieben"
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Abrechnungs-Startleiste für BAVO & Quittung */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="text-xs text-slate-600 dark:text-slate-300">
          <strong className="text-slate-900 dark:text-white">Projektabrechnung starten:</strong>{' '}
          Bereits geprüfte Daten (z. B. aus BAAB/BAVO) werden bei der Quittung automatisch aus{' '}
          <code>.abrechnung_meta.json</code> vorgeladen.
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {yearNode.hasBavoDir && (
            <button
              type="button"
              disabled={yearNode.bavoOpenCount === 0}
              onClick={() =>
                onStartBillingSession({
                  mode: 'BAVO',
                  title: `BAVO · ${project.displayName} (${yearNode.year})`,
                  projectDisplayName: project.displayName,
                  projectDirPath: project.dirPath,
                  year: yearNode.year,
                  yearDirPath: yearNode.yearDirPath,
                  costCenter: yearNode.costCenter,
                  receipts: yearNode.receipts.filter(
                    (r) => r.bucket === 'BAVO' && r.status === 'open',
                  ),
                })
              }
              className="inline-flex items-center gap-2 rounded-xl border border-sky-300 bg-sky-50 px-4 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200"
            >
              <Layers className="h-4 w-4" />
              <span>BAVO abrechnen ({yearNode.bavoOpenCount} offen)</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            disabled={yearNode.receipts.length === 0}
            onClick={() =>
              onStartBillingSession({
                mode: 'QUITTUNG',
                title: `Quittung · ${project.displayName} (${yearNode.year})`,
                projectDisplayName: project.displayName,
                projectDirPath: project.dirPath,
                year: yearNode.year,
                yearDirPath: yearNode.yearDirPath,
                costCenter: yearNode.costCenter,
                receipts: yearNode.receipts,
              })
            }
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Receipt className="h-4 w-4" />
            <span>Quittung erstellen ({yearNode.receipts.length} Belege)</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      <BillingHistoryCard
        entries={billingHistory.filter(
          (e) =>
            e.yearDirPath === yearNode.yearDirPath ||
            e.receipts.some((r) => r.yearDirPath === yearNode.yearDirPath),
        )}
        title={`Erstellte Abrechnungen für ${project.displayName} (${yearNode.year})`}
        onUndoBilling={onUndoBilling}
      />
    </div>
  );
}
