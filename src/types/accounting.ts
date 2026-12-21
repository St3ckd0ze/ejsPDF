export type CategoryName = string;

export type ReceiptBucket = 'BAAB' | 'BAVO' | 'OTHER' | 'LOOSE';

export type BillingMode = 'BAAB' | 'BAVO' | 'QUITTUNG';

export type ReceiptStatus = 'open' | 'done';

export type SupportedFileType = 'pdf' | 'image' | 'heic';

export type AiProvider = 'gemini' | 'openai' | 'disabled';

export type PageScaleMode = 'receipt' | 'fit-a4';

export interface StampPosition {
  xPercent: number;
  yPercent: number;
  scale?: number;
}

export interface CoverBox {
  id: string;
  page: number; // 1-based page number
  xPercent: number;
  yPercent: number;
  widthPercent: number;
  heightPercent: number;
  color: string; // #rrggbb
}

export interface ExtraStamp {
  id: string;
  page: number; // 1-based page number
  xPercent: number;
  yPercent: number;
  scale?: number;
}

export interface CostCenterEntry {
  id: string;
  category: CategoryName;
  projectName: string;
  year: string;
  costCenter: string;
  notes?: string;
  updatedAt: string;
}

export interface ReceiptBilledRef {
  mode: BillingMode;
  date: string;
  outputFileName?: string;
}

export interface ReceiptMetaEntry {
  id: string;
  relativeToYear: string;
  originalFileName: string;
  sha256: string;
  bucket: ReceiptBucket;
  receiptDate?: string;
  purpose?: string;
  amount?: number | null;
  costCenter?: string;
  status: ReceiptStatus;
  statusExplicit?: boolean;
  billedIn?: ReceiptBilledRef[];
  stampPosition?: StampPosition;
  stampEnabled?: boolean;
  extraStamps?: ExtraStamp[];
  coverBoxes?: CoverBox[];
  pageScaleMode?: PageScaleMode;
  selectedPages?: number[];
  pageRotations?: Record<number, 0 | 90 | 180 | 270>;
  aiExtracted?: boolean;
  updatedAt: string;
}

export interface YearMetaFile {
  version: 1;
  costCenter?: string;
  bavoAdvanceAmount?: number | null;
  quittungCreatedAt?: string;
  quittungOutputFile?: string;
  quittungBilledCount?: number;
  receipts: Record<string, ReceiptMetaEntry>;
}

export interface ScannedReceiptItem {
  id: string;
  filePath: string;
  fileName: string;
  relativeToYear: string;
  extension: string;
  fileType: SupportedFileType;
  sizeBytes: number;
  mtimeMs: number;
  sha256: string;
  bucket: ReceiptBucket;
  status: ReceiptStatus;
  statusExplicit: boolean;
  costCenter: string;
  category: CategoryName;
  projectName: string;
  projectDisplayName: string;
  projectDirPath: string;
  year: string;
  yearDirPath: string;
  receiptDate: string;
  purpose: string;
  amount: number | null;
  aiExtracted: boolean;
  stampPosition: StampPosition;
  stampEnabled: boolean;
  extraStamps: ExtraStamp[];
  coverBoxes: CoverBox[];
  pageScaleMode: PageScaleMode;
  billedIn: ReceiptBilledRef[];
  selectedPages?: number[];
  pageRotations?: Record<number, 0 | 90 | 180 | 270>;
}

export interface ScannedYearNode {
  year: string;
  yearDirPath: string;
  costCenter: string;
  bavoAdvanceAmount?: number | null;
  hasBaabDir: boolean;
  hasBavoDir: boolean;
  hasOtherDir: boolean;
  baabOpenCount: number;
  baabDoneCount: number;
  bavoOpenCount: number;
  bavoDoneCount: number;
  otherCount: number;
  looseCount: number;
  quittungStatus: 'done' | 'open';
  quittungCreatedAt?: string;
  quittungOutputFile?: string;
  quittungOutputPath?: string;
  quittungBilledCount?: number;
  newReceiptsSinceQuittung: number;
  unscannedCount: number;
  baabTotalAmount: number;
  bavoTotalAmount: number;
  otherTotalAmount: number;
  totalAmount: number;
  receipts: ScannedReceiptItem[];
}

