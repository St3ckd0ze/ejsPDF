import type { AppUpdateState } from '../types/updater';

const FALLBACK_STATE: AppUpdateState = {
  currentVersion: '0.2.5',
  platform: 'web',
  isPackaged: false,
  isPortable: false,
  canAutoUpdate: false,
  phase: 'unsupported',
  message: 'Updates sind nur in der installierten Desktop-App verfügbar.',
};

export function hasUpdaterApi(): boolean {
  return Boolean(window.updaterApi);
}

export async function getAppUpdateState(): Promise<AppUpdateState> {
  if (!window.updaterApi) return FALLBACK_STATE;
  return window.updaterApi.getState();
}

export async function checkForAppUpdates(): Promise<AppUpdateState> {
  if (!window.updaterApi) return FALLBACK_STATE;
  return window.updaterApi.checkForUpdates();
}

export async function downloadAppUpdate(): Promise<void> {
  if (!window.updaterApi) return;
  await window.updaterApi.downloadUpdate();
}

export async function installAppUpdate(): Promise<void> {
  if (!window.updaterApi) return;
  await window.updaterApi.installUpdate();
}

export async function openAppReleasePage(): Promise<void> {
  if (!window.updaterApi) return;
  await window.updaterApi.openReleasePage();
}

export function subscribeToAppUpdateState(
  callback: (state: AppUpdateState) => void,
): () => void {
  if (!window.updaterApi) return () => {};
  return window.updaterApi.onStatusChanged(callback);
}
