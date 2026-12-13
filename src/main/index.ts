import os from 'node:os'
import { app } from 'electron'
import contextMenu from 'electron-context-menu'
import { setProxy } from './http'
import { registerIpcHandlers } from './ipc'
import { logger } from './logger'
import { settings } from './settings'
import { loadTasks } from './tasks/state'
import { createMainWindow, createTray, destroyTray, focusMainWindow, getMainWindow, showMainWindow } from './windows'

// Only one copy of the app may run; a second launch focuses the first one.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  start()
}

function start(): void {
  contextMenu({ showCopyImage: false, showCopyImageAddress: false, showInspectElement: false, showServices: false })

  // TODO(phase 2): these switches came with the original app. Re-evaluate once the UI is
  // sandboxed; "no-sandbox" in particular turns off Chromium's sandbox for every process.
  app.commandLine.appendSwitch('no-sandbox')
  app.commandLine.appendSwitch('disable-gpu')
  app.commandLine.appendSwitch('disable-software-rasterizer')
  app.commandLine.appendSwitch('disable-gpu-compositing')
  app.commandLine.appendSwitch('disable-gpu-rasterization')
  app.commandLine.appendSwitch('disable-gpu-sandbox')
  app.disableHardwareAcceleration()

  process.on('uncaughtException', (error, origin) => logger.error(`uncaughtException: ${error.stack ?? String(error)} | ${origin}`))
  process.on('unhandledRejection', (reason) => logger.error(`unhandledRejection: ${reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)}`))

  logger.info(`\n\n----- ${app.getName()} | v${app.getVersion()} | ${os.platform()} -----\n\n`)

  app.on('second-instance', focusMainWindow)

  registerIpcHandlers()

  void app.whenReady().then(() => {
    createMainWindow()
    createTray()
    loadTasks()
    setProxy(settings.get('config_proxy'))
  })

  app.on('window-all-closed', () => {
    // On macOS apps usually stay running until the user quits explicitly (Cmd+Q).
    if (process.platform !== 'darwin') {
      destroyTray()
      app.quit()
    }
  })

  app.on('activate', () => {
    // macOS: clicking the Dock icon re-creates or shows the window.
    if (getMainWindow() === null) createMainWindow()
    else showMainWindow()
  })
}
