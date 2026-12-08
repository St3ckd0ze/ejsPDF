/// <reference types="vite/client" />

import type { EjsDesktopApi } from './types/models';
import type { AccountingDesktopApi } from './types/accounting';

declare global {
  interface Window {
    ejsApi?: EjsDesktopApi;
    accountingApi?: AccountingDesktopApi;
  }
}
