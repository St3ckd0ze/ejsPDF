import * as path from 'node:path';
import { BrowserWindow, dialog, ipcMain, net, shell } from 'electron';
import type {
  AiExtractReceiptInput,
  AiProvider,
  AppSettingsUpdatePayload,
  BillingExportRequest,
  CategoryName,
  CostCenterEntry,
  CreateProjectInput,
  CreateYearInput,
  ReceiptBucket,
  ReceiptMetaPatch,
  ReceiptStatus,
} from '../types';
import {
  readCostCenterRegistry,
  saveCostCenterRegistry,
  syncRegistryFromWorkspace,
  upsertCostCenterInRegistry,
} from '../services/costCenterRegistryService';
import {
  extractReceiptsBatchWithAi,
  extractReceiptWithAi,
} from '../services/aiExtractionService';
import { listAvailableAiModels, testAiConnection } from '../services/aiTestService';
import { exportBillingSession } from '../services/billingExportService';
import { listBillingHistory, undoBillingExport } from '../services/billingHistoryService';
import { renderCoverSheetPdf } from '../services/coverSheetPdfService';
import { loadMediaFile } from '../services/mediaService';
import {
  emptyTrash,
  listTrashItems,
  moveFileToAppTrash,
  purgeTrashItem,
  restoreTrashItem,
} from '../services/trashService';
import {
  getCloudSyncStatus,
  launchNextcloudApp,
  startWorkspaceWatcher,
  stopWorkspaceWatcher,
  syncCloudWorkspace,
} from '../services/cloudSyncService';
import {
  getDecryptedApiKey,
  getSettings,
  removeSignaturePng,
  updateSettings,
  uploadSignaturePng,
} from '../services/settingsStore';
import {
  addFilesToYearBucket,
  createCategory,
  createProject,
  createYear,
  deleteCategory,
  deleteReceiptFile,
  moveReceiptFile,
  parseProjectFolderName,
  parseYearFolderName,
  renameReceiptFile,
  scanWorkspace,
  setReceiptStatus,
  updateReceiptsMeta,
  updateYearAdvanceAmount,
  updateYearCostCenter,
} from '../services/workspaceService';

const electronFetch: typeof fetch = (input, init) =>
  net.fetch(
    typeof input === 'string' || input instanceof Request ? input : input.toString(),
    init as Parameters<typeof net.fetch>[1],
  );

function syncWatcherToRootDir(rootDir: string): void {
  const trimmed = rootDir.trim();
  if (!trimmed) {
    stopWorkspaceWatcher();
    return;
  }
  startWorkspaceWatcher(trimmed, (payload) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('accounting:workspace-fs-changed', payload);
      }
    }
  });
}

