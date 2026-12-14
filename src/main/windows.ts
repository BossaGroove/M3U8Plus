import path from 'node:path'
import { app, BrowserWindow, shell, type WebContents } from 'electron'
import type { EventChannel, EventChannels } from '../shared/ipc'
import { currentLocale } from './i18n'
import { logger } from './logger'
import { mediaUrlFor } from './media'

let mainWindow: BrowserWindow | null = null
let playerWindow: BrowserWindow | null = null

/** Project root in development, app.asar in a packaged app. */
const appFile = (...parts: string[]): string => path.join(app.getAppPath(), ...parts)

/** Set by `electron-vite dev`: the Vite dev server serving src/renderer. */
const devServerUrl = !app.isPackaged ? process.env['ELECTRON_RENDERER_URL'] : undefined

const secureWebPreferences = {
	preload: appFile('out', 'preload', 'index.cjs'),
	sandbox: true,
	contextIsolation: true,
	nodeIntegration: false,
	spellcheck: false
}

/** Loads one of the renderer pages (index.html, player.html) from Vite in dev or from out/renderer. */
function loadPage(window: BrowserWindow, page: string, extraQuery?: Record<string, string>): void {
	// The page reads `lang` at startup, so it renders in the right language from the first paint.
	const query = { lang: currentLocale(), ...extraQuery }
	if (devServerUrl) {
		const url = new URL(page, devServerUrl.endsWith('/') ? devServerUrl : devServerUrl + '/')
		for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)
		void window.loadURL(url.toString())
	} else {
		void window.loadFile(appFile('out', 'renderer', page), { query })
	}
}

/** Keeps a window on the app's own pages: links open in the default browser instead. */
function lockNavigation(contents: WebContents): void {
	contents.setWindowOpenHandler((details) => {
		if (/^https?:/.test(details.url)) void shell.openExternal(details.url)
		return { action: 'deny' }
	})
	contents.on('will-navigate', (event, url) => {
		if (new URL(url).origin !== new URL(contents.getURL()).origin) {
			event.preventDefault()
			if (/^https?:/.test(url)) void shell.openExternal(url)
		}
	})
}

export function getMainWindow(): BrowserWindow | null {
	return mainWindow
}

/** Sends a push message to every open window (main window and player). */
export function broadcast<C extends EventChannel>(channel: C, ...args: EventChannels[C]): void {
	for (const window of BrowserWindow.getAllWindows()) {
		if (!window.isDestroyed()) window.webContents.send(channel, ...args)
	}
}

/** Sends a push message to the main window's UI, if the window is still open. */
export function sendToRenderer<C extends EventChannel>(channel: C, ...args: EventChannels[C]): void {
	if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, ...args)
}

export function createMainWindow(): void {
	mainWindow = new BrowserWindow({
		width: 1024,
		height: 600,
		minWidth: 900,
		minHeight: 480,
		frame: false,
		resizable: true,
		hasShadow: false,
		icon: appFile('resource', 'icon', 'logo.png'),
		webPreferences: secureWebPreferences
	})
	mainWindow.setMenu(null)
	lockNavigation(mainWindow.webContents)
	loadPage(mainWindow, 'index.html')

	mainWindow.on('closed', () => {
		mainWindow = null
	})
}

export function showMainWindow(): void {
	mainWindow?.show()
}

/**
 * The window's own close button: the app keeps running (downloads continue).
 * On macOS the window is hidden and clicking the Dock icon brings it back; there
 * is no Dock elsewhere, so it is minimized to the taskbar instead.
 */
export function hideMainWindow(): void {
	if (!mainWindow) return
	if (process.platform === 'darwin') mainWindow.hide()
	else mainWindow.minimize()
}

/** Brings the existing window forward when a second copy of the app is launched. */
export function focusMainWindow(): void {
	// TODO(bug D24): quits the running app if its window was closed (e.g. Cmd+W) instead of re-creating it.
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

export function createPlayerWindow(videoPath: string): void {
	if (!playerWindow) {
		playerWindow = new BrowserWindow({
			width: 1024,
			height: 600,
			frame: false,
			resizable: true,
			hasShadow: false,
			backgroundColor: '#000000',
			icon: appFile('resource', 'icon', 'logo.png'),
			parent: mainWindow ?? undefined,
			webPreferences: secureWebPreferences
		})
		playerWindow.setMenu(null)
		lockNavigation(playerWindow.webContents)
		playerWindow.on('closed', () => {
			logger.info('playerWindow close.')
			playerWindow = null
		})
	}
	loadPage(playerWindow, 'player.html', { src: mediaUrlFor(videoPath), title: path.basename(videoPath) })
}
