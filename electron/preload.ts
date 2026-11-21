import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('ejsApi', {
  isElectron: true,
  selectDirectories: () => ipcRenderer.invoke('ejs:select-directories'),
  selectFiles: () => ipcRenderer.invoke('ejs:select-files'),
  scanPaths: (paths: string[], options: { recursive: boolean; includeImages: boolean }) =>
    ipcRenderer.invoke('ejs:scan-paths', { paths, options }),
  readFile: (filePath: string) => ipcRenderer.invoke('ejs:read-file', filePath),
  savePdf: (payload: { data: Uint8Array; defaultDir?: string; defaultFileName: string }) =>
    ipcRenderer.invoke('ejs:save-pdf', payload),
  openPath: (targetPath: string) => ipcRenderer.invoke('ejs:open-path', targetPath),
  showInFolder: (targetPath: string) => ipcRenderer.invoke('ejs:show-in-folder', targetPath),
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
});
