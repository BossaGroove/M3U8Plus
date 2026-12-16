import path from 'node:path'
import { app, autoUpdater as nativeUpdater, BrowserWindow, nativeTheme, shell, type BrowserWindowConstructorOptions, type WebContents } from 'electron'
import type { EventChannel, EventChannels } from '../shared/ipc'
import type { Theme } from '../shared/types'
import { currentLocale } from './i18n'
import { logger } from './logger'
import { mediaUrlFor } from './media'
import { getTheme } from './settings'
import { present, testBackground, testWindowOptions } from './testMode'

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
/** The app's theme colour, the navy of its icon: the title bars (and the Windows caption buttons' background). */
const TITLE_BAR_COLOR = '#14507A'

/**
 * Native window controls inside the app's own title bar (of `height` px): the
 * macOS traffic lights (close, minimize, zoom) centred in it on the left; on
 * other systems the caption buttons as an overlay on the right. The page leaves
 * room for them (it gets `platform` in its query).
 */
function windowControls(height: number): BrowserWindowConstructorOptions {
	if (process.platform === 'darwin') return { titleBarStyle: 'hidden', trafficLightPosition: { x: 16, y: Math.round((height - 14) / 2) } }
	return { titleBarStyle: 'hidden', titleBarOverlay: { color: TITLE_BAR_COLOR, symbolColor: '#ffffff', height } }
}

/** Page background per theme, so a window never flashes the other theme while it loads. */
const PAGE_BACKGROUND: Record<Theme, string> = { light: '#f3f3f3', dark: '#141414' }

/**
 * Applies the theme to the native UI (About panel, menus, right-click menus,
 * dialogs follow it instead of the system setting), to the main window's
 * background and to every open page.
 */
export function applyTheme(theme: Theme): void {
	nativeTheme.themeSource = theme
	mainWindow?.setBackgroundColor(PAGE_BACKGROUND[theme])
	broadcast('theme-changed', theme)
}

/** Set once the app is quitting, so closing the main window really closes it. */
let quitting = false
app.on('before-quit', () => {
	quitting = true
})
// Install and Restart (D35): on macOS Electron's updater (electron-updater hands over to it) closes every window
// first and quits only once they're all closed, before 'before-quit' comes. The main window must close, not hide.
nativeUpdater.on('before-quit-for-update', () => {
	quitting = true
})

function loadPage(window: BrowserWindow, page: string, extraQuery?: Record<string, string>): void {
	// The page reads `lang` and `theme` at startup, so its first paint is already right;
	// `platform` tells it which side the native window controls are on.
	const query = { lang: currentLocale(), theme: getTheme(), platform: process.platform, ...extraQuery }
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
	// The pages never navigate (they're loaded with loadURL / loadFile, which this doesn't see): every navigation is
	// refused, a web link opened in the browser. It compared origins, and every file:// URL's origin is "null", so a
	// packaged page could have navigated to any local file and kept window.api (D61).
	contents.on('will-navigate', (event, url) => {
		if (url === contents.getURL()) return // a reload (the development build's hot reload)
		event.preventDefault()
		if (/^https?:/.test(url)) void shell.openExternal(url)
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
		// Room for the task list and its details panel; fits a 1280×800 screen.
		width: 1100,
		height: 740,
		minWidth: 900,
		minHeight: 480,
		...windowControls(44),
		backgroundColor: PAGE_BACKGROUND[getTheme()],
		icon: appFile('resource', 'icon', 'logo.png'),
		webPreferences: secureWebPreferences,
		...testWindowOptions()
	})
	mainWindow.setMenu(null)
	lockNavigation(mainWindow.webContents)
	loadPage(mainWindow, 'index.html')
	if (testBackground) present(mainWindow)

	// macOS: the red button (or Cmd+W) hides the window instead; the app keeps running
	// (downloads continue) and clicking the Dock icon brings it back. Cmd+Q quits.
	mainWindow.on('close', (event) => {
		if (process.platform !== 'darwin' || quitting || !mainWindow) return
		event.preventDefault()
		const window = mainWindow
		if (window.isFullScreen()) {
			window.once('leave-full-screen', () => window.hide())
			window.setFullScreen(false)
		} else {
			window.hide()
		}
	})
	mainWindow.on('closed', () => {
		mainWindow = null
	})
}

export function showMainWindow(): void {
	if (mainWindow) present(mainWindow)
}

/** App menu → Settings… (Cmd+,): brings the main window forward on its Settings tab. */
export function showSettings(): void {
	if (!mainWindow) createMainWindow()
	if (mainWindow) present(mainWindow, true)
	sendToRenderer('show-settings')
}

/** App menu → File → New Download… (⌘N): brings the main window forward with New Download open. */
export function showNewDownload(): void {
	if (!mainWindow) createMainWindow()
	if (mainWindow) present(mainWindow, true)
	sendToRenderer('show-new-download')
}

/** Brings the existing window forward when a second copy of the app is launched. */
export function focusMainWindow(): void {
	// No window (it was closed): open a new one (this used to quit the running app: D24).
	if (!mainWindow) {
		createMainWindow()
		return
	}
	if (mainWindow.isMinimized()) mainWindow.restore()
	else if (mainWindow.isVisible()) {
		if (!testBackground) mainWindow.focus()
	} else present(mainWindow, true)
}

export function createPlayerWindow(videoPath: string): void {
	if (!playerWindow) {
		playerWindow = new BrowserWindow({
			width: 1024,
			height: 600,
			...windowControls(36),
			backgroundColor: '#000000',
			icon: appFile('resource', 'icon', 'logo.png'),
			parent: mainWindow ?? undefined,
			webPreferences: secureWebPreferences,
			...testWindowOptions()
		})
		if (testBackground) present(playerWindow)
		playerWindow.setMenu(null)
		lockNavigation(playerWindow.webContents)
		playerWindow.on('closed', () => {
			logger.info('playerWindow close.')
			playerWindow = null
		})
	} else {
		// Playing again: the player may be minimised or behind other windows (U21: it only reloaded, out of sight).
		if (playerWindow.isMinimized()) playerWindow.restore()
		present(playerWindow, true)
	}
	loadPage(playerWindow, 'player.html', { src: mediaUrlFor(videoPath), title: path.basename(videoPath) })
}
