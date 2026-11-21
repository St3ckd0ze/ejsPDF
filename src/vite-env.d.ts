/// <reference types="vite/client" />

import type { EjsDesktopApi } from './types/models';

declare global {
  interface Window {
    ejsApi?: EjsDesktopApi;
  }
}
