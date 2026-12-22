export type FileType = 'pdf' | 'image';

export type PageRotation = 0 | 90 | 180 | 270;

export type SortField = 'manual' | 'name' | 'date' | 'path';

export type SortDirection = 'asc' | 'desc';

export type WorkflowStep = 'select' | 'review' | 'export';

export interface ScannedFileEntry {
  filePath: string;
  fileName: string;
  relativePath: string;
  rootFolder: string;
  extension: string;
  fileType: FileType;
  sizeBytes: number;
  mtimeMs: number;
  birthtimeMs: number;
}

export interface ScanOptions {
  recursive: boolean;
  includeImages: boolean;
}

export interface PageItem {
  pageNumber: number;
  selected: boolean;
  rotation: PageRotation;
  thumbnailUrl?: string;
}

export type ReceiptReviewStatus = 'pending' | 'confirmed' | 'corrected' | 'skipped';

export interface ReceiptExtraction {
  totalAmount: number | null;
  currency: string;
  category: string;
  purpose: string;
  merchant: string;
  receiptDate: string;
  confidence: number;
  provider: 'cloud-vision' | 'local-ollama' | 'local-ocr' | 'manual';
  reviewStatus: ReceiptReviewStatus;
}

export interface DocumentItem {
  id: string;
  fileName: string;
  filePath: string;
  relativePath: string;
  rootFolder: string;
  extension: string;
  fileType: FileType;
  sizeBytes: number;
  mtimeMs: number;
  pageCount: number;
  pages: PageItem[];
  isExpanded: boolean;
  isLoadingPages: boolean;
  error?: string;
  receipt?: ReceiptExtraction;
}

export interface CoverSheetConfig {
  enabled: boolean;
  title: string;
  templateId?: string;
}

export interface PdfPageStamp {
  id: string;
  costCenter: string;
  includeSignature: boolean;
  xPercent: number;
  yPercent: number;
  scale: number;
}

export interface PdfPageCoverBox {
  id: string;
  xPercent: number;
  yPercent: number;
  widthPercent: number;
  heightPercent: number;
  color: string;
}

export interface PdfPageAnnotations {
  stamps: PdfPageStamp[];
  coverBoxes: PdfPageCoverBox[];
}

export interface MergeOptions {
  createBookmarks: boolean;
  title?: string;
  coverSheet?: CoverSheetConfig;
  signatureDataUrl?: string;
}

export interface SavePdfResult {
  canceled: boolean;
  savedPath?: string;
}

export interface EjsDesktopApi {
  isElectron: boolean;
  platform: string;
  setNativeTheme: (theme: 'light' | 'dark') => Promise<void>;
  selectDirectories: () => Promise<string[]>;
  selectFiles: () => Promise<string[]>;
  scanPaths: (paths: string[], options: ScanOptions) => Promise<ScannedFileEntry[]>;
  readFile: (filePath: string) => Promise<Uint8Array>;
  savePdf: (payload: {
    data: Uint8Array;
    defaultDir?: string;
    defaultFileName: string;
  }) => Promise<SavePdfResult>;
  saveSplitPdfs: (payload: {
    defaultDir?: string;
    files: Array<{ fileName: string; data: Uint8Array }>;
  }) => Promise<{ canceled: boolean; targetDir?: string; savedPaths: string[] }>;
  openPath: (targetPath: string) => Promise<string>;
  showInFolder: (targetPath: string) => Promise<void>;
  getPathForFile: (file: File) => string;
  notifyAppReady: () => void;
}
