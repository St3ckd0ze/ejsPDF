import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, FilePlus2, FolderPlus, Loader2, UploadCloud } from 'lucide-react';
import type {
  DocumentItem,
  PageRotation,
  ScannedFileEntry,
  SortDirection,
  SortField,
  WorkflowStep,
} from './types/models';
import {
  isElectronEnv,
  openSavedPdf,
  pickAndScanDirectories,
  pickAndScanFiles,
  readDocumentBytes,
  saveMergedPdf,
  scanDroppedDataTransfer,
  scanExistingPaths,
  showSavedPdfInFolder,
} from './services/fileSystemBridge';
import {
  cacheDocumentBytes,
  clearDocumentRenderCache,
  createImageDataUrl,
  getCachedDocumentBytes,
  getPdfPageCount,
  renderPdfPageToDataUrl,
} from './services/pdfRenderer';
import { buildDefaultExportFileName, sortDocuments } from './services/documentSorting';
import { mergeDocumentsToPdf } from './services/pdfMerger';
import { Header } from './components/Header';
import { Toolbar } from './components/Toolbar';
import { DocumentCard } from './components/DocumentCard';
import { PageLightboxModal } from './components/PageLightboxModal';
import { Phase2PreviewPanel } from './components/Phase2PreviewPanel';
import { ExportSummaryPanel } from './components/ExportSummaryPanel';
import { ExportBar } from './components/ExportBar';

