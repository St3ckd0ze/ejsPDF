import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  FilePlus2,
  Files,
  FolderPlus,
  Layers,
  Loader2,
  RotateCcw,
  RotateCw,
  Scissors,
  Sparkles,
  Stamp,
  UploadCloud,
} from 'lucide-react';
import clsx from 'clsx';
import type { CostCenterEntry } from '../types/accounting';
import type {
  DocumentItem,
  PageRotation,
  PdfPageAnnotations,
  ScannedFileEntry,
  SortDirection,
  SortField,
} from '../types/models';
import {
  isElectronEnv,
  openSavedPdf,
  pickAndScanDirectories,
  pickAndScanFiles,
  readDocumentBytes,
  saveMergedPdf,
  saveSplitPdfFiles,
  scanDroppedDataTransfer,
  scanExistingPaths,
  showSavedPdfInFolder,
} from '../services/fileSystemBridge';
import {
  cacheDocumentBytes,
  clearAllRenderCaches,
  clearDocumentRenderCache,
  createImageDataUrl,
  getCachedDocumentBytes,
  getPdfPageCount,
  renderPdfPageToDataUrl,
} from '../services/pdfRenderer';
import { buildDefaultExportFileName, sortDocuments } from '../services/documentSorting';
import {
  extractIndividualPagesAsPdfs,
  mergeDocumentsToPdf,
  mergeFlatPagesToPdf,
  type FlatPageMergeInput,
} from '../services/pdfMerger';
import { detectBlankPagesInPdf } from '../services/pdfBlankDetector';
import { Toolbar } from '../components/Toolbar';
import { DocumentCard } from '../components/DocumentCard';
import { PageLightboxModal } from '../components/PageLightboxModal';
import { ExportSummaryPanel } from '../components/ExportSummaryPanel';
import { ExportBar } from '../components/ExportBar';
import {
  PdfPageAnnotatorModal,
  type AnnotatorPageItem,
} from '../components/PdfPageAnnotatorModal';
import { useToast } from '../components/common/ToastContext';

interface FlatPageEntry {
  uid: string;
  docId: string;
  pageNumber: number;
}

function buildFlatPages(docs: DocumentItem[]): FlatPageEntry[] {
  const result: FlatPageEntry[] = [];
  for (const doc of docs) {
    for (const page of doc.pages) {
      result.push({
        uid: `${doc.id}::${page.pageNumber}`,
        docId: doc.id,
        pageNumber: page.pageNumber,
      });
    }
  }
  return result;
}

function rotateAngle(current: PageRotation, delta: 90 | -90): PageRotation {
  const next = (current + delta + 360) % 360;
  return next as PageRotation;
}

interface PdfToolViewProps {
  onFilesSaved?: () => Promise<void>;
  signatureDataUrl?: string;
  costCenterEntries?: CostCenterEntry[];
}

