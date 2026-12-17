/// <reference types="vite/client" />

import type { EjsDesktopApi } from './types/models';
import type { AccountingDesktopApi } from './types/accounting';
import type { UpdaterDesktopApi } from './types/updater';

declare global {
  interface Window {
    ejsApi?: EjsDesktopApi;
    accountingApi?: AccountingDesktopApi;
    updaterApi?: UpdaterDesktopApi;
  }
}
