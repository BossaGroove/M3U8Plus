import { app } from 'electron'
// electron-updater is CommonJS: its exports come as the default import.
import electronUpdater from 'electron-updater'
import type { ProgressInfo, UpdateInfo } from 'electron-updater'
import type { UpdateState, UpdateStatus, UpdateTrigger } from '../shared/types'
import { logger } from './logger'
import { getProxy, settings } from './settings'
import { testBackground } from './testMode'
import { formatDateTime } from './util'
import { broadcast, showMainWindow } from './windows'

const { autoUpdater } = electronUpdater

/**
 * Settings → Software Update, through electron-updater. The only network call the app makes besides the user's
 * streams: it reads the app's own GitHub Releases (latest-mac.yml / latest.yml, written by electron-builder) and
 * downloads an update from there. Nothing about the user or their downloads is sent. On macOS an update must be
 * signed by the same Developer ID (Squirrel.Mac checks), so only packaged builds update. Requests go through the
 * proxy set in Settings (applyUpdaterProxy).
 *
 * Checks run at launch and once a day while Check for Updates Automatically is on, and on Check Now / the app
 * menu's Check for Updates…. A found update is offered in the window (UpdateDialog.vue), except one skipped for
 * automatic checks; with Download and Install Automatically on it downloads quietly and installs when the app quits.
 *
 * Tests (development build, M3U8PLUS_TEST_BACKGROUND=1) can point it at a local feed with
 * M3U8PLUS_TEST_UPDATE_FEED; packaged builds ignore that variable.
 */
const testFeed = testBackground && !app.isPackaged ? process.env.M3U8PLUS_TEST_UPDATE_FEED : undefined
const supported = app.isPackaged || Boolean(testFeed)
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const FIRST_CHECK_DELAY = testFeed ? 1000 : 10_000

let status: UpdateStatus = { state: supported ? 'idle' : 'unsupported' }
// Who asked for the check in progress: a manual check's outcome is always shown.
let checkTrigger: UpdateTrigger = 'auto'
let installAfterDownload = false
/** When the last check began (Date.now(): wall-clock time, which keeps going while the Mac sleeps). */
let lastCheckAt = 0

export function updateState(): UpdateState {
	return {
		autoCheck: settings.get('updateAutoCheck') !== false,
		autoInstall: settings.get('updateAutoInstall') === true,
		beta: settings.get('updateBeta') === true,
		lastChecked: settings.get('updateLastChecked') || '',
		skipped: settings.get('updateSkipped') || '',
		version: app.getVersion(),
		status
	}
}

function setStatus(next: UpdateStatus, trigger: UpdateTrigger = 'change'): void {
	status = next
	broadcast('update-state', updateState(), trigger)
}

/** GitHub gives release notes as HTML (one string, or one per version with fullChangelog); the window shows them as text. */
function notesOf(info: UpdateInfo): string {
	const notes = info.releaseNotes
	if (typeof notes === 'string') return notes
	if (Array.isArray(notes)) return notes.map((note) => note.note ?? '').join('\n')
	return ''
}

