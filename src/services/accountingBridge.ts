import type {
  AiBatchExtractReceiptsResult,
  AiConnectionTestResult,
  AiExtractReceiptInput,
  AiExtractReceiptResult,
  AiProvider,
  AppSettings,
  AppSettingsUpdatePayload,
  BillingExportRequest,
  BillingExportResult,
  BillingHistoryEntry,
  CategoryName,
  CloudSyncActionResult,
  CloudSyncStatus,
  CostCenterEntry,
  CreateProjectInput,
  CreateYearInput,
  LoadedMediaResult,
  ReceiptBucket,
  ReceiptMetaPatch,
  ReceiptStatus,
  TrashItem,
  UndoBillingResult,
  WorkspaceScanResult,
} from '../types/accounting';

function requireAccountingApi() {
  if (!window.accountingApi) {
    throw new Error(
      'Diese Funktion benötigt die Desktop-App (Electron), um direkt auf deinen Nextcloud-/Ordner-Pfad zuzugreifen.',
    );
  }
  return window.accountingApi;
}

export function hasAccountingDesktopApi(): boolean {
  return Boolean(window.accountingApi);
}

export async function getAppSettings(): Promise<AppSettings> {
  if (!window.accountingApi) {
    return {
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
        model: 'gemini-2.5-flash',
        hasApiKey: false,
      },
      behavior: {
        stampOnQuittung: true,
        autoRenameDoneFiles: true,
      },
    };
  }
  return window.accountingApi.getSettings();
}

export async function updateAppSettings(
  payload: AppSettingsUpdatePayload,
): Promise<AppSettings> {
  return requireAccountingApi().updateSettings(payload);
}

export async function pickWorkspaceRootDir(): Promise<string | null> {
  return requireAccountingApi().pickRootDir();
}

export async function pickOutputDirRoot(): Promise<string | null> {
  return requireAccountingApi().pickOutputDirRoot();
}

export async function pickSignaturePng(): Promise<AppSettings | null> {
  return requireAccountingApi().pickSignaturePng();
}

export async function removeSignaturePng(): Promise<AppSettings> {
  return requireAccountingApi().removeSignaturePng();
}

export async function testAiConnection(
  provider: AiProvider,
  model: string,
  apiKey?: string,
): Promise<AiConnectionTestResult> {
  return requireAccountingApi().testAiConnection({ provider, model, apiKey });
}

export async function listAvailableAiModels(
  provider: AiProvider,
  apiKey?: string,
): Promise<{ ok: boolean; models: string[]; message?: string }> {
  return requireAccountingApi().listAiModels({ provider, apiKey });
}

