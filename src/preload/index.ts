import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import { EVENT_CHANNELS, INVOKE_CHANNELS, type EventChannel, type InvokeChannel, type PreloadApi } from '../shared/ipc'

// Runs sandboxed: only the channels listed in src/shared/ipc.ts are reachable from the page.
const api: PreloadApi = {
  invoke(channel, ...args) {
    if (!INVOKE_CHANNELS.includes(channel as InvokeChannel)) return Promise.reject(new Error(`Unknown channel: ${channel}`))
    return ipcRenderer.invoke(channel, ...args)
  },
  on(channel, listener) {
    if (!EVENT_CHANNELS.includes(channel as EventChannel)) throw new Error(`Unknown channel: ${channel}`)
    const wrapped = (_event: IpcRendererEvent, ...args: unknown[]): void => (listener as (...a: unknown[]) => void)(...args)
    ipcRenderer.on(channel, wrapped)
    return () => ipcRenderer.removeListener(channel, wrapped)
  },
  getPathForFile(file) {
    return webUtils.getPathForFile(file)
  }
}

contextBridge.exposeInMainWorld('api', api)