function rotateAngle(current: PageRotation, delta: 90 | -90): PageRotation {
  const next = (current + delta + 360) % 360;
  return next as PageRotation;
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const stored = localStorage.getItem('ejspdf-theme');
    if (stored) return stored === 'dark';
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });

  const [activeStep, setActiveStep] = useState<WorkflowStep>('select');
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [sourceDirs, setSourceDirs] = useState<string[]>([]);

  // Import- & Export-Optionen
  const [recursive, setRecursive] = useState(true);
  const [includeImages, setIncludeImages] = useState(true);
  const [createBookmarks, setCreateBookmarks] = useState(true);

  // Sortierung
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  // UI-Zustand
  const [isScanning, setIsScanning] = useState(false);
  const [isMerging, setIsMerging] = useState(false);
  const [isFileDraggingOver, setIsFileDraggingOver] = useState(false);
  const [dragDocIndex, setDragDocIndex] = useState<number | null>(null);
  const [dragOverDocIndex, setDragOverDocIndex] = useState<number | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [lastSavedPath, setLastSavedPath] = useState<string | null>(null);
  const [lightboxTarget, setLightboxTarget] = useState<{
    docId: string;
    pageNumber: number;
  } | null>(null);

  const fileDragDepthRef = useRef(0);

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
      if (entries.length === 0) {
        return;
      }

      const existingIds = new Set(documents.map((d) => d.id));
      const freshEntries = entries.filter((e) => !existingIds.has(e.filePath));
      if (freshEntries.length === 0) return;

      const hydrated = await Promise.all(freshEntries.map(hydrateEntry));
      setDocuments((prev) => {
        const currentIds = new Set(prev.map((d) => d.id));
        const combined = [...prev, ...hydrated.filter((h) => !currentIds.has(h.id))];
        return sortDocuments(combined, sortField, sortDirection);
      });
    },
    [documents, hydrateEntry, sortDirection, sortField],
  );

  const handlePickDirectories = async () => {
    setErrorBanner(null);
    setIsScanning(true);
    try {
      const { rootPaths, entries } = await pickAndScanDirectories({ recursive, includeImages });
      if (rootPaths.length > 0 && entries.length === 0) {
        setErrorBanner(
          'In den gewählten Ordnern wurden mit den aktuellen Filtern keine PDFs oder Bilder gefunden.',
        );
      }
      await appendScannedEntries(entries, rootPaths);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Fehler beim Öffnen des Ordners.');
    } finally {
      setIsScanning(false);
    }
  };

  const handlePickFiles = async () => {
    setErrorBanner(null);
    setIsScanning(true);
    try {
      const entries = await pickAndScanFiles({ recursive, includeImages });
      await appendScannedEntries(entries);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Fehler beim Hinzufügen der Dateien.');
    } finally {
      setIsScanning(false);
    }
  };

  const handleRescanFolders = async () => {
    if (sourceDirs.length === 0 || !isElectronEnv()) return;
    setErrorBanner(null);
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

      setDocuments(sortDocuments(refreshed, sortField, sortDirection));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Ordner konnten nicht neu gescannt werden.');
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
      setDocuments((prev) => sortDocuments(prev, field, sortDirection));
    }
  };

  const handleToggleSortDirection = () => {
    const nextDir: SortDirection = sortDirection === 'asc' ? 'desc' : 'asc';
    setSortDirection(nextDir);
    if (sortField !== 'manual') {
      setDocuments((prev) => sortDocuments(prev, sortField, nextDir));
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
  };

  const handleMoveDoc = (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= documents.length) return;
    setSortField('manual');
    setDocuments((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIdx, 0, moved);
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
    setSourceDirs([]);
    setLastSavedPath(null);
    setErrorBanner(null);
  };

  const handleMergeAndSave = async () => {
    setErrorBanner(null);
    setLastSavedPath(null);
    setIsMerging(true);

    try {
      const inputs = await Promise.all(
        documents
          .filter((d) => d.pages.some((p) => p.selected))
          .map(async (doc) => {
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
                })),
            };
          }),
      );

      const pdfBytes = await mergeDocumentsToPdf(inputs, {
        createBookmarks,
        title: buildDefaultExportFileName().replace('.pdf', ''),
      });

      const defaultDir = sourceDirs[0] || documents[0]?.rootFolder;
      const result = await saveMergedPdf(pdfBytes, defaultDir, buildDefaultExportFileName());
      if (!result.canceled && result.savedPath) {
        setLastSavedPath(result.savedPath);
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Beim Zusammenführen des PDFs ist ein Fehler aufgetreten.',
      );
    } finally {
      setIsMerging(false);
    }
  };

  // Globales Drag & Drop für externe Ordner & Dateien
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

    setErrorBanner(null);
    setIsScanning(true);
    try {
      const { rootPaths, entries } = await scanDroppedDataTransfer(e.dataTransfer, {
        recursive,
        includeImages,
      });
      await appendScannedEntries(entries, rootPaths);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Fehler beim Verarbeiten der abgelegten Dateien.');
    } finally {
      setIsScanning(false);
    }
  };

  const selectedDocsCount = useMemo(
    () => documents.filter((d) => d.pages.some((p) => p.selected)).length,
    [documents],
  );

  const selectedPagesCount = useMemo(
    () =>
      documents.reduce((sum, d) => sum + d.pages.filter((p) => p.selected).length, 0),
    [documents],
  );

  const anyExpanded = useMemo(() => documents.some((d) => d.isExpanded), [documents]);

  return (
    <div
      className="flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100"
      onDragEnter={handleWindowDragEnter}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDragLeave={handleWindowDragLeave}
      onDrop={handleWindowDrop}
    >
      <Header
        activeStep={activeStep}
        onStepChange={setActiveStep}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        selectedDocsCount={selectedDocsCount}
        selectedPagesCount={selectedPagesCount}
      />

      {/* Drag & Drop Vollbild-Overlay */}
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

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-5 px-4 py-6 sm:px-6">
        {errorBanner && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="text-xs font-semibold underline"
            >
              Schließen
            </button>
          </div>
        )}

        {activeStep === 'select' && (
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

            {documents.length === 0 && !isScanning ? (
              <section className="flex flex-col items-center justify-center rounded-3xl border-2 border-dashed border-slate-300 bg-white/70 px-6 py-16 text-center dark:border-slate-800 dark:bg-slate-900/50">
                <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-400">
                  <FolderPlus className="h-8 w-8" />
                </div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                  Ordner mit PDFs & Belegen auswählen
                </h2>
                <p className="mt-2 max-w-lg text-sm text-slate-500 dark:text-slate-400">
                  Wähle einen oder mehrere Ordner aus oder ziehe Dateien direkt per Drag & Drop in
                  dieses Fenster. Danach kannst du die Reihenfolge ändern, einzelne Seiten genau
                  prüfen, drehen oder abwählen.
                </p>

                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handlePickDirectories}
                    className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-700"
                  >
                    <FolderPlus className="h-4 w-4" />
                    <span>Ordner auswählen...</span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePickFiles}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <FilePlus2 className="h-4 w-4" />
                    <span>Einzelne Dateien wählen...</span>
                  </button>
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
        )}

        {activeStep === 'review' && (
          <Phase2PreviewPanel
            documents={documents}
            onBackToSelect={() => setActiveStep('select')}
            onGoToExport={() => setActiveStep('export')}
          />
        )}

        {activeStep === 'export' && (
          <ExportSummaryPanel
            documents={documents}
            createBookmarks={createBookmarks}
            onToggleCreateBookmarks={() => setCreateBookmarks((v) => !v)}
            isMerging={isMerging}
            onMergeAndSave={handleMergeAndSave}
            onBackToSelect={() => setActiveStep('select')}
          />
        )}
      </main>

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

      <PageLightboxModal
        documents={documents}
        target={lightboxTarget}
        onClose={() => setLightboxTarget(null)}
        onNavigate={(docId, pageNumber) => setLightboxTarget({ docId, pageNumber })}
        onTogglePage={handleTogglePageSelection}
        onRotatePage={handleRotatePage}
      />
    </div>
  );
}
