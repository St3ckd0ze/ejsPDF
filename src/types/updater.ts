export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'
  | 'unsupported';

export interface AppUpdateState {
  currentVersion: string;
  platform: string;
  isPackaged: boolean;
  isPortable: boolean;
  canAutoUpdate: boolean;
  phase: UpdatePhase;
  availableVersion?: string;
  releaseUrl?: string;
  releaseNotes?: string;
  downloadProgress?: number;
  bytesPerSecond?: number;
  message?: string;
  checkedAt?: string;
}

export interface UpdaterDesktopApi {
  getState: () => Promise<AppUpdateState>;
  checkForUpdates: () => Promise<AppUpdateState>;
  downloadUpdate: () => Promise<void>;
  installUpdate: () => Promise<void>;
  openReleasePage: () => Promise<void>;
  onStatusChanged: (callback: (state: AppUpdateState) => void) => () => void;
}