function configure(): void {
	autoUpdater.logger = {
		info: (message?: unknown) => logger.info(`updater: ${String(message)}`),
		warn: (message?: unknown) => logger.warn(`updater: ${String(message)}`),
		error: (message?: unknown) => logger.error(`updater: ${String(message)}`),
		debug: () => undefined
	}
	autoUpdater.autoInstallOnAppQuit = true
	if (testFeed) {
		autoUpdater.forceDevUpdateConfig = true
		autoUpdater.setFeedURL({ provider: 'generic', url: testFeed })
	}
	autoUpdater.on('update-available', (info: UpdateInfo) => {
		settings.set('updateLastChecked', formatDateTime())
		const found = { version: info.version, notes: notesOf(info) }
		// Download and Install Automatically: downloaded here, so a version the user skipped is left alone (D49:
		// electron-updater's autoDownload fetched every version it found, and it was installed at the next quit).
		if (settings.get('updateAutoInstall') === true && info.version !== settings.get('updateSkipped')) {
			setStatus({ state: 'downloading', ...found, percent: 0 }, checkTrigger)
			autoUpdater.downloadUpdate().catch(() => undefined) // reported through the 'error' event
		} else setStatus({ state: 'available', ...found }, checkTrigger)
	})
	autoUpdater.on('update-not-available', () => {
		settings.set('updateLastChecked', formatDateTime())
		setStatus({ state: 'none' }, checkTrigger)
	})
	autoUpdater.on('download-progress', (progress: ProgressInfo) => {
		if (status.state === 'available' || status.state === 'downloading') setStatus({ state: 'downloading', version: status.version, notes: status.notes, percent: Math.floor(progress.percent) })
	})
	autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
		// As the check that found it: after a manual check the window shows it ready (D60: it said nothing).
		setStatus({ state: 'ready', version: info.version, notes: notesOf(info) }, checkTrigger)
		if (installAfterDownload) autoUpdater.quitAndInstall()
	})
	autoUpdater.on('error', (error: Error) => {
		logger.error(`updater: ${error.stack ?? error.message}`)
		installAfterDownload = false
		// A failure while checking, or while downloading or installing an update (U16).
		setStatus({ state: 'error', during: status.state === 'checking' ? 'check' : 'install' }, checkTrigger)
	})
}

/** Checks for an update (no-op while a check or download is under way, or in a build that can't update). */
export function checkForUpdates(trigger: 'manual' | 'auto'): void {
	if (!supported) {
		if (trigger === 'manual') broadcast('update-state', updateState(), 'manual')
		return
	}
	if (status.state === 'checking' || status.state === 'downloading') return
	// A downloaded update stays ready to install; checking again would download it again.
	if (status.state === 'ready') {
		if (trigger === 'manual') broadcast('update-state', updateState(), 'manual')
		return
	}
	checkTrigger = trigger
	lastCheckAt = Date.now()
	// Never on its own: update-available decides, skipping a skipped version (D49).
	autoUpdater.autoDownload = false
	autoUpdater.allowPrerelease = settings.get('updateBeta') === true
	setStatus({ state: 'checking' })
	autoUpdater.checkForUpdates().catch(() => undefined) // reported through the 'error' event
}

/** App menu → Check for Updates…: brings the window up, where the outcome is shown. */
export function checkForUpdatesFromMenu(): void {
	showMainWindow()
	checkForUpdates('manual')
}

/** Install and Restart: download the offered update if needed, then restart into it. */
export function installUpdate(): void {
	if (status.state === 'ready') {
		autoUpdater.quitAndInstall()
		return
	}
	if (status.state !== 'available') return
	installAfterDownload = true
	setStatus({ state: 'downloading', version: status.version, notes: status.notes, percent: 0 })
	autoUpdater.downloadUpdate().catch(() => undefined) // reported through the 'error' event
}

export function skipVersion(version: string): UpdateState {
	settings.set('updateSkipped', version)
	return updateState()
}

/** Saves one of the three switches. Turning beta on or off matters from the next check. */
export function setUpdateSetting(key: 'updateAutoCheck' | 'updateAutoInstall' | 'updateBeta', on: boolean): UpdateState {
	settings.set(key, on)
	const state = updateState()
	broadcast('update-state', state, 'change')
	return state
}

/** Update checks and downloads go through the HTTP proxy set in Settings, like every other request (direct without one). */
export function applyUpdaterProxy(proxy: string): void {
	if (!supported) return
	void autoUpdater.netSession.setProxy(proxy ? { proxyRules: proxy } : { mode: 'direct' })
}

/** At launch: sets the updater up and, if automatic checks are on, checks soon and then once a day. */
export function startUpdater(): void {
	if (!supported) return
	configure()
	applyUpdaterProxy(getProxy())
	const autoCheck = (): void => {
		if (settings.get('updateAutoCheck') !== false) checkForUpdates('auto')
	}
	setTimeout(autoCheck, FIRST_CHECK_DELAY)
	// Once a day by the wall clock, looked at every hour (D60: a 24-hour timer's clock stops while the Mac sleeps, so
	// on a laptop that sleeps most of the day the "daily" check came every few days).
	setInterval(() => {
		if (Date.now() - lastCheckAt >= DAY) autoCheck()
	}, HOUR)
}
