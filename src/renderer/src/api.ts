import type { PreloadApi } from '../../shared/ipc'

/** Typed bridge to the main process (see src/shared/ipc.ts for every call and event). */
export const api: PreloadApi = window.api
