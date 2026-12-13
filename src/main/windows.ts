import path from 'node:path'
import { app, BrowserWindow, Menu, nativeImage, shell, Tray } from 'electron'
import type { MainToRenderer } from '../shared/ipc'
import { logger } from './logger'

let mainWindow: BrowserWindow | null = null
let playerWindow: BrowserWindow | null = null
let tray: Tray | null = null
let firstHide = true

/** Project root in development, app.asar in a packaged app. */
const appFile = (...parts: string[]): string => path.join(app.getAppPath(), ...parts)

export function getMainWindow(): BrowserWindow | null {
  return mainWindow
}

/** Sends a message to the main window's UI, if the window is still open. */
export function sendToRenderer<C extends keyof MainToRenderer>(channel: C, ...args: MainToRenderer[C]): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, ...args)
}

export function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1024,
    height: 600,
    skipTaskbar: false,
    transparent: false,
    frame: false,
    resizable: true,
    icon: appFile('resource', 'icon', 'logo.png'),
    alwaysOnTop: false,
    hasShadow: false,
    webPreferences: {
      // TODO(phase 2): the legacy UI (start.js) calls require('electron') directly, so it needs
      // Node access in the page. Replace with a sandboxed preload + contextBridge in the Vue rewrite.
      nodeIntegration: true,
      contextIsolation: false,
      sandbox: false,
      spellcheck: false,
      webSecurity: app.isPackaged
    }
  })
  mainWindow.setMenu(null)
  void mainWindow.loadFile(appFile('start.html'))
  if (!app.isPackaged) mainWindow.webContents.openDevTools({ mode: 'detach' })

  mainWindow.on('closed', () => {
    mainWindow = null
  })
  mainWindow.webContents.setWindowOpenHandler((details) => {
    void shell.openExternal(details.url)
    return { action: 'deny' }
  })
}

export function showMainWindow(): void {
  mainWindow?.show()
}

/** Hides the main window to the tray (the window's own close button does this). */
export function hideMainWindow(): void {
  if (!mainWindow) return
  mainWindow.hide()
  if (firstHide && tray) {
    // Windows only; a no-op elsewhere.
    tray.displayBalloon({
      icon: appFile('resource', 'icon', 'logo-512.png'),
      title: '提示',
      content: '我隐藏到这里了哦，双击我显示主窗口！'
    })
    firstHide = false
  }
}

/** Brings the existing window forward when a second copy of the app is launched. */
export function focusMainWindow(): void {
  if (!mainWindow) {
    app.quit()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  else if (mainWindow.isVisible()) mainWindow.focus()
  else {
    mainWindow.show()
    mainWindow.focus()
  }
}

export function createPlayerWindow(src: string): void {
  if (!playerWindow) {
    playerWindow = new BrowserWindow({
      width: 1024,
      height: 600,
      skipTaskbar: false,
      transparent: false,
      frame: false,
      resizable: true,
      icon: appFile('resource', 'icon', 'logo.png'),
      alwaysOnTop: false,
      hasShadow: false,
      parent: mainWindow ?? undefined,
      webPreferences: { nodeIntegration: true }
    })
    playerWindow.setMenu(null)
    playerWindow.on('closed', () => {
      logger.info('playerWindow close.')
      playerWindow = null
    })
  }
  void playerWindow.loadFile(appFile('player.html'), { search: 'src=' + src })
}

export function createTray(): void {
  const icon = nativeImage.createFromPath(appFile('resource', 'icon', 'logo.png'))
  tray = new Tray(icon.resize({ width: 20, height: 20 }))
  tray.setTitle(app.getName())
  tray.setToolTip(app.getName())
  tray.on('double-click', showMainWindow)
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '显示窗口', type: 'normal', click: showMainWindow },
      { type: 'separator' },
      {
        label: '退出',
        type: 'normal',
        click: () => {
          playerWindow?.close()
          mainWindow?.close()
          setTimeout(() => app.quit(), 2000)
        }
      }
    ])
  )
}

export function destroyTray(): void {
  tray?.destroy()
  tray = null
}
