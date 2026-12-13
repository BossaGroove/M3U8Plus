/// <reference types="vite/client" />
import type { PreloadApi } from '../../shared/ipc'

declare global {
  interface Window {
    /** Exposed by src/preload/index.ts. */
    api: PreloadApi
  }
}

export {}