export interface ScannedProjectNode {
  id: string;
  category: CategoryName;
  folderName: string;
  displayName: string;
  folderCostCenter: string;
  dirPath: string;
  years: ScannedYearNode[];
}

export interface WorkspaceScanResult {
  rootDir: string;
  exists: boolean;
  scannedAt: string;
  categories: string[];
  categoryDirs: Record<string, string>;
  projects: ScannedProjectNode[];
  openBaabReceipts: ScannedReceiptItem[];
  summary: {
    totalProjects: number;
    totalOpenBaab: number;
    totalOpenBavo: number;
    totalOpenQuittungen: number;
    totalDoneQuittungen: number;
  };
}

export type SplashStyle = 'riot-split' | 'kinetic-ring';

export interface AppSettings {
  rootDir: string;
  outputDirRoot: string;
  outputFolders: {
    baab: string;
    bavo: string;
    quittung: string;
  };
  profile: {
    fullName: string;
    address: string;
    iban: string;
    bic: string;
    parishName: string;
    city: string;
    signatureFilePath: string;
    signatureDataUrl?: string;
  };
  ai: {
    provider: AiProvider;
    model: string;
    hasApiKey: boolean;
  };
  behavior: {
    stampOnQuittung: boolean;
    autoRenameDoneFiles: boolean;
    splashStyle?: SplashStyle;
    startFullscreen?: boolean;
  };
}

export interface AppSettingsUpdatePayload {
  rootDir?: string;
  outputDirRoot?: string;
  outputFolders?: {
    baab?: string;
    bavo?: string;
    quittung?: string;
  };
  profile?: {
    fullName?: string;
    address?: string;
    iban?: string;
    bic?: string;
  };
  ai?: {
    provider?: AiProvider;
    model?: string;
    apiKey?: string;
    clearApiKey?: boolean;
  };
  behavior?: {
    stampOnQuittung?: boolean;
    autoRenameDoneFiles?: boolean;
    splashStyle?: SplashStyle;
    startFullscreen?: boolean;
  };
}

export interface AiConnectionTestResult {
  ok: boolean;
  message: string;
}

export interface CreateProjectInput {
  rootDir: string;
  category: CategoryName;
  name: string;
  costCenter: string;
  year: string;
  includeBavo: boolean;
}

export interface CreateYearInput {
  projectDirPath: string;
  year: string;
  costCenter: string;
  includeBavo: boolean;
}

export interface LoadedMediaResult {
  filePath: string;
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png';
  bytes: Uint8Array;
  convertedFromHeic: boolean;
}

export interface ReceiptMetaPatch {
  yearDirPath: string;
  relativeToYear: string;
  receiptDate?: string;
  purpose?: string;
  amount?: number | null;
  costCenter?: string;
  stampPosition?: StampPosition;
  stampEnabled?: boolean;
  extraStamps?: ExtraStamp[];
  coverBoxes?: CoverBox[];
  pageScaleMode?: PageScaleMode;
  selectedPages?: number[];
  pageRotations?: Record<number, 0 | 90 | 180 | 270>;
  aiExtracted?: boolean;
}

export interface AiExtractReceiptInput {
  filePath: string;
  fileName?: string;
  projectDisplayName?: string;
  year?: string;
  extractedText?: string;
  preferTextOnly?: boolean;
  pageImagesBase64?: string[];
}

export interface AiExtractReceiptResult {
  ok: boolean;
  receiptDate?: string;
  purpose?: string;
  amount?: number | null;
  fallbackReason?: string;
  usedModel?: string;
  modelMigrated?: boolean;
}

export interface AiBatchExtractReceiptsResult {
  results: AiExtractReceiptResult[];
  usedModel?: string;
  modelMigrated?: boolean;
}