export async function scanAccountingWorkspace(rootDir?: string): Promise<WorkspaceScanResult> {
  if (!window.accountingApi) {
    return {
      rootDir: '',
      exists: false,
      scannedAt: new Date().toISOString(),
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
  }
  return window.accountingApi.scanWorkspace(rootDir);
}

export async function createAccountingCategory(rootDir: string, name: string): Promise<string> {
  return requireAccountingApi().createCategory({ rootDir, name });
}

export async function deleteAccountingCategory(rootDir: string, name: string): Promise<void> {
  return requireAccountingApi().deleteCategory({ rootDir, name });
}

export async function createAccountingProject(input: CreateProjectInput): Promise<void> {
  return requireAccountingApi().createProject(input);
}

export async function createAccountingYear(input: CreateYearInput): Promise<void> {
  return requireAccountingApi().createYear(input);
}

export async function updateYearCostCenter(
  yearDirPath: string,
  costCenter: string,
): Promise<{ yearDirPath: string; costCenter: string }> {
  return requireAccountingApi().updateYearCostCenter({ yearDirPath, costCenter });
}

export async function updateYearAdvanceAmount(
  yearDirPath: string,
  bavoAdvanceAmount: number | null,
): Promise<void> {
  return requireAccountingApi().updateYearAdvanceAmount({ yearDirPath, bavoAdvanceAmount });
}

export async function getCostCenterRegistry(rootDir?: string): Promise<CostCenterEntry[]> {
  if (!window.accountingApi) return [];
  return window.accountingApi.getCostCenterRegistry(rootDir);
}

export async function saveCostCenterRegistry(
  rootDir: string,
  entries: CostCenterEntry[],
): Promise<CostCenterEntry[]> {
  return requireAccountingApi().saveCostCenterRegistry({ rootDir, entries });
}

export async function renameReceiptFile(
  yearDirPath: string,
  relativeToYear: string,
  newFileName: string,
): Promise<string> {
  return requireAccountingApi().renameReceiptFile({ yearDirPath, relativeToYear, newFileName });
}

export async function moveReceiptFile(
  yearDirPath: string,
  relativeToYear: string,
  targetBucket: ReceiptBucket,
): Promise<string> {
  return requireAccountingApi().moveReceiptFile({ yearDirPath, relativeToYear, targetBucket });
}

export async function deleteReceiptFile(
  yearDirPath: string,
  relativeToYear: string,
  context?: { category?: CategoryName; projectDisplayName?: string; year?: string },
): Promise<void> {
  return requireAccountingApi().deleteReceiptFile({
    yearDirPath,
    relativeToYear,
    ...context,
  });
}

export async function listAppTrash(): Promise<TrashItem[]> {
  if (!window.accountingApi) return [];
  return window.accountingApi.listTrash();
}

export async function restoreAppTrashItem(id: string): Promise<void> {
  return requireAccountingApi().restoreTrashItem(id);
}

export async function purgeAppTrashItem(id: string): Promise<void> {
  return requireAccountingApi().purgeTrashItem(id);
}

export async function emptyAppTrash(): Promise<number> {
  return requireAccountingApi().emptyTrash();
}

export async function setReceiptStatus(
  yearDirPath: string,
  relativeToYear: string,
  status: ReceiptStatus,
): Promise<void> {
  return requireAccountingApi().setReceiptStatus({ yearDirPath, relativeToYear, status });
}

export async function pickReceiptFilesForProject(): Promise<string[]> {
  return requireAccountingApi().pickReceiptFiles();
}

export async function addFilesToProjectBucket(
  yearDirPath: string,
  bucket: ReceiptBucket,
  sourcePaths: string[],
): Promise<string[]> {
  return requireAccountingApi().addFilesToYearBucket({ yearDirPath, bucket, sourcePaths });
}

export async function loadReceiptMedia(filePath: string): Promise<LoadedMediaResult> {
  return requireAccountingApi().loadMediaFile(filePath);
}

export async function saveReceiptsMetadata(patches: ReceiptMetaPatch[]): Promise<void> {
  return requireAccountingApi().updateReceiptsMeta(patches);
}

export async function extractReceiptWithAi(
  input: AiExtractReceiptInput,
): Promise<AiExtractReceiptResult> {
  return requireAccountingApi().extractReceiptWithAi(input);
}

export async function extractReceiptsBatchWithAi(
  inputs: AiExtractReceiptInput[],
): Promise<AiBatchExtractReceiptsResult> {
  return requireAccountingApi().extractReceiptsBatchWithAi(inputs);
}

export async function exportBillingSession(
  request: BillingExportRequest,
): Promise<BillingExportResult> {
  return requireAccountingApi().exportBilling(request);
}

export async function listBillingHistory(): Promise<BillingHistoryEntry[]> {
  if (!window.accountingApi) return [];
  return window.accountingApi.listBillingHistory();
}

export async function undoBillingExport(historyId: string): Promise<UndoBillingResult> {
  return requireAccountingApi().undoBillingExport(historyId);
}

export async function getCloudSyncStatus(rootDir?: string): Promise<CloudSyncStatus | null> {
  if (!window.accountingApi) return null;
  return window.accountingApi.getCloudSyncStatus(rootDir);
}

export async function syncCloudWorkspace(rootDir?: string): Promise<CloudSyncActionResult> {
  return requireAccountingApi().syncCloudWorkspace(rootDir);
}

export async function launchNextcloudApp(): Promise<{ ok: boolean; message: string }> {
  if (!window.accountingApi) {
    return {
      ok: false,
      message: 'Diese Funktion benötigt die Desktop-App (Electron).',
    };
  }
  return window.accountingApi.launchNextcloudApp();
}

export function subscribeToWorkspaceFsChanges(
  callback: (payload: { rootDir: string; changedAt: string }) => void,
): () => void {
  if (!window.accountingApi) return () => {};
  return window.accountingApi.onWorkspaceFsChanged(callback);
}
