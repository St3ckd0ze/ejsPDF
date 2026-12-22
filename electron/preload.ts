import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('ejsApi', {
  isElectron: true,
  platform: process.platform,
  setNativeTheme: (theme: 'light' | 'dark') => ipcRenderer.invoke('ejs:set-theme', theme),
  selectDirectories: () => ipcRenderer.invoke('ejs:select-directories'),
  selectFiles: () => ipcRenderer.invoke('ejs:select-files'),
  scanPaths: (paths: string[], options: { recursive: boolean; includeImages: boolean }) =>
    ipcRenderer.invoke('ejs:scan-paths', { paths, options }),
  readFile: (filePath: string) => ipcRenderer.invoke('ejs:read-file', filePath),
  savePdf: (payload: { data: Uint8Array; defaultDir?: string; defaultFileName: string }) =>
    ipcRenderer.invoke('ejs:save-pdf', payload),
  saveSplitPdfs: (payload: {
    defaultDir?: string;
    files: Array<{ fileName: string; data: Uint8Array }>;
  }) => ipcRenderer.invoke('ejs:save-split-pdfs', payload),
  openPath: (targetPath: string) => ipcRenderer.invoke('ejs:open-path', targetPath),
  showInFolder: (targetPath: string) => ipcRenderer.invoke('ejs:show-in-folder', targetPath),
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
  notifyAppReady: () => {
    ipcRenderer.send('ejs:app-ready');
  },
});

contextBridge.exposeInMainWorld('accountingApi', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (payload: unknown) => ipcRenderer.invoke('settings:update', payload),
  pickRootDir: () => ipcRenderer.invoke('settings:pick-root-dir'),
  pickOutputDirRoot: () => ipcRenderer.invoke('settings:pick-output-dir-root'),
  pickSignaturePng: () => ipcRenderer.invoke('settings:pick-signature'),
  removeSignaturePng: () => ipcRenderer.invoke('settings:remove-signature'),
  testAiConnection: (payload: unknown) => ipcRenderer.invoke('settings:test-ai', payload),
  listAiModels: (payload: unknown) => ipcRenderer.invoke('settings:list-ai-models', payload),
  scanWorkspace: (rootDir?: string) => ipcRenderer.invoke('accounting:scan-workspace', rootDir),
  createCategory: (payload: unknown) => ipcRenderer.invoke('accounting:create-category', payload),
  deleteCategory: (payload: unknown) => ipcRenderer.invoke('accounting:delete-category', payload),
  createProject: (input: unknown) => ipcRenderer.invoke('accounting:create-project', input),
  createYear: (input: unknown) => ipcRenderer.invoke('accounting:create-year', input),
  updateYearCostCenter: (payload: unknown) =>
    ipcRenderer.invoke('accounting:update-year-cost-center', payload),
  updateYearAdvanceAmount: (payload: unknown) =>
    ipcRenderer.invoke('accounting:update-year-advance', payload),
  getCostCenterRegistry: (rootDir?: string) =>
    ipcRenderer.invoke('accounting:get-cost-centers', rootDir),
  saveCostCenterRegistry: (payload: unknown) =>
    ipcRenderer.invoke('accounting:save-cost-centers', payload),
  renameReceiptFile: (payload: unknown) =>
    ipcRenderer.invoke('accounting:rename-receipt', payload),
  moveReceiptFile: (payload: unknown) =>
    ipcRenderer.invoke('accounting:move-receipt', payload),
  deleteReceiptFile: (payload: unknown) =>
    ipcRenderer.invoke('accounting:delete-receipt', payload),
  listTrash: () => ipcRenderer.invoke('accounting:list-trash'),
  restoreTrashItem: (id: string) => ipcRenderer.invoke('accounting:restore-trash-item', id),
  purgeTrashItem: (id: string) => ipcRenderer.invoke('accounting:purge-trash-item', id),
  emptyTrash: () => ipcRenderer.invoke('accounting:empty-trash'),
  setReceiptStatus: (payload: unknown) =>
    ipcRenderer.invoke('accounting:set-receipt-status', payload),
  pickReceiptFiles: () => ipcRenderer.invoke('accounting:pick-receipt-files'),
  addFilesToYearBucket: (payload: unknown) =>
    ipcRenderer.invoke('accounting:add-files', payload),
  loadMediaFile: (filePath: string) => ipcRenderer.invoke('accounting:load-media', filePath),
  updateReceiptsMeta: (patches: unknown) =>
    ipcRenderer.invoke('accounting:update-receipts-meta', patches),
  extractReceiptWithAi: (input: unknown) =>
    ipcRenderer.invoke('accounting:extract-receipt-ai', input),
  extractReceiptsBatchWithAi: (inputs: unknown) =>
    ipcRenderer.invoke('accounting:extract-receipts-batch-ai', inputs),
  exportBilling: (req: unknown) => ipcRenderer.invoke('accounting:export-billing', req),
  listBillingHistory: () => ipcRenderer.invoke('accounting:list-billing-history'),
  undoBillingExport: (historyId: string) => ipcRenderer.invoke('accounting:undo-billing', historyId),
  getCloudSyncStatus: (rootDir?: string) =>
    ipcRenderer.invoke('accounting:get-cloud-sync-status', rootDir),
  syncCloudWorkspace: (rootDir?: string) =>
    ipcRenderer.invoke('accounting:sync-cloud-workspace', rootDir),
  launchNextcloudApp: () => ipcRenderer.invoke('accounting:launch-nextcloud'),
  onWorkspaceFsChanged: (
    callback: (payload: { rootDir: string; changedAt: string }) => void,
  ) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: { rootDir: string; changedAt: string },
    ) => callback(payload);
    ipcRenderer.on('accounting:workspace-fs-changed', listener);
    return () => {
      ipcRenderer.removeListener('accounting:workspace-fs-changed', listener);
    };
  },
});

contextBridge.exposeInMainWorld('updaterApi', {
  getState: () => ipcRenderer.invoke('updater:get-state'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  openReleasePage: () => ipcRenderer.invoke('updater:open-release-page'),
  onStatusChanged: (callback: (state: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: unknown) => callback(state);
    ipcRenderer.on('updater:status-changed', listener);
    return () => {
      ipcRenderer.removeListener('updater:status-changed', listener);
    };
  },
});