export interface BillingExportReceiptInput {
  yearDirPath: string;
  relativeToYear: string;
  filePath: string;
  fileName: string;
  fileType: SupportedFileType;
  receiptDate: string;
  purpose: string;
  costCenter: string;
  amount: number | null;
  stampPosition: StampPosition;
  stampEnabled?: boolean;
  extraStamps?: ExtraStamp[];
  coverBoxes?: CoverBox[];
  pageScaleMode?: PageScaleMode;
  selectedPages?: number[];
  pageRotations?: Record<number, 0 | 90 | 180 | 270>;
  aiExtracted: boolean;
}

export interface TrashItem {
  id: string;
  trashedFileName: string;
  originalFileName: string;
  originalYearDirPath: string;
  originalRelativeToYear: string;
  category: CategoryName;
  projectDisplayName: string;
  year: string;
  bucket: ReceiptBucket;
  sizeBytes: number;
  deletedAt: string;
}

export interface BillingExportRequest {
  mode: BillingMode;
  projectDisplayName?: string;
  year?: string;
  yearDirPath?: string;
  exportExcel: boolean;
  customFileName?: string;
  skipCoverSheet?: boolean;
  receipts: BillingExportReceiptInput[];
}

export interface RenamedReceiptPathInfo {
  oldFilePath: string;
  newFilePath: string;
  newFileName: string;
  newRelativeToYear: string;
}

export interface BillingExportResult {
  historyId?: string;
  pdfPath: string;
  excelPath?: string;
  billedCount: number;
  renamedCount: number;
  updatedReceipts?: RenamedReceiptPathInfo[];
}

export interface BillingHistoryReceiptRecord {
  yearDirPath: string;
  relativeToYearBefore: string;
  relativeToYearAfter: string;
  originalFileName: string;
  sha256: string;
  bucket: ReceiptBucket;
  wasRenamed: boolean;
  previousStatus: ReceiptStatus;
  previousStatusExplicit?: boolean;
}

export interface BillingHistoryEntry {
  id: string;
  createdAt: string;
  mode: BillingMode;
  projectDisplayName?: string;
  year?: string;
  yearDirPath?: string;
  pdfFileName: string;
  pdfPath: string;
  excelPath?: string;
  billedCount: number;
  totalAmount: number;
  receipts: BillingHistoryReceiptRecord[];
  previousQuittungMeta?: {
    yearDirPath: string;
    quittungCreatedAt?: string;
    quittungOutputFile?: string;
    quittungBilledCount?: number;
  };
  pdfExists?: boolean;
  excelExists?: boolean;
}

export interface UndoBillingResult {
  historyId: string;
  restoredReceiptsCount: number;
  renamedBackCount: number;
  deletedFiles: string[];
  restoredReceipts?: RenamedReceiptPathInfo[];
}

export interface BillingSession {
  mode: BillingMode;
  title: string;
  projectDisplayName?: string;
  projectDirPath?: string;
  year?: string;
  yearDirPath?: string;
  costCenter?: string;
  receipts: ScannedReceiptItem[];
}