export function registerAccountingIpcHandlers(): void {
  ipcMain.handle('settings:get', async () => {
    const settings = await getSettings();
    syncWatcherToRootDir(settings.rootDir);
    return settings;
  });

  ipcMain.handle('settings:update', async (_event, payload: AppSettingsUpdatePayload) => {
    const updated = await updateSettings(payload);
    syncWatcherToRootDir(updated.rootDir);
    return updated;
  });

  ipcMain.handle('settings:pick-root-dir', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const options: Electron.OpenDialogOptions = {
      title: 'Abrechnungs-Hauptordner auswählen (z. B. Nextcloud /Abrechnung)',
      properties: ['openDirectory'],
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
  });

  ipcMain.handle('settings:pick-output-dir-root', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const options: Electron.OpenDialogOptions = {
      title: 'Ausgabeordner für fertige Abrechnungen auswählen',
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
  });

  ipcMain.handle('settings:pick-signature', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const options: Electron.OpenDialogOptions = {
      title: 'Unterschrift als PNG auswählen (idealerweise transparenter Hintergrund)',
      properties: ['openFile'],
      filters: [{ name: 'PNG-Bild', extensions: ['png'] }],
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return uploadSignaturePng(result.filePaths[0]);
  });

  ipcMain.handle('settings:remove-signature', async () => removeSignaturePng());

  ipcMain.handle(
    'settings:test-ai',
    async (_event, payload: { provider: AiProvider; model: string; apiKey?: string }) => {
      const apiKey = payload.apiKey?.trim() ? payload.apiKey : await getDecryptedApiKey();
      return testAiConnection(payload.provider, payload.model, apiKey, electronFetch);
    },
  );

  ipcMain.handle(
    'settings:list-ai-models',
    async (_event, payload: { provider: AiProvider; apiKey?: string }) => {
      const apiKey = payload.apiKey?.trim() ? payload.apiKey : await getDecryptedApiKey();
      return listAvailableAiModels(payload.provider, apiKey, electronFetch);
    },
  );

  ipcMain.handle('accounting:scan-workspace', async (_event, customRootDir?: string) => {
    const settings = await getSettings();
    const targetRoot = customRootDir?.trim() || settings.rootDir;
    syncWatcherToRootDir(targetRoot);
    const scan = await scanWorkspace(
      targetRoot,
      settings.outputDirRoot,
      settings.outputFolders.quittung,
    );
    if (scan.exists && scan.projects.length > 0) {
      await syncRegistryFromWorkspace(scan.rootDir, scan.projects).catch(() => {});
    }
    return scan;
  });

  ipcMain.handle('accounting:get-cloud-sync-status', async (_event, customRootDir?: string) => {
    const settings = await getSettings();
    const targetRoot = customRootDir?.trim() || settings.rootDir;
    return getCloudSyncStatus(targetRoot);
  });

  ipcMain.handle('accounting:sync-cloud-workspace', async (_event, customRootDir?: string) => {
    const settings = await getSettings();
    const targetRoot = customRootDir?.trim() || settings.rootDir;
    syncWatcherToRootDir(targetRoot);
    return syncCloudWorkspace(targetRoot);
  });

  ipcMain.handle('accounting:launch-nextcloud', async () => launchNextcloudApp());

  ipcMain.handle(
    'accounting:create-category',
    async (_event, payload: { rootDir?: string; name: string }) => {
      const settings = await getSettings();
      const targetRoot = payload?.rootDir?.trim() || settings.rootDir;
      return createCategory(targetRoot, payload?.name ?? '');
    },
  );

  ipcMain.handle(
    'accounting:delete-category',
    async (_event, payload: { rootDir?: string; name: string }) => {
      const settings = await getSettings();
      const targetRoot = payload?.rootDir?.trim() || settings.rootDir;
      return deleteCategory(targetRoot, payload?.name ?? '');
    },
  );

  ipcMain.handle('accounting:create-project', async (_event, input: CreateProjectInput) => {
    await createProject(input);
    const settings = await getSettings();
    const targetRoot = input.rootDir?.trim() || settings.rootDir;
    if (targetRoot && input.costCenter?.trim()) {
      await upsertCostCenterInRegistry(targetRoot, {
        category: input.category,
        projectName: input.name,
        year: input.year,
        costCenter: input.costCenter,
      }).catch(() => {});
    }
  });

  ipcMain.handle('accounting:create-year', async (_event, input: CreateYearInput) => {
    await createYear(input);
    const settings = await getSettings();
    if (settings.rootDir && input.costCenter?.trim()) {
      const projDir = path.resolve(input.projectDirPath);
      const parsedProj = parseProjectFolderName(path.basename(projDir));
      const cat = path.basename(path.dirname(projDir));
      await upsertCostCenterInRegistry(settings.rootDir, {
        category: cat,
        projectName: parsedProj.displayName,
        year: input.year,
        costCenter: input.costCenter,
      }).catch(() => {});
    }
  });

  ipcMain.handle(
    'accounting:update-year-cost-center',
    async (_event, payload: { yearDirPath: string; costCenter: string }) => {
      const res = await updateYearCostCenter(payload.yearDirPath, payload.costCenter);
      const settings = await getSettings();
      if (settings.rootDir && res.costCenter) {
        const yrDir = path.resolve(res.yearDirPath);
        const yrParsed = parseYearFolderName(path.basename(yrDir));
        const projDir = path.dirname(yrDir);
        const projParsed = parseProjectFolderName(path.basename(projDir));
        const cat = path.basename(path.dirname(projDir));
        if (yrParsed) {
          await upsertCostCenterInRegistry(settings.rootDir, {
            category: cat,
            projectName: projParsed.displayName,
            year: yrParsed.year,
            costCenter: res.costCenter,
          }).catch(() => {});
        }
      }
      return res;
    },
  );

  ipcMain.handle(
    'accounting:update-year-advance',
    async (_event, payload: { yearDirPath: string; bavoAdvanceAmount: number | null }) =>
      updateYearAdvanceAmount(payload.yearDirPath, payload.bavoAdvanceAmount),
  );

  ipcMain.handle('accounting:get-cost-centers', async (_event, customRootDir?: string) => {
    const settings = await getSettings();
    const targetRoot = customRootDir?.trim() || settings.rootDir;
    return readCostCenterRegistry(targetRoot);
  });

  ipcMain.handle(
    'accounting:save-cost-centers',
    async (_event, payload: { rootDir?: string; entries: CostCenterEntry[] }) => {
      const settings = await getSettings();
      const targetRoot = payload?.rootDir?.trim() || settings.rootDir;
      return saveCostCenterRegistry(targetRoot, payload?.entries ?? []);
    },
  );

  ipcMain.handle(
    'accounting:rename-receipt',
    async (
      _event,
      payload: { yearDirPath: string; relativeToYear: string; newFileName: string },
    ) => renameReceiptFile(payload.yearDirPath, payload.relativeToYear, payload.newFileName),
  );

  ipcMain.handle(
    'accounting:move-receipt',
    async (
      _event,
      payload: { yearDirPath: string; relativeToYear: string; targetBucket: ReceiptBucket },
    ) => moveReceiptFile(payload.yearDirPath, payload.relativeToYear, payload.targetBucket),
  );

  ipcMain.handle(
    'accounting:delete-receipt',
    async (
      _event,
      payload: {
        yearDirPath: string;
        relativeToYear: string;
        category?: CategoryName;
        projectDisplayName?: string;
        year?: string;
      },
    ) => {
      const settings = await getSettings();
      if (settings.rootDir) {
        await moveFileToAppTrash({
          rootDir: settings.rootDir,
          yearDirPath: payload.yearDirPath,
          relativeToYear: payload.relativeToYear,
          category: payload.category,
          projectDisplayName: payload.projectDisplayName,
          year: payload.year,
        });
        return;
      }
      await deleteReceiptFile(payload.yearDirPath, payload.relativeToYear, (targetPath) =>
        shell.trashItem(targetPath),
      );
    },
  );

  ipcMain.handle('accounting:list-trash', async () => {
    const settings = await getSettings();
    return listTrashItems(settings.rootDir);
  });

  ipcMain.handle('accounting:restore-trash-item', async (_event, id: string) => {
    const settings = await getSettings();
    return restoreTrashItem(settings.rootDir, id);
  });

  ipcMain.handle('accounting:purge-trash-item', async (_event, id: string) => {
    const settings = await getSettings();
    return purgeTrashItem(settings.rootDir, id);
  });

  ipcMain.handle('accounting:empty-trash', async () => {
    const settings = await getSettings();
    return emptyTrash(settings.rootDir);
  });

  ipcMain.handle(
    'accounting:set-receipt-status',
    async (
      _event,
      payload: { yearDirPath: string; relativeToYear: string; status: ReceiptStatus },
    ) => setReceiptStatus(payload.yearDirPath, payload.relativeToYear, payload.status),
  );

  ipcMain.handle('accounting:pick-receipt-files', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    const options: Electron.OpenDialogOptions = {
      title: 'Belege hinzufügen (PDF, JPG, PNG, HEIC)',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Alle Belege', extensions: ['pdf', 'jpg', 'jpeg', 'png', 'heic'] },
        { name: 'PDF-Dokumente', extensions: ['pdf'] },
        { name: 'Bilder & iPhone-Fotos', extensions: ['jpg', 'jpeg', 'png', 'heic'] },
      ],
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? [] : result.filePaths;
  });

  ipcMain.handle(
    'accounting:add-files',
    async (
      _event,
      payload: { yearDirPath: string; bucket: ReceiptBucket; sourcePaths: string[] },
    ) => addFilesToYearBucket(payload.yearDirPath, payload.bucket, payload.sourcePaths),
  );

  ipcMain.handle('accounting:load-media', async (_event, filePath: string) =>
    loadMediaFile(filePath),
  );

  ipcMain.handle('accounting:update-receipts-meta', async (_event, patches: ReceiptMetaPatch[]) =>
    updateReceiptsMeta(patches),
  );

  ipcMain.handle(
    'accounting:extract-receipt-ai',
    async (_event, input: AiExtractReceiptInput) => {
      const settings = await getSettings();
      const apiKey = await getDecryptedApiKey();
      const result = await extractReceiptWithAi({
        input,
        provider: settings.ai.provider,
        model: settings.ai.model,
        apiKey,
        fetchFn: electronFetch,
      });

      if (result.ok && result.modelMigrated && result.usedModel && result.usedModel !== settings.ai.model) {
        await updateSettings({ ai: { model: result.usedModel } });
      }
      return result;
    },
  );

  ipcMain.handle(
    'accounting:extract-receipts-batch-ai',
    async (_event, inputs: AiExtractReceiptInput[]) => {
      const settings = await getSettings();
      const apiKey = await getDecryptedApiKey();
      const batchResult = await extractReceiptsBatchWithAi({
        inputs,
        provider: settings.ai.provider,
        model: settings.ai.model,
        apiKey,
        fetchFn: electronFetch,
      });

      if (
        batchResult.modelMigrated &&
        batchResult.usedModel &&
        batchResult.usedModel !== settings.ai.model
      ) {
        await updateSettings({ ai: { model: batchResult.usedModel } });
      }
      return batchResult;
    },
  );

  ipcMain.handle(
    'accounting:export-billing',
    async (_event, request: BillingExportRequest) => {
      const settings = await getSettings();
      return exportBillingSession({
        request,
        settings,
        coverSheetPdfRenderer: renderCoverSheetPdf,
      });
    },
  );

  ipcMain.handle('accounting:list-billing-history', async () => {
    const settings = await getSettings();
    return listBillingHistory(settings);
  });

  ipcMain.handle('accounting:undo-billing', async (_event, historyId: string) => {
    const settings = await getSettings();
    return undoBillingExport(historyId, settings);
  });
}
