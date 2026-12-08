import type { SavePdfResult, ScanOptions, ScannedFileEntry } from '../types/models';

const webFileRegistry = new Map<string, File>();

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png']);

function getExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot).toLowerCase() : '';
}

function classifyFile(name: string, includeImages: boolean): 'pdf' | 'image' | null {
  const ext = getExtension(name);
  if (ext === '.pdf') return 'pdf';
  if (includeImages && IMAGE_EXTENSIONS.has(ext)) return 'image';
  return null;
}

function registerWebFile(file: File, relativePath: string, rootFolder: string): ScannedFileEntry | null {
  if (file.name.startsWith('.')) return null;
  const ext = getExtension(file.name);
  const fileType = ext === '.pdf' ? 'pdf' : IMAGE_EXTENSIONS.has(ext) ? 'image' : null;
  if (!fileType) return null;

  const syntheticPath = `web://${rootFolder}/${relativePath}`;
  webFileRegistry.set(syntheticPath, file);

  return {
    filePath: syntheticPath,
    fileName: file.name,
    relativePath,
    rootFolder,
    extension: ext,
    fileType,
    sizeBytes: file.size,
    mtimeMs: file.lastModified,
    birthtimeMs: file.lastModified,
  };
}

function pickFilesViaHtmlInput(directory: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    if (directory) {
      input.setAttribute('webkitdirectory', '');
      input.setAttribute('directory', '');
    } else {
      input.accept = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';
    }
    input.style.display = 'none';
    document.body.appendChild(input);

    let settled = false;
    const finish = (files: File[]) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(files);
    };

    input.addEventListener('change', () => {
      finish(Array.from(input.files ?? []));
    });

    // Falls der Nutzer den Browser-Dialog abbricht
    window.addEventListener(
      'focus',
      () => {
        setTimeout(() => {
          if (!settled) {
            finish(Array.from(input.files ?? []));
          }
        }, 400);
      },
      { once: true },
    );

    input.click();
  });
}

async function readWebDirectoryEntry(
  entry: FileSystemEntry,
  rootFolder: string,
  currentRelative: string,
  options: ScanOptions,
  out: ScannedFileEntry[],
): Promise<void> {
  if (entry.name.startsWith('.')) return;

  if (entry.isFile) {
    const fileEntry = entry as FileSystemFileEntry;
    const file = await new Promise<File>((resolve, reject) => {
      fileEntry.file(resolve, reject);
    });
    if (!classifyFile(file.name, options.includeImages)) return;
    const rel = currentRelative ? `${currentRelative}/${file.name}` : file.name;
    const registered = registerWebFile(file, rel, rootFolder);
    if (registered) out.push(registered);
  } else if (entry.isDirectory) {
    const dirEntry = entry as FileSystemDirectoryEntry;
    const isRootLevel = currentRelative === '';
    if (!isRootLevel && !options.recursive) {
      return;
    }
    const reader = dirEntry.createReader();
    const readAllEntries = async (): Promise<FileSystemEntry[]> => {
      const all: FileSystemEntry[] = [];
      let batch: FileSystemEntry[];
      do {
        batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
          reader.readEntries(resolve, reject);
        });
        all.push(...batch);
      } while (batch.length > 0);
      return all;
    };
    const children = await readAllEntries();
    const nextRel = isRootLevel ? '' : currentRelative;
    for (const child of children) {
      const childRel = child.isDirectory
        ? nextRel
          ? `${nextRel}/${child.name}`
          : child.name
        : nextRel;
      await readWebDirectoryEntry(child, rootFolder, childRel, options, out);
    }
  }
}

export function isElectronEnv(): boolean {
  return Boolean(window.ejsApi?.isElectron);
}

export async function pickAndScanDirectories(
  options: ScanOptions,
): Promise<{ rootPaths: string[]; entries: ScannedFileEntry[] }> {
  if (window.ejsApi?.isElectron) {
    const dirs = await window.ejsApi.selectDirectories();
    if (dirs.length === 0) return { rootPaths: [], entries: [] };
    const entries = await window.ejsApi.scanPaths(dirs, options);
    return { rootPaths: dirs, entries };
  }

  const files = await pickFilesViaHtmlInput(true);
  if (files.length === 0) return { rootPaths: [], entries: [] };

  const entries: ScannedFileEntry[] = [];
  const rootSet = new Set<string>();

  for (const file of files) {
    if (!classifyFile(file.name, options.includeImages)) continue;
    const relPath = file.webkitRelativePath || file.name;
    const parts = relPath.split('/');
    const rootFolder = parts.length > 1 ? parts[0] : 'Auswahl';
    const relativeInsideRoot = parts.length > 1 ? parts.slice(1).join('/') : file.name;
    if (!options.recursive && relativeInsideRoot.includes('/')) {
      continue;
    }
    rootSet.add(rootFolder);
    const registered = registerWebFile(file, relativeInsideRoot, rootFolder);
    if (registered) entries.push(registered);
  }

  return { rootPaths: Array.from(rootSet), entries };
}