export interface AccountingDesktopApi {
  getSettings: () => Promise<AppSettings>;
  updateSettings: (payload: AppSettingsUpdatePayload) => Promise<AppSettings>;
  pickRootDir: () => Promise<string | null>;
  pickOutputDirRoot: () => Promise<string | null>;
  pickSignaturePng: () => Promise<AppSettings | null>;
  removeSignaturePng: () => Promise<AppSettings>;
  testAiConnection: (payload: {
    provider: AiProvider;
    model: string;
    apiKey?: string;
  }) => Promise<AiConnectionTestResult>;
  scanWorkspace: (rootDir?: string) => Promise<WorkspaceScanResult>;
  createCategory: (payload: { rootDir: string; name: string }) => Promise<string>;
  deleteCategory: (payload: { rootDir: string; name: string }) => Promise<void>;
  createProject: (input: CreateProjectInput) => Promise<void>;
  createYear: (input: CreateYearInput) => Promise<void>;
  updateYearCostCenter: (payload: {
    yearDirPath: string;
    costCenter: string;
  }) => Promise<{ yearDirPath: string; costCenter: string }>;
  updateYearAdvanceAmount: (payload: {
    yearDirPath: string;
    bavoAdvanceAmount: number | null;
  }) => Promise<void>;
  getCostCenterRegistry: (rootDir?: string) => Promise<CostCenterEntry[]>;
  saveCostCenterRegistry: (payload: {
    rootDir?: string;
    entries: CostCenterEntry[];
  }) => Promise<CostCenterEntry[]>;
  renameReceiptFile: (payload: {
    yearDirPath: string;
    relativeToYear: string;
    newFileName: string;
  }) => Promise<string>;
  moveReceiptFile: (payload: {
    yearDirPath: string;
    relativeToYear: string;
    targetBucket: ReceiptBucket;
  }) => Promise<string>;
  deleteReceiptFile: (payload: {
    yearDirPath: string;
    relativeToYear: string;
    category?: CategoryName;
    projectDisplayName?: string;
    year?: string;
  }) => Promise<void>;
  listTrash: () => Promise<TrashItem[]>;
  restoreTrashItem: (id: string) => Promise<void>;
  purgeTrashItem: (id: string) => Promise<void>;
  emptyTrash: () => Promise<number>;
  setReceiptStatus: (payload: {
    yearDirPath: string;
    relativeToYear: string;
    status: ReceiptStatus;
  }) => Promise<void>;
  pickReceiptFiles: () => Promise<string[]>;
  addFilesToYearBucket: (payload: {
    yearDirPath: string;
    bucket: ReceiptBucket;
    sourcePaths: string[];
  }) => Promise<string[]>;
  loadMediaFile: (filePath: string) => Promise<LoadedMediaResult>;
  updateReceiptsMeta: (patches: ReceiptMetaPatch[]) => Promise<void>;
  extractReceiptWithAi: (input: AiExtractReceiptInput) => Promise<AiExtractReceiptResult>;
  extractReceiptsBatchWithAi: (
    inputs: AiExtractReceiptInput[],
  ) => Promise<AiBatchExtractReceiptsResult>;
  listAiModels: (payload: {
    provider: AiProvider;
    apiKey?: string;
  }) => Promise<{ ok: boolean; models: string[]; message?: string }>;
  exportBilling: (req: BillingExportRequest) => Promise<BillingExportResult>;
  listBillingHistory: () => Promise<BillingHistoryEntry[]>;
  undoBillingExport: (historyId: string) => Promise<UndoBillingResult>;
  getCloudSyncStatus: (rootDir?: string) => Promise<CloudSyncStatus>;
  syncCloudWorkspace: (rootDir?: string) => Promise<CloudSyncActionResult>;
  launchNextcloudApp: () => Promise<{ ok: boolean; message: string }>;
  onWorkspaceFsChanged: (
    callback: (payload: { rootDir: string; changedAt: string }) => void,
  ) => () => void;
}

export type CloudSyncProvider = 'macos-fileprovider' | 'windows-nextcloud' | 'local';

export interface CloudSyncStatus {
  rootDir: string;
  exists: boolean;
  provider: CloudSyncProvider;
  isNextcloudFolder: boolean;
  nextcloudAppRunning: boolean | null;
  syncPaused: boolean;
  isUploading: boolean;
  isDownloading: boolean;
  hasUnresolvedConflicts: boolean;
  keepDownloaded: boolean | null;
  recursivelyDownloaded: boolean | null;
  mostRecentDownloaded: boolean | null;
  datalessFileCount: number;
  conflictFiles: string[];
  checkedAt: string;
  lastSyncedAt?: string;
}

export interface CloudSyncActionResult {
  status: CloudSyncStatus;
  enumeratedDirs: number;
  materializedCount: number;
  failedMaterializeCount: number;
  durationMs: number;
}