export function PdfToolView({
  onFilesSaved,
  signatureDataUrl,
  costCenterEntries = [],
}: PdfToolViewProps) {
  const toast = useToast();
  const [subTab, setSubTab] = useState<'edit' | 'export'>('edit');
  const [editorMode, setEditorMode] = useState<'docs' | 'pages'>('docs');
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [flatPages, setFlatPages] = useState<FlatPageEntry[]>([]);
  const [hasCustomPageOrder, setHasCustomPageOrder] = useState(false);
  const [sourceDirs, setSourceDirs] = useState<string[]>([]);

  const [recursive, setRecursive] = useState(true);
  const [includeImages, setIncludeImages] = useState(true);
  const [createBookmarks, setCreateBookmarks] = useState(true);

  const [sortField, setSortField] = useState<SortField>('name');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  const [isScanning, setIsScanning] = useState(false);
  const [isMerging, setIsMerging] = useState(false);
  const [isDetectingBlanks, setIsDetectingBlanks] = useState(false);
  const [isSplitting, setIsSplitting] = useState(false);
  const [isFileDraggingOver, setIsFileDraggingOver] = useState(false);
  const [dragDocIndex, setDragDocIndex] = useState<number | null>(null);
  const [dragOverDocIndex, setDragOverDocIndex] = useState<number | null>(null);
  const [dragPageUid, setDragPageUid] = useState<string | null>(null);
  const [dragOverPageUid, setDragOverPageUid] = useState<string | null>(null);
  const [annotationsByUid, setAnnotationsByUid] = useState<Record<string, PdfPageAnnotations>>({});
  const [annotatorOpen, setAnnotatorOpen] = useState(false);
  const [lastSavedPath, setLastSavedPath] = useState<string | null>(null);
  const [lightboxTarget, setLightboxTarget] = useState<{
    docId: string;
    pageNumber: number;
  } | null>(null);

  const fileDragDepthRef = useRef(0);

  const hydrateEntry = useCallback(async (entry: ScannedFileEntry): Promise<DocumentItem> => {
    const id = entry.filePath;
    try {
      const bytes = await readDocumentBytes(entry.filePath);
      cacheDocumentBytes(id, bytes);

      if (entry.fileType === 'image') {
        const thumbUrl = createImageDataUrl(bytes, entry.extension);
        return {
          id,
          fileName: entry.fileName,
          filePath: entry.filePath,
          relativePath: entry.relativePath,
          rootFolder: entry.rootFolder,
          extension: entry.extension,
          fileType: entry.fileType,
          sizeBytes: entry.sizeBytes,
          mtimeMs: entry.mtimeMs,
          pageCount: 1,
          pages: [{ pageNumber: 1, selected: true, rotation: 0, thumbnailUrl: thumbUrl }],
          isExpanded: false,
          isLoadingPages: false,
        };
      }

      const pageCount = await getPdfPageCount(id, bytes);
      const pages = Array.from({ length: pageCount }, (_, i) => ({
        pageNumber: i + 1,
        selected: true,
        rotation: 0 as PageRotation,
      }));

      return {
        id,
        fileName: entry.fileName,
        filePath: entry.filePath,
        relativePath: entry.relativePath,
        rootFolder: entry.rootFolder,
        extension: entry.extension,
        fileType: entry.fileType,
        sizeBytes: entry.sizeBytes,
        mtimeMs: entry.mtimeMs,
        pageCount,
        pages,
        isExpanded: false,
        isLoadingPages: false,
      };
    } catch (err) {
      return {
        id,
        fileName: entry.fileName,
        filePath: entry.filePath,
        relativePath: entry.relativePath,
        rootFolder: entry.rootFolder,
        extension: entry.extension,
        fileType: entry.fileType,
        sizeBytes: entry.sizeBytes,
        mtimeMs: entry.mtimeMs,
        pageCount: 0,
        pages: [],
        isExpanded: false,
        isLoadingPages: false,
        error: err instanceof Error ? err.message : 'Datei konnte nicht gelesen werden.',
      };
    }
  }, []);

  const appendScannedEntries = useCallback(
    async (entries: ScannedFileEntry[], newRoots: string[] = []) => {
      if (newRoots.length > 0) {
        setSourceDirs((prev) => Array.from(new Set([...prev, ...newRoots])));
      }
      if (entries.length === 0) return;

      const existingIds = new Set(documents.map((d) => d.id));
      const freshEntries = entries.filter((e) => !existingIds.has(e.filePath));
      if (freshEntries.length === 0) return;

      const hydrated = await Promise.all(freshEntries.map(hydrateEntry));
      setDocuments((prev) => {
        const currentIds = new Set(prev.map((d) => d.id));
        const newHydrated = hydrated.filter((h) => !currentIds.has(h.id));
        const combined = sortDocuments([...prev, ...newHydrated], sortField, sortDirection);
        if (hasCustomPageOrder) {
          setFlatPages((fp) => [...fp, ...buildFlatPages(newHydrated)]);
        } else {
          setFlatPages(buildFlatPages(combined));
        }
        return combined;
      });
    },
    [documents, hasCustomPageOrder, hydrateEntry, sortDirection, sortField],
  );

  const handlePickDirectories = async () => {
    setIsScanning(true);
    try {
      const { rootPaths, entries } = await pickAndScanDirectories({ recursive, includeImages });
      if (rootPaths.length > 0 && entries.length === 0) {
        toast.info(
          'In den gewählten Ordnern wurden mit den aktuellen Filtern keine PDFs oder Bilder gefunden.',
        );
      }
      await appendScannedEntries(entries, rootPaths);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Fehler beim Öffnen des Ordners.');
    } finally {
      setIsScanning(false);
    }
  };

  const handlePickFiles = async () => {
    setIsScanning(true);
    try {
      const entries = await pickAndScanFiles({ recursive, includeImages });
      await appendScannedEntries(entries);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Fehler beim Hinzufügen der Dateien.');
    } finally {
      setIsScanning(false);
    }
  };

  const handleRescanFolders = async () => {
    if (sourceDirs.length === 0 || !isElectronEnv()) return;
    setIsScanning(true);
    try {
      const entries = await scanExistingPaths(sourceDirs, { recursive, includeImages });
      const oldMap = new Map(documents.map((d) => [d.id, d]));

      const refreshed: DocumentItem[] = [];
      for (const entry of entries) {
        const existing = oldMap.get(entry.filePath);
        if (existing) {
          refreshed.push(existing);
        } else {
          refreshed.push(await hydrateEntry(entry));
        }
      }

      const sorted = sortDocuments(refreshed, sortField, sortDirection);
      setDocuments(sorted);
      setFlatPages(buildFlatPages(sorted));
      setHasCustomPageOrder(false);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Ordner konnten nicht neu gescannt werden.',
      );
    } finally {
      setIsScanning(false);
    }
  };

  const loadThumbnailsForDoc = useCallback(async (doc: DocumentItem) => {
    if (doc.fileType === 'image') return;
    if (doc.pages.every((p) => Boolean(p.thumbnailUrl))) return;

    setDocuments((prev) =>
      prev.map((d) => (d.id === doc.id ? { ...d, isLoadingPages: true } : d)),
    );

    try {
      let bytes = getCachedDocumentBytes(doc.id);
      if (!bytes) {
        bytes = await readDocumentBytes(doc.filePath);
        cacheDocumentBytes(doc.id, bytes);
      }

      for (const page of doc.pages) {
        if (page.thumbnailUrl) continue;
        const { dataUrl } = await renderPdfPageToDataUrl(doc.id, bytes, page.pageNumber, 0.42, true);
        setDocuments((prev) =>
          prev.map((d) => {
            if (d.id !== doc.id) return d;
            return {
              ...d,
              pages: d.pages.map((p) =>
                p.pageNumber === page.pageNumber ? { ...p, thumbnailUrl: dataUrl } : p,
              ),
            };
          }),
        );
      }
    } catch (err) {
      setDocuments((prev) =>
        prev.map((d) =>
          d.id === doc.id
            ? {
                ...d,
                error:
                  err instanceof Error
                    ? err.message
                    : 'Seitenvorschauen konnten nicht gerendert werden.',
              }
            : d,
        ),
      );
    } finally {
      setDocuments((prev) =>
        prev.map((d) => (d.id === doc.id ? { ...d, isLoadingPages: false } : d)),
      );
    }
  }, []);

  const handleToggleExpand = useCallback(
    (docId: string) => {
      const target = documents.find((d) => d.id === docId);
      if (!target) return;

      const willExpand = !target.isExpanded;
      setDocuments((prev) =>
        prev.map((d) => (d.id === docId ? { ...d, isExpanded: willExpand } : d)),
      );

      if (willExpand) {
        void loadThumbnailsForDoc(target);
      }
    },
    [documents, loadThumbnailsForDoc],
  );

  const handleToggleExpandAll = () => {
    const anyExpanded = documents.some((d) => d.isExpanded);
    const nextExpanded = !anyExpanded;

    setDocuments((prev) => prev.map((d) => ({ ...d, isExpanded: nextExpanded })));
    if (nextExpanded) {
      for (const doc of documents) {
        void loadThumbnailsForDoc(doc);
      }
    }
  };

  const handleSortFieldChange = (field: SortField) => {
    setSortField(field);
    if (field !== 'manual') {
      setDocuments((prev) => {
        const sorted = sortDocuments(prev, field, sortDirection);
        setFlatPages(buildFlatPages(sorted));
        setHasCustomPageOrder(false);
        return sorted;
      });
    }
  };

  const handleToggleSortDirection = () => {
    const nextDir: SortDirection = sortDirection === 'asc' ? 'desc' : 'asc';
    setSortDirection(nextDir);
    if (sortField !== 'manual') {
      setDocuments((prev) => {
        const sorted = sortDocuments(prev, sortField, nextDir);
        setFlatPages(buildFlatPages(sorted));
        setHasCustomPageOrder(false);
        return sorted;
      });
    }
  };

  const handleToggleDocSelection = (docId: string) => {
    setDocuments((prev) =>
      prev.map((d) => {
        if (d.id !== docId) return d;
        const allSelected = d.pages.every((p) => p.selected);
        const nextVal = !allSelected;
        return {
          ...d,
          pages: d.pages.map((p) => ({ ...p, selected: nextVal })),
        };
      }),
    );
  };

  const handleTogglePageSelection = (docId: string, pageNumber: number) => {
    setDocuments((prev) =>
      prev.map((d) => {
        if (d.id !== docId) return d;
        return {
          ...d,
          pages: d.pages.map((p) =>
            p.pageNumber === pageNumber ? { ...p, selected: !p.selected } : p,
          ),
        };
      }),
    );
  };

  const handleRotatePage = (docId: string, pageNumber: number, delta: 90 | -90) => {
    setDocuments((prev) =>
      prev.map((d) => {
        if (d.id !== docId) return d;
        return {
          ...d,
          pages: d.pages.map((p) =>
            p.pageNumber === pageNumber ? { ...p, rotation: rotateAngle(p.rotation, delta) } : p,
          ),
        };
      }),
    );
  };

  const handleRotateAllPages = (docId: string) => {
    setDocuments((prev) =>
      prev.map((d) => {
        if (d.id !== docId) return d;
        return {
          ...d,
          pages: d.pages.map((p) => ({ ...p, rotation: rotateAngle(p.rotation, 90) })),
        };
      }),
    );
  };

  const handleRemoveDoc = (docId: string) => {
    clearDocumentRenderCache(docId);
    setDocuments((prev) => prev.filter((d) => d.id !== docId));
    setFlatPages((prev) => prev.filter((fp) => fp.docId !== docId));
    setAnnotationsByUid((prev) => {
      const next: Record<string, PdfPageAnnotations> = {};
      for (const [key, val] of Object.entries(prev)) {
        if (!key.startsWith(`${docId}::`)) next[key] = val;
      }
      return next;
    });
  };

  const handleMoveDoc = (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= documents.length) return;
    setSortField('manual');
    setDocuments((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIdx, 0, moved);
      setFlatPages(buildFlatPages(next));
      setHasCustomPageOrder(false);
      return next;
    });
  };

  const handleDocDrop = (dropIndex: number) => {
    if (dragDocIndex === null || dragDocIndex === dropIndex) {
      setDragDocIndex(null);
      setDragOverDocIndex(null);
      return;
    }
    setSortField('manual');
    setDocuments((prev) => {
      const next = [...prev];
      const [moved] = next.splice(dragDocIndex, 1);
      next.splice(dropIndex, 0, moved);
      setFlatPages(buildFlatPages(next));
      setHasCustomPageOrder(false);
      return next;
    });
    setDragDocIndex(null);
    setDragOverDocIndex(null);
  };

  const handleSelectAll = () => {
    setDocuments((prev) =>
      prev.map((d) => ({ ...d, pages: d.pages.map((p) => ({ ...p, selected: true })) })),
    );
  };

  const handleDeselectAll = () => {
    setDocuments((prev) =>
      prev.map((d) => ({ ...d, pages: d.pages.map((p) => ({ ...p, selected: false })) })),
    );
  };

  const handleClearList = () => {
    for (const d of documents) {
      clearDocumentRenderCache(d.id);
    }
    setDocuments([]);
    setFlatPages([]);
    setHasCustomPageOrder(false);
    setSourceDirs([]);
    setAnnotationsByUid({});
    setAnnotatorOpen(false);
    setLastSavedPath(null);
  };

  const handleSwitchEditorMode = (nextMode: 'docs' | 'pages') => {
    setEditorMode(nextMode);
    if (nextMode === 'pages') {
      if (flatPages.length === 0 && documents.length > 0) {
        setFlatPages(buildFlatPages(documents));
      }
      for (const doc of documents) {
        void loadThumbnailsForDoc(doc);
      }
    }
  };

  const handleMoveFlatPage = (uid: string, delta: -1 | 1) => {
    setFlatPages((prev) => {
      const idx = prev.findIndex((p) => p.uid === uid);
      const targetIdx = idx + delta;
      if (idx < 0 || targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
    setHasCustomPageOrder(true);
  };

  const handleDropFlatPage = (targetUid: string) => {
    if (!dragPageUid || dragPageUid === targetUid) {
      setDragPageUid(null);
      setDragOverPageUid(null);
      return;
    }
    setFlatPages((prev) => {
      const fromIdx = prev.findIndex((p) => p.uid === dragPageUid);
      const toIdx = prev.findIndex((p) => p.uid === targetUid);
      if (fromIdx < 0 || toIdx < 0) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
    setHasCustomPageOrder(true);
    setDragPageUid(null);
    setDragOverPageUid(null);
  };

  const buildOrderedActiveFlatInputs = useCallback(async (): Promise<FlatPageMergeInput[]> => {
    const docMap = new Map(documents.map((d) => [d.id, d]));
    const orderedRefs =
      flatPages.length > 0 ? flatPages : buildFlatPages(documents);
    const bytesMap = new Map<string, Uint8Array>();

    const getBytes = async (doc: DocumentItem) => {
      const existing = bytesMap.get(doc.id);
      if (existing) return existing;
      let bytes = getCachedDocumentBytes(doc.id);
      if (!bytes) {
        bytes = await readDocumentBytes(doc.filePath);
        cacheDocumentBytes(doc.id, bytes);
      }
      bytesMap.set(doc.id, bytes);
      return bytes;
    };

    const result: FlatPageMergeInput[] = [];
    for (const ref of orderedRefs) {
      const doc = docMap.get(ref.docId);
      if (!doc) continue;
      const page = doc.pages.find((p) => p.pageNumber === ref.pageNumber);
      if (!page || !page.selected) continue;
      const bytes = await getBytes(doc);
      const uid = `${doc.id}::${page.pageNumber}`;
      result.push({
        docId: doc.id,
        fileName: doc.fileName,
        fileType: doc.fileType,
        extension: doc.extension,
        bytes,
        pageIndex: page.pageNumber - 1,
        rotation: page.rotation,
        annotations: annotationsByUid[uid],
      });
    }
    return result;
  }, [annotationsByUid, documents, flatPages]);

  const handleDetectBlankPages = async () => {
    setIsDetectingBlanks(true);

    try {
      const blankMap = new Map<string, Set<number>>();
      let totalBlanks = 0;

      for (const doc of documents) {
        if (doc.fileType !== 'pdf') continue;
        let bytes = getCachedDocumentBytes(doc.id);
        if (!bytes) {
          bytes = await readDocumentBytes(doc.filePath);
          cacheDocumentBytes(doc.id, bytes);
        }
        const blanks = await detectBlankPagesInPdf(bytes);
        if (blanks.length > 0) {
          blankMap.set(doc.id, new Set(blanks));
          totalBlanks += blanks.length;
        }
      }

      if (totalBlanks > 0) {
        setDocuments((prev) =>
          prev.map((doc) => {
            const set = blankMap.get(doc.id);
            if (!set) return doc;
            return {
              ...doc,
              pages: doc.pages.map((p) =>
                set.has(p.pageNumber) ? { ...p, selected: false } : p,
              ),
            };
          }),
        );
        const msg = `${totalBlanks} ${totalBlanks === 1 ? 'Leerseite wurde' : 'Leerseiten wurden'} erkannt und automatisch abgewählt.`;
        toast.info(msg);
      } else {
        const msg = 'Keine weißen Leerseiten gefunden – alle Seiten enthalten Inhalt.';
        toast.success(msg);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Leerseiten-Prüfung fehlgeschlagen.';
      toast.error(msg);
    } finally {
      setIsDetectingBlanks(false);
    }
  };

  const handleSplitPages = async () => {
    setIsSplitting(true);
    try {
      const activeInputs = await buildOrderedActiveFlatInputs();
      if (activeInputs.length <= 1) {
        throw new Error('Bitte mindestens zwei Seiten auswählen, um sie aufzuteilen.');
      }
      const splitFiles = await extractIndividualPagesAsPdfs(activeInputs, {
        signatureDataUrl,
      });
      const defaultDir = sourceDirs[0] || documents[0]?.rootFolder;
      const res = await saveSplitPdfFiles(defaultDir, splitFiles);
      if (!res.canceled && res.targetDir) {
        clearAllRenderCaches();
        await onFilesSaved?.();
        toast.success(`${res.savedPaths.length} Einzelseiten gespeichert.`);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Aufteilen in Einzelseiten fehlgeschlagen.';
      toast.error(msg);
    } finally {
      setIsSplitting(false);
    }
  };

  const handleMergeAndSave = async () => {
    setLastSavedPath(null);
    setIsMerging(true);

    try {
      const activeDocs = documents.filter((d) => d.pages.some((p) => p.selected));
      const isSingleDoc = activeDocs.length === 1;
      const defaultFileName = isSingleDoc
        ? `${activeDocs[0].fileName.replace(/\.[^.]+$/, '')}_bearbeitet.pdf`
        : buildDefaultExportFileName();
      const exportTitle = defaultFileName.replace(/\.pdf$/i, '');
      const effectiveCreateBookmarks = isSingleDoc ? false : createBookmarks;

      let pdfBytes: Uint8Array;

      if (editorMode === 'pages' || hasCustomPageOrder) {
        const flatInputs = await buildOrderedActiveFlatInputs();
        pdfBytes = await mergeFlatPagesToPdf(flatInputs, {
          createBookmarks: effectiveCreateBookmarks,
          title: exportTitle,
          signatureDataUrl,
        });
      } else {
        const inputs = await Promise.all(
          activeDocs.map(async (doc) => {
            let bytes = getCachedDocumentBytes(doc.id);
            if (!bytes) {
              bytes = await readDocumentBytes(doc.filePath);
              cacheDocumentBytes(doc.id, bytes);
            }
            return {
              id: doc.id,
              fileName: doc.fileName,
              fileType: doc.fileType,
              extension: doc.extension,
              bytes,
              selectedPages: doc.pages
                .filter((p) => p.selected)
                .map((p) => ({
                  pageIndex: p.pageNumber - 1,
                  rotation: p.rotation,
                  annotations: annotationsByUid[`${doc.id}::${p.pageNumber}`],
                })),
            };
          }),
        );

        pdfBytes = await mergeDocumentsToPdf(inputs, {
          createBookmarks: effectiveCreateBookmarks,
          title: exportTitle,
          signatureDataUrl,
        });
      }

      const defaultDir = sourceDirs[0] || documents[0]?.rootFolder;
      const result = await saveMergedPdf(pdfBytes, defaultDir, defaultFileName);
      if (!result.canceled && result.savedPath) {
        clearAllRenderCaches();
        await onFilesSaved?.();
        setLastSavedPath(result.savedPath);
        toast.success(
          isSingleDoc ? 'PDF erfolgreich gespeichert.' : 'PDFs erfolgreich zusammengeführt & gespeichert.',
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Beim Speichern des PDFs ist ein Fehler aufgetreten.';
      toast.error(msg);
    } finally {
      setIsMerging(false);
    }
  };

  const handleWindowDragEnter = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      fileDragDepthRef.current += 1;
      setIsFileDraggingOver(true);
    }
  };

  const handleWindowDragLeave = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      fileDragDepthRef.current = Math.max(0, fileDragDepthRef.current - 1);
      if (fileDragDepthRef.current === 0) {
        setIsFileDraggingOver(false);
      }
    }
  };

  const handleWindowDrop = async (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    fileDragDepthRef.current = 0;
    setIsFileDraggingOver(false);

    setIsScanning(true);
    try {
      const { rootPaths, entries } = await scanDroppedDataTransfer(e.dataTransfer, {
        recursive,
        includeImages,
      });
      await appendScannedEntries(entries, rootPaths);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Fehler beim Verarbeiten der abgelegten Dateien.',
      );
    } finally {
      setIsScanning(false);
    }
  };

  const selectedDocsCount = useMemo(
    () => documents.filter((d) => d.pages.some((p) => p.selected)).length,
    [documents],
  );

  const selectedPagesCount = useMemo(
    () => documents.reduce((sum, d) => sum + d.pages.filter((p) => p.selected).length, 0),
    [documents],
  );

  const hasPdfDocs = useMemo(
    () => documents.some((d) => d.fileType === 'pdf'),
    [documents],
  );

  const activeAnnotatorPages = useMemo<AnnotatorPageItem[]>(() => {
    const docMap = new Map(documents.map((d) => [d.id, d]));
    const refs =
      editorMode === 'pages' || hasCustomPageOrder
        ? flatPages.length > 0
          ? flatPages
          : buildFlatPages(documents)
        : buildFlatPages(documents);
    const items: AnnotatorPageItem[] = [];
    for (const ref of refs) {
      const doc = docMap.get(ref.docId);
      if (!doc) continue;
      const page = doc.pages.find((p) => p.pageNumber === ref.pageNumber);
      if (!page || !page.selected) continue;
      items.push({
        uid: `${doc.id}::${page.pageNumber}`,
        doc,
        pageNumber: page.pageNumber,
        rotation: page.rotation,
      });
    }
    return items;
  }, [documents, editorMode, flatPages, hasCustomPageOrder]);

  const totalAnnotationsCount = useMemo(
    () =>
      activeAnnotatorPages.reduce((sum, item) => {
        const ann = annotationsByUid[item.uid];
        if (!ann) return sum;
        return sum + ann.stamps.length + ann.coverBoxes.length;
      }, 0),
    [activeAnnotatorPages, annotationsByUid],
  );

  const anyExpanded = useMemo(() => documents.some((d) => d.isExpanded), [documents]);

  return (
    <div
      className="flex min-h-full flex-col"
      onDragEnter={handleWindowDragEnter}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDragLeave={handleWindowDragLeave}
      onDrop={handleWindowDrop}
    >
      {isFileDraggingOver && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-brand-600/20 backdrop-blur-[2px]">
          <div className="flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-brand-500 bg-white/95 px-10 py-8 shadow-2xl dark:bg-slate-900/95">
            <UploadCloud className="h-12 w-12 text-brand-600" />
            <p className="text-lg font-bold text-slate-900 dark:text-white">
              Ordner oder Dateien hier ablegen
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              PDFs {includeImages ? '& Bilder (JPG/PNG)' : ''} werden direkt zur Liste hinzugefügt
            </p>
          </div>
        </div>
      )}

      <div className="flex-1 space-y-5 pb-6">
        {/* Kopfzeile mit Sub-Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              PDF-Werkzeug
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Beliebige PDFs & Bilder frei sortieren, Seiten abwählen, drehen und zusammenführen
            </p>
          </div>

          <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setSubTab('edit')}
              className={clsx(
                'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                subTab === 'edit'
                  ? 'bg-brand-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
              )}
            >
              1. Auswählen & Bearbeiten
            </button>
            <button
              type="button"
              onClick={() => setSubTab('export')}
              className={clsx(
                'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                subTab === 'export'
                  ? 'bg-brand-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
              )}
            >
              2. Übersicht & Export
            </button>
          </div>
        </div>

        {subTab === 'edit' ? (
          <>
            <Toolbar
              onPickDirectories={handlePickDirectories}
              onPickFiles={handlePickFiles}
              onRescanFolders={handleRescanFolders}
              canRescanFolders={isElectronEnv() && sourceDirs.length > 0}
              isScanning={isScanning}
              recursive={recursive}
              onToggleRecursive={() => setRecursive((v) => !v)}
              includeImages={includeImages}
              onToggleIncludeImages={() => setIncludeImages((v) => !v)}
              createBookmarks={createBookmarks}
              onToggleCreateBookmarks={() => setCreateBookmarks((v) => !v)}
              sortField={sortField}
              sortDirection={sortDirection}
              onSortFieldChange={handleSortFieldChange}
              onToggleSortDirection={handleToggleSortDirection}
              totalDocsCount={documents.length}
              anyExpanded={anyExpanded}
              onSelectAll={handleSelectAll}
              onDeselectAll={handleDeselectAll}
              onToggleExpandAll={handleToggleExpandAll}
              onClearList={handleClearList}
            />

            {isScanning && (
              <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-5 text-sm font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
                <span>Dokumente werden eingelesen...</span>
              </div>
            )}

            {documents.length > 0 && (
              <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => handleSwitchEditorMode('docs')}
                    className={clsx(
                      'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                      editorMode === 'docs'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300',
                    )}
                  >
                    <Files className="h-3.5 w-3.5" />
                    <span>Dokument-Ansicht</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchEditorMode('pages')}
                    className={clsx(
                      'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                      editorMode === 'pages'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300',
                    )}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>Seiten-Modus (Frei sortieren)</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {hasCustomPageOrder && (
                    <button
                      type="button"
                      onClick={() => {
                        setFlatPages(buildFlatPages(documents));
                        setHasCustomPageOrder(false);
                      }}
                      className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200"
                    >
                      Seiten-Reihenfolge zurücksetzen
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isDetectingBlanks || isMerging || !hasPdfDocs}
                    onClick={handleDetectBlankPages}
                    title={
                      hasPdfDocs
                        ? 'Erkennt rein weiße PDF-Seiten und wählt sie automatisch ab'
                        : 'Nur für PDF-Dateien verfügbar'
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    {isDetectingBlanks ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                    )}
                    <span>Leerseiten erkennen &amp; abwählen</span>
                  </button>

                  <button
                    type="button"
                    disabled={isMerging || selectedPagesCount === 0}
                    onClick={() => setAnnotatorOpen(true)}
                    title="Optional: Stempel oder Abdeckfelder auf einzelnen Seiten platzieren (Original bleibt unverändert)"
                    className={clsx(
                      'inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                      totalAnnotationsCount > 0
                        ? 'border-brand-300 bg-brand-50 text-brand-800 hover:bg-brand-100 dark:border-brand-700 dark:bg-brand-950/60 dark:text-brand-200'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700',
                    )}
                  >
                    <Stamp className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                    <span>Stempel &amp; Abdecken</span>
                    {totalAnnotationsCount > 0 && (
                      <span className="rounded-full bg-brand-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {totalAnnotationsCount}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={isSplitting || isMerging || selectedPagesCount <= 1}
                    onClick={handleSplitPages}
                    title={
                      selectedPagesCount > 1
                        ? 'Speichert jede ausgewählte Seite als eigene PDF-Datei in einen Zielordner'
                        : 'Wähle mindestens 2 Seiten aus, um sie als Einzelseiten aufzuteilen'
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    {isSplitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Scissors className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                    )}
                    <span>Seiten einzeln speichern (Split)</span>
                  </button>
                </div>
              </section>
            )}

            {documents.length === 0 && !isScanning ? (
              <section className="flex flex-col items-center justify-center rounded-3xl border-2 border-dashed border-slate-300 bg-white/70 px-6 py-16 text-center dark:border-slate-800 dark:bg-slate-900/50">
                <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-400">
                  <FolderPlus className="h-8 w-8" />
                </div>
                <h3 className="text-xl font-bold text-slate-900 dark:text-white">
                  Ordner oder PDF-Dateien laden
                </h3>
                <p className="mt-2 max-w-lg text-sm text-slate-500 dark:text-slate-400">
                  Ideal für schnelle Änderungen an beliebigen PDFs: Seiten entfernen, drehen,
                  Reihenfolge per Drag & Drop anpassen und verlustfrei neu speichern.
                </p>

                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handlePickDirectories}
                    className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-700"
                  >
                    <FolderPlus className="h-4 w-4" />
                    <span>Ordner auswählen</span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePickFiles}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <FilePlus2 className="h-4 w-4" />
                    <span>Einzelne Dateien wählen</span>
                  </button>
                </div>
              </section>
            ) : editorMode === 'pages' ? (
              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Ziehe einzelne Seiten per Drag &amp; Drop beliebig über verschiedene PDFs
                    hinweg in deine gewünschte Zielreihenfolge.
                  </p>
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {selectedPagesCount} / {flatPages.length} Seiten aktiv
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                  {flatPages.map((entry, flatIdx) => {
                    const doc = documents.find((d) => d.id === entry.docId);
                    const page = doc?.pages.find((p) => p.pageNumber === entry.pageNumber);
                    if (!doc || !page) return null;
                    const isDragTarget =
                      dragOverPageUid === entry.uid &&
                      dragPageUid !== null &&
                      dragPageUid !== entry.uid;

                    return (
                      <div
                        key={entry.uid}
                        draggable
                        onDragStart={() => setDragPageUid(entry.uid)}
                        onDragOver={(e) => {
                          if (!dragPageUid) return;
                          e.preventDefault();
                          setDragOverPageUid(entry.uid);
                        }}
                        onDrop={() => handleDropFlatPage(entry.uid)}
                        onDragEnd={() => {
                          setDragPageUid(null);
                          setDragOverPageUid(null);
                        }}
                        className={clsx(
                          'group flex flex-col rounded-xl border p-2 transition-all',
                          isDragTarget
                            ? 'border-brand-500 ring-2 ring-brand-500/40'
                            : page.selected
                              ? 'border-brand-400 bg-white shadow-sm dark:border-brand-700 dark:bg-slate-950'
                              : 'border-slate-200 bg-slate-100/70 opacity-60 dark:border-slate-800 dark:bg-slate-950/40',
                        )}
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-1 text-[11px]">
                          <span className="font-bold text-slate-500 dark:text-slate-400">
                            #{flatIdx + 1}
                          </span>
                          <span
                            className="min-w-0 flex-1 truncate font-medium text-slate-700 dark:text-slate-200"
                            title={`${doc.fileName} (S. ${page.pageNumber})`}
                          >
                            {doc.fileName}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleTogglePageSelection(doc.id, page.pageNumber)}
                            title={page.selected ? 'Seite abwählen' : 'Seite auswählen'}
                            className={clsx(
                              'flex h-5 w-5 shrink-0 items-center justify-center rounded border text-[10px]',
                              page.selected
                                ? 'border-brand-600 bg-brand-600 text-white'
                                : 'border-slate-300 bg-white text-transparent dark:border-slate-600 dark:bg-slate-800',
                            )}
                          >
                            <Check className="h-3 w-3" />
                          </button>
                        </div>

                        <div
                          onClick={() =>
                            setLightboxTarget({ docId: doc.id, pageNumber: page.pageNumber })
                          }
                          className="relative flex aspect-[3/4] cursor-pointer items-center justify-center overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800"
                        >
                          {page.thumbnailUrl ? (
                            <img
                              src={page.thumbnailUrl}
                              alt={`${doc.fileName} Seite ${page.pageNumber}`}
                              style={{ transform: `rotate(${page.rotation}deg)` }}
                              className="max-h-full max-w-full object-contain transition-transform"
                            />
                          ) : (
                            <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
                          )}
                          <span className="absolute bottom-1 right-1 rounded bg-slate-900/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            S. {page.pageNumber}
                          </span>
                        </div>

                        <div className="mt-1.5 flex items-center justify-between gap-1">
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              disabled={flatIdx === 0}
                              onClick={() => handleMoveFlatPage(entry.uid, -1)}
                              title="Nach links schieben"
                              className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800"
                            >
                              <ArrowLeft className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={flatIdx === flatPages.length - 1}
                              onClick={() => handleMoveFlatPage(entry.uid, 1)}
                              title="Nach rechts schieben"
                              className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800"
                            >
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          </div>

                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => handleRotatePage(doc.id, page.pageNumber, -90)}
                              title="90° links drehen"
                              className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                            >
                              <RotateCcw className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRotatePage(doc.id, page.pageNumber, 90)}
                              title="90° rechts drehen"
                              className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                            >
                              <RotateCw className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setLightboxTarget({ docId: doc.id, pageNumber: page.pageNumber })
                              }
                              title="Große Vorschau"
                              className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                            >
                              <Eye className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : (
              <div className="space-y-3">
                {documents.map((doc, idx) => (
                  <DocumentCard
                    key={doc.id}
                    doc={doc}
                    index={idx}
                    totalCount={documents.length}
                    isDragOver={
                      dragOverDocIndex === idx && dragDocIndex !== null && dragDocIndex !== idx
                    }
                    onDragStart={(i) => setDragDocIndex(i)}
                    onDragOver={(e, i) => {
                      if (dragDocIndex === null) return;
                      e.preventDefault();
                      setDragOverDocIndex(i);
                    }}
                    onDrop={handleDocDrop}
                    onDragEnd={() => {
                      setDragDocIndex(null);
                      setDragOverDocIndex(null);
                    }}
                    onMove={handleMoveDoc}
                    onToggleExpand={handleToggleExpand}
                    onToggleDocSelection={handleToggleDocSelection}
                    onTogglePageSelection={handleTogglePageSelection}
                    onRotatePage={handleRotatePage}
                    onRotateAllPages={handleRotateAllPages}
                    onOpenLightbox={(docId, pageNumber) => setLightboxTarget({ docId, pageNumber })}
                    onRemoveDoc={handleRemoveDoc}
                  />
                ))}
              </div>
            )}
          </>
        ) : (
          <ExportSummaryPanel
            documents={documents}
            createBookmarks={createBookmarks}
            onToggleCreateBookmarks={() => setCreateBookmarks((v) => !v)}
            isMerging={isMerging}
            onMergeAndSave={handleMergeAndSave}
            onBackToSelect={() => setSubTab('edit')}
          />
        )}
      </div>

      {subTab === 'edit' && (
        <ExportBar
          selectedDocsCount={selectedDocsCount}
          selectedPagesCount={selectedPagesCount}
          isMerging={isMerging}
          lastSavedPath={lastSavedPath}
          isElectron={isElectronEnv()}
          onMergeAndSave={handleMergeAndSave}
          onOpenSavedPdf={() => {
            if (lastSavedPath) void openSavedPdf(lastSavedPath);
          }}
          onShowInFolder={() => {
            if (lastSavedPath) void showSavedPdfInFolder(lastSavedPath);
          }}
          onDismissSuccess={() => setLastSavedPath(null)}
        />
      )}

      <PageLightboxModal
        documents={documents}
        target={lightboxTarget}
        onClose={() => setLightboxTarget(null)}
        onNavigate={(docId, pageNumber) => setLightboxTarget({ docId, pageNumber })}
        onTogglePage={handleTogglePageSelection}
        onRotatePage={handleRotatePage}
      />

      <PdfPageAnnotatorModal
        isOpen={annotatorOpen}
        pages={activeAnnotatorPages}
        annotationsByUid={annotationsByUid}
        onUpdateAnnotations={(uid, next) =>
          setAnnotationsByUid((prev) => ({ ...prev, [uid]: next }))
        }
        signatureDataUrl={signatureDataUrl}
        costCenterEntries={costCenterEntries}
        onClose={() => setAnnotatorOpen(false)}
      />
    </div>
  );
}
