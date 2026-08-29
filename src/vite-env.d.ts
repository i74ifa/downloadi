/// <reference types="vite/client" />

import type { DownloadiApi } from '../shared/types'

declare global {
  interface Window {
    /** Exposed by electron/preload.ts via contextBridge. */
    downloadi: DownloadiApi
  }
}

export {}