export async function pickAndScanFiles(options: ScanOptions): Promise<ScannedFileEntry[]> {
  if (window.ejsApi?.isElectron) {
    const files = await window.ejsApi.selectFiles();
    if (files.length === 0) return [];
    return window.ejsApi.scanPaths(files, options);
  }

  const files = await pickFilesViaHtmlInput(false);
  const entries: ScannedFileEntry[] = [];
  for (const file of files) {
    if (!classifyFile(file.name, options.includeImages)) continue;
    const registered = registerWebFile(file, file.name, 'Einzeldateien');
    if (registered) entries.push(registered);
  }
  return entries;
}

export async function scanExistingPaths(
  paths: string[],
  options: ScanOptions,
): Promise<ScannedFileEntry[]> {
  if (window.ejsApi?.isElectron && paths.length > 0) {
    return window.ejsApi.scanPaths(paths, options);
  }
  return [];
}

export async function scanDroppedDataTransfer(
  dataTransfer: DataTransfer,
  options: ScanOptions,
): Promise<{ rootPaths: string[]; entries: ScannedFileEntry[] }> {
  if (window.ejsApi?.isElectron) {
    const droppedFiles = Array.from(dataTransfer.files);
    const nativePaths = droppedFiles
      .map((f) => window.ejsApi?.getPathForFile(f) ?? '')
      .filter(Boolean);
    if (nativePaths.length === 0) {
      return { rootPaths: [], entries: [] };
    }
    const entries = await window.ejsApi.scanPaths(nativePaths, options);
    return { rootPaths: nativePaths, entries };
  }

  const items = Array.from(dataTransfer.items ?? []);
  const entries: ScannedFileEntry[] = [];
  const rootPaths: string[] = [];

  for (const item of items) {
    const webkitEntry = item.webkitGetAsEntry?.();
    if (webkitEntry) {
      if (webkitEntry.isDirectory) {
        rootPaths.push(webkitEntry.name);
        await readWebDirectoryEntry(webkitEntry, webkitEntry.name, '', options, entries);
      } else if (webkitEntry.isFile) {
        await readWebDirectoryEntry(webkitEntry, 'Drag & Drop', '', options, entries);
      }
    } else {
      const file = item.getAsFile();
      if (file && classifyFile(file.name, options.includeImages)) {
        const registered = registerWebFile(file, file.name, 'Drag & Drop');
        if (registered) entries.push(registered);
      }
    }
  }

  return { rootPaths, entries };
}

export async function readDocumentBytes(filePath: string): Promise<Uint8Array> {
  if (window.ejsApi?.isElectron && !filePath.startsWith('web://')) {
    const raw = await window.ejsApi.readFile(filePath);
    return raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  }

  const webFile = webFileRegistry.get(filePath);
  if (!webFile) {
    throw new Error(`Datei nicht im Speicher gefunden: ${filePath}`);
  }
  const buffer = await webFile.arrayBuffer();
  return new Uint8Array(buffer);
}

export async function saveMergedPdf(
  data: Uint8Array,
  defaultDir: string | undefined,
  defaultFileName: string,
): Promise<SavePdfResult> {
  if (window.ejsApi?.isElectron) {
    return window.ejsApi.savePdf({ data, defaultDir, defaultFileName });
  }

  const blobBytes = new Uint8Array(data);
  const blob = new Blob([blobBytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = defaultFileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { canceled: false, savedPath: defaultFileName };
}

export async function openSavedPdf(targetPath: string): Promise<void> {
  if (window.ejsApi?.isElectron) {
    await window.ejsApi.openPath(targetPath);
  }
}

export async function openFolderInExplorer(dirPath: string): Promise<void> {
  if (window.ejsApi?.isElectron && dirPath) {
    await window.ejsApi.openPath(dirPath);
  }
}

export async function showSavedPdfInFolder(targetPath: string): Promise<void> {
  if (window.ejsApi?.isElectron) {
    await window.ejsApi.showInFolder(targetPath);
  }
}

export async function saveSplitPdfFiles(
  defaultDir: string | undefined,
  files: Array<{ fileName: string; data: Uint8Array }>,
): Promise<{ canceled: boolean; targetDir?: string; savedPaths: string[] }> {
  if (window.ejsApi?.isElectron) {
    return window.ejsApi.saveSplitPdfs({ defaultDir, files });
  }

  for (const file of files) {
    const blob = new Blob([new Uint8Array(file.data)], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = file.fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return { canceled: false, savedPaths: files.map((f) => f.fileName) };
}
