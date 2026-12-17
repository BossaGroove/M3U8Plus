import fs from 'node:fs'
import path from 'node:path'
import { BrowserWindow, dialog, ipcMain, Menu, shell, type IpcMainInvokeEvent, type OpenDialogOptions, type OpenDialogReturnValue } from 'electron'
import { CookieJar } from 'tough-cookie'
import type { InvokeArgs, InvokeChannel, InvokeResult } from '../shared/ipc'
import { isConcurrentDownloads, isConnectionsPerDownload, isSegmentRetries, isSegmentTimeout, isTheme, type BulkAction, type VideoTask, type ConfigDirReply, type DownloadInput, type MergeTsRequest, type Problem, type SourceEntry, type TaskAddBatchRequest, type TaskAddReply, type TaskAddRequest, type TaskEditRequest } from '../shared/types'
import { BATCH_MAX_ENTRIES, checkEntries } from '../shared/batch'
import { fileUrlFromPath } from '../shared/fileUrl'
import { isCustomKey, normalizeCustomKey } from '../shared/customKey'
import { fileNameProblem, nameKey, normalizeFileName } from '../shared/fileName'
import { normalizeProxy } from '../shared/proxy'
import { isLanguageSetting, type LanguageSetting, type Locale } from '../shared/i18n'
import { isQuality } from '../shared/quality'
import { canEdit, canForceStart, canRetry, canStart, canStop, isClearable, taskLink } from '../shared/tasks'
import { resolveFfmpegPath } from './ffmpeg'
import { isCertificateCode, setAllowInvalidCertificates, setProxy, setRequestTimeout } from './http'
import { currentLocale, systemLocale, t } from './i18n'
import { logDir, logger } from './logger'
import { takeRecoveredFiles } from './recovery'
import { testBackground } from './testMode'
import { headerNames } from './redact'
import { getConnectionsPerDownload, getDefaultQuality, getLanguage, getMaxConcurrentDownloads, getProxyText, getSaveDir, getSegmentRetries, getSegmentTimeout, getStartImmediately, getTheme, settings } from './settings'
import { addDefaultOriginReferer, parseHeaders } from './tasks/headers'
import { startDownloadLive, stopRecording } from './tasks/live'
import { isMergeOutput, mergeNameClash, mergeTsFiles } from './tasks/merge'
import { EncryptionError, isVodPlaylist, loadPlaylist, PlaylistError, VariantMismatch, variantQuality } from './tasks/playlist'
import { pumpQueue } from './tasks/queue'
import { getTasks, removeTask, removeTasks, running, saveTasks } from './tasks/state'
import { defaultFileName, nameClash, taskDir, videoName } from './tasks/taskDir'
import { taskDetails } from './tasks/details'
import { applyConnectionsPerDownload, cancelDownload, deleteTaskFiles, forceStartDownload, isDownloadActive, pauseDownload, queueDownload, resumeDownload } from './tasks/vod'
import { applyUpdaterProxy, checkForUpdates, installUpdate, setUpdateSetting, skipVersion, updateState } from './updater'
import { copyText, playVideo, taskMenuTemplate } from './taskMenu'
import { formatTime } from './util'
import { applyTheme, createPlayerWindow, getMainWindow, sendToRenderer } from './windows'

type Handler<C extends InvokeChannel> = (
	event: IpcMainInvokeEvent,
	...args: InvokeArgs<C>
) => InvokeResult<C> | Promise<InvokeResult<C>>

const describe = (error: unknown): string => (error instanceof Error ? (error.stack ?? error.message) : String(error))

/** Registers a typed request handler. Failures are logged and passed back to the caller as a rejection. */
function handle<C extends InvokeChannel>(channel: C, handler: Handler<C>): void {
	ipcMain.handle(channel, async (event, ...args) => {
		try {
			return await handler(event, ...(args as InvokeArgs<C>))
		} catch (error) {
			logger.error(`[ipc ${channel}] ${describe(error)}`)
			throw error
		}
	})
}

/** Runs a background job; its failure is logged rather than left unhandled. */
function run(promise: Promise<void>): void {
	promise.catch((error: unknown) => logger.error(describe(error)))
}

function assertString(value: unknown, name: string): asserts value is string {
	if (typeof value !== 'string') throw new TypeError(`${name} must be a string`)
}

function assertBoolean(value: unknown, name: string): asserts value is boolean {
	if (typeof value !== 'boolean') throw new TypeError(`${name} must be a boolean`)
}

function assertObject<T extends object>(value: unknown, name: string): asserts value is T {
	if (typeof value !== 'object' || value === null) throw new TypeError(`${name} must be an object`)
}

/** Most batch entries one request may carry. */
function assertEntries(value: unknown): asserts value is SourceEntry[] {
	if (!Array.isArray(value) || value.length > BATCH_MAX_ENTRIES) throw new TypeError(`entries must be an array of at most ${BATCH_MAX_ENTRIES}`)
	for (const entry of value as unknown[]) {
		assertObject<SourceEntry>(entry, 'entry')
		if (!Number.isInteger(entry.line)) throw new TypeError('entry.line must be an integer')
		assertString(entry.url, 'entry.url')
		assertString(entry.fileName, 'entry.fileName')
	}
}

const isWindows = process.platform === 'win32'

/** Why a new task can't take this file name (rules, then the save folder), or null. Empty = the task id, always fine. */
function fileNameRefusal(fileName: string): Problem | null {
	if (!fileName) return null
	return fileNameProblem(fileName, isWindows) ?? nameClash(fileName)
}

function openDialog(options: OpenDialogOptions): Promise<OpenDialogReturnValue> {
	const window = getMainWindow()
	return window ? dialog.showOpenDialog(window, options) : dialog.showOpenDialog(options)
}

const isTsFile = (file: string): boolean => file.endsWith('.ts') || file.endsWith('.TS')

function listDir(dir: string): string[] {
	try {
		return fs.readdirSync(dir).map((file) => path.join(dir, file))
	} catch {
		return []
	}
}

/**
 * Opens a folder in Finder / Explorer (`shell.openPath`; it used `openExternal` with a plain path, which failed
 * and only its fallback, revealing the first file, worked: D23). A folder that's gone (deleted after merging)
 * opens its nearest parent that exists; something that isn't a folder is only revealed, never opened (so this
 * can't launch a program). Returns what was opened. Test instances don't open anything: Finder would take the
 * focus (see testMode.ts).
 */
async function showDirInExplorer(dir: string): Promise<string> {
	let target = path.resolve(dir)
	while (!fs.existsSync(target) && path.dirname(target) !== target) target = path.dirname(target)
	logger.info(`open folder: ${target}`)
	if (testBackground) return target
	// A file, or a folder macOS treats as a package (a task named "X.app": opening it launches it, D61): shown in Finder.
	if (!fs.statSync(target, { throwIfNoEntry: false })?.isDirectory() || /\.(app|bundle|framework|plugin|pkg|mpkg|prefPane|kext|xpc|appex)$/i.test(target)) {
		shell.showItemInFolder(target)
		return target
	}
	const error = await shell.openPath(target)
	if (error) logger.error(`open folder ${target}: ${error}`)
	return target
}

/** Why a playlist couldn't be used, as a reply for the New Download / Edit dialog (other errors are thrown). */
function playlistRefusal(error: unknown): TaskAddReply {
	if (error instanceof EncryptionError && (error.status.key === 'drmProtected' || error.status.key === 'encryptionUnsupported')) {
		return { code: -1, messageKey: error.status.key, params: error.status.params }
	}
	if (!(error instanceof PlaylistError)) throw error
	if (isCertificateCode(error.code)) return { code: -1, messageKey: 'certificateInvalid', params: { code: error.code ?? '' } }
	if (error.status) return { code: -1, messageKey: 'playlistRefused', params: { status: error.status } }
	return { code: -1, messageKey: error.code ? 'playlistUnreachable' : 'parseFailed', params: { code: error.code ?? '' } }
}

/** Stops a task and removes it; `deleteFiles` also deletes an on-demand task's files. */
async function deleteTask(task: VideoTask, deleteFiles: boolean): Promise<void> {
	// Stop first, so nothing writes into the folder once the record is gone.
	if (task.isLiving) stopRecording(task.id)
	else await cancelDownload(task.id)
	removeTask(task)
	if (deleteFiles && !task.isLiving) deleteTaskFiles(task)
}

/** Start: a paused on-demand task carries on; Retry: a failed one does. False if the task isn't in that state. */
function startTask(task: VideoTask, action: 'start' | 'retry'): boolean {
	return (action === 'start' ? canStart(task) : canRetry(task)) && resumeDownload(task)
}

/** Stop: an on-demand task waiting or downloading pauses (its segments stay); a live recording ends. */
function stopTask(task: VideoTask): boolean {
	if (!canStop(task)) return false
	if (!task.isLiving) return pauseDownload(task)
	return stopRecording(task.id)
}

/**
 * Start / Stop / Retry / Force Start for these tasks, where each applies (the selection bar, Start All / Stop All
 * and the task menu); returns the ids acted on.
 */
function actOn(ids: number[], action: BulkAction): number[] {
	const chosen = getTasks().filter((task) => ids.includes(task.id))
	const act = (task: VideoTask): boolean => {
		if (action === 'stop') return stopTask(task)
		if (action === 'force') return canForceStart(task) && forceStartDownload(task)
		return startTask(task, action)
	}
	return chosen.filter(act).map((task) => task.id)
}

function assertIds(ids: unknown): asserts ids is number[] {
	if (!Array.isArray(ids) || ids.length > 100_000 || !ids.every((id) => typeof id === 'number' && Number.isFinite(id))) throw new TypeError('ids must be a list of task ids')
}

function findTask(id: unknown): VideoTask | undefined {
	return getTasks().find((task) => task.id === Number(id))
}

function currentConfig(): ConfigDirReply {
	return {
		// The folder downloads really go to: the chosen one, else the Downloads folder (D22).
		config_save_dir: getSaveDir(),
		config_ffmpeg: resolveFfmpegPath(),
		config_proxy: getProxyText(),
		language: getLanguage(),
		locale: currentLocale(),
		systemLocale: systemLocale(),
		theme: getTheme(),
		defaultQuality: getDefaultQuality(),
		allowInvalidCertificates: settings.get('allowInvalidCertificates') === true,
		startImmediately: getStartImmediately(),
		maxConcurrentDownloads: getMaxConcurrentDownloads(),
		connectionsPerDownload: getConnectionsPerDownload(),
		segmentTimeout: getSegmentTimeout(),
		segmentRetries: getSegmentRetries()
	}
}

/**
 * Registers every request handler. `onLanguageChange` applies a new language
 * app-wide (menus, open windows) and returns the resulting locale.
 */
export function registerIpcHandlers(onLanguageChange: (language: LanguageSetting) => Locale): void {
	handle('tasks:list', () => getTasks())

	handle('tasks:add', async (_event, request): Promise<TaskAddReply> => {
		assertObject<TaskAddRequest>(request, 'request')
		assertString(request.url, 'url')
		assertString(request.fileName, 'fileName')
		assertString(request.myKeyIV, 'myKeyIV')
		// As tasks:edit does (D61: any truthy taskIsDelTs deleted segments, and other types were saved as they came).
		assertString(request.headers, 'headers')
		assertString(request.url_prefix, 'url_prefix')
		assertBoolean(request.taskIsDelTs, 'taskIsDelTs')
		const myKeyIV = normalizeCustomKey(request.myKeyIV)
		if (!isCustomKey(myKeyIV)) throw new TypeError('the custom key must be 32 or 64 hex digits')
		const fileName = normalizeFileName(request.fileName)
		const problem = fileNameRefusal(fileName)
		if (problem) return { code: -1, problem }
		const headers = parseHeaders(request.headers)
		// Header names only, never values (cookies, tokens) or the custom key (D21); the logger redacts the URL.
		logger.info(`add ${request.url.trim()} | headers: ${headerNames(headers)} | custom key: ${myKeyIV ? 'yes' : 'no'}`)
		addDefaultOriginReferer(request.url.trim(), headers)

		// The cookies these playlist requests collect also serve a live recording started from here.
		const jar = new CookieJar()
		let loaded: Awaited<ReturnType<typeof loadPlaylist>>
		try {
			loaded = await loadPlaylist(request.url.trim(), headers, { quality: getDefaultQuality(), jar })
		} catch (error) {
			return playlistRefusal(error)
		}
		const { url, manifest, masterUrl } = loaded
		const typed = request.url.trim()
		const input: DownloadInput = {
			url,
			...(masterUrl ? { masterUrl } : {}),
			// A redirect led elsewhere: the link as typed is kept for resuming once that address expires (D59).
			...(!masterUrl && typed !== url ? { sourceUrl: typed } : {}),
			// The variant is chosen here, so the download itself never sees the master playlist's attributes.
			...(loaded.variant ? { quality: variantQuality(loaded.variant) } : {}),
			...(loaded.audioUrl ? { audioUrl: loaded.audioUrl } : {}),
			headers,
			myKeyIV,
			fileName,
			taskIsDelTs: request.taskIsDelTs,
			url_prefix: request.url_prefix
		}

		const count = manifest.segments.length
		if (count > 0) {
			if (isVodPlaylist(manifest)) {
				const duration = manifest.segments.reduce((sum, segment) => sum + segment.duration, 0)
				const start = getStartImmediately()
				const startedNow = queueDownload(input, start)
				return { code: 0, messageKey: !start ? 'vodAdded' : startedNow ? 'vodReady' : 'vodQueued', params: { count, duration: formatTime(duration) } }
			}
			run(startDownloadLive(input, jar))
			return { code: 0, messageKey: 'liveReady' }
		}
		// A local master playlist: the dialog shows its qualities (absolute URIs), starting on the preferred one.
		if (loaded.variants?.length) return { code: 1, playlists: loaded.variants, preferred: loaded.preferred }
		return { code: -1, messageKey: 'parseFailed' }
	})

	// All or nothing: the window has checked the entries already; they are checked again here,
	// and against the save folder, and if any line has a problem no task is added.
	handle('tasks:add-batch', (_event, request) => {
		assertObject<TaskAddBatchRequest>(request, 'request')
		assertEntries(request.entries)
		logger.info(`add batch: ${request.entries.length} entries | headers: ${headerNames(parseHeaders(request.headers))}`)
		const { entries, problems } = checkEntries(request.entries, isWindows)
		for (const entry of entries) {
			if (!entry.fileName || problems.some((problem) => problem.line === entry.line)) continue
			const clash = nameClash(entry.fileName)
			if (clash) problems.push({ line: entry.line, ...clash })
		}
		if (problems.length || entries.length === 0) return { code: -1, problems: problems.sort((a, b) => (a.line ?? 0) - (b.line ?? 0)) }

		const headers = parseHeaders(request.headers)
		const start = getStartImmediately()
		// An entry without a name takes the date and time, never a name typed for a later entry (U19).
		const typed = new Set(entries.filter((entry) => entry.fileName).map((entry) => nameKey(taskDir(entry.fileName))))
		entries.forEach((entry) => {
			// Each entry gets its own copy, so Origin / Referer come from its own URL (bug D14).
			const own = { ...headers }
			addDefaultOriginReferer(entry.url, own)
			const fileName = entry.fileName || defaultFileName(Date.now(), typed)
			queueDownload({ url: entry.url, headers: own, myKeyIV: '', fileName, taskIsDelTs: request.taskIsDelTs === true, url_prefix: '' }, start)
		})
		return { code: 0, messageKey: start ? 'batchAdded' : 'batchAddedNotStarted', params: { count: entries.length } }
	})

	handle('tasks:delete', async (_event, id, deleteFiles) => {
		assertBoolean(deleteFiles, 'deleteFiles')
		const task = findTask(id)
		if (!task) return null
		await deleteTask(task, deleteFiles)
		return task
	})

	// The selection's Delete: every task in one go; returns the ids removed.
	handle('tasks:delete-many', async (_event, ids, deleteFiles) => {
		assertIds(ids)
		assertBoolean(deleteFiles, 'deleteFiles')
		const chosen = getTasks().filter((task) => ids.includes(task.id))
		for (const task of chosen) await deleteTask(task, deleteFiles)
		return chosen.map((task) => task.id)
	})

	handle('tasks:pause', (_event, id) => {
		const task = findTask(id)
		return task && !task.isLiving && stopTask(task) ? task : null
	})

	handle('tasks:resume', (_event, id) => {
		const task = findTask(id)
		if (!task) return null
		return startTask(task, canStart(task) ? 'start' : 'retry') ? task : null
	})

	handle('tasks:stop', (_event, id) => {
		const task = findTask(id)
		return task?.isLiving && stopTask(task) ? task : null
	})

	// The selection's Start / Stop / Retry / Force Start, and Start All / Stop All (every task's id): applied to the
	// tasks each suits, the rest are left alone. Returns the ids acted on. Resumed tasks go to the front of the queue
	// in list order (see enqueue).
	handle('tasks:act', (_event, ids, action) => {
		assertIds(ids)
		if (action !== 'start' && action !== 'stop' && action !== 'retry' && action !== 'force') throw new TypeError('action must be start, stop, retry or force')
		return actOn(ids, action)
	})

	// ⌘C in the list: the selected tasks' links, one per line (one task: what the menu's Copy Link copies).
	handle('tasks:copy-links', (_event, ids) => {
		assertIds(ids)
		const links = getTasks()
			.filter((task) => ids.includes(task.id))
			.map(taskLink)
		if (links.length) copyText(links.join('\n'))
	})

	handle('tasks:context-menu', (event, ids) => {
		assertIds(ids)
		const chosen = getTasks().filter((task) => ids.includes(task.id))
		if (!chosen.length) return
		const menu = Menu.buildFromTemplate(
			taskMenuTemplate(chosen, {
				act: (action) => void actOn(ids, action),
				openFolder: (dir) => void showDirInExplorer(dir),
				edit: (id) => sendToRenderer('task-menu', 'edit', [id]),
				delete: (chosenIds) => sendToRenderer('task-menu', 'delete', chosenIds)
			})
		)
		// A test instance keeps the menu for the test to read and click: a native menu would appear on the screen.
		if (testBackground) {
			;(globalThis as { __m3u8plusTaskMenu?: Menu }).__m3u8plusTaskMenu = menu
			return
		}
		menu.popup({ window: BrowserWindow.fromWebContents(event.sender) ?? undefined })
	})

	handle('tasks:play', (_event, id) => {
		if (typeof id !== 'number') throw new TypeError('id must be a task id')
		const task = getTasks().find((item) => item.id === id)
		if (!task?.videopath || !fs.existsSync(task.videopath)) return false
		playVideo(task.videopath)
		return true
	})

	// Edit a stopped download: usually a new link for the same video (the old one expired), so the segments it
	// has are kept and Start / Retry fetches the rest from there. The new source must be the same video (same
	// segment count and length; a master playlist gives the variant of the same resolution), or nothing changes.
	handle('tasks:edit', async (_event, request): Promise<TaskAddReply> => {
		assertObject<TaskEditRequest>(request, 'request')
		assertString(request.url, 'url')
		assertString(request.headers, 'headers')
		assertString(request.fileName, 'fileName')
		assertString(request.myKeyIV, 'myKeyIV')
		assertString(request.url_prefix, 'url_prefix')
		const task = findTask(request.id)
		if (!task) return { code: -1, messageKey: 'editGone' }
		if (!canEdit(task) || isDownloadActive(task.id)) return { code: -1, messageKey: 'editRunning' }
		const myKeyIV = normalizeCustomKey(request.myKeyIV)
		if (!isCustomKey(myKeyIV)) throw new TypeError('the custom key must be 32 or 64 hex digits')
		const fileName = normalizeFileName(request.fileName) || task.taskName
		// Renamed where it is: in the task's own save folder, not the one Settings has now (D36).
		const parent = path.dirname(task.dir)
		const newDir = fileName === task.taskName ? task.dir : path.join(parent, fileName)
		if (newDir !== task.dir) {
			// Only the case (or the Unicode form) changes: the same folder on a case-insensitive disk, which the task
			// itself holds, so it isn't a clash (D53: nameClash found the task's own folder and refused).
			const sameFolder = nameKey(newDir) === nameKey(task.dir)
			const problem = fileNameProblem(fileName, isWindows) ?? (sameFolder ? null : nameClash(fileName, parent))
			if (problem) return { code: -1, problem }
		}
		const url = request.url.trim()
		const headers = parseHeaders(request.headers)
		logger.info(`edit ${task.id}: ${url} | headers: ${headerNames(headers)} | custom key: ${myKeyIV ? 'yes' : 'no'}`)
		addDefaultOriginReferer(url, headers)

		let loaded: Awaited<ReturnType<typeof loadPlaylist>>
		try {
			loaded = await loadPlaylist(url, headers, { quality: getDefaultQuality(), jar: new CookieJar(), requireMatch: true, ...(task.quality ? { match: task.quality } : {}) })
		} catch (error) {
			// Only the quality it started with: another one's segments would mix with those on disk; to change quality,
			// the user deletes the download and adds the link again (D43, owner).
			if (error instanceof VariantMismatch) {
				const q = error.quality
				const quality = q?.width && q.height ? `${q.width}×${q.height}` : q?.bandwidth ? `${(q.bandwidth / 1_000_000).toFixed(1)} Mbps` : ''
				return quality ? { code: -1, messageKey: 'editOtherQuality', params: { quality } } : { code: -1, messageKey: 'editNotFromMaster' }
			}
			return playlistRefusal(error)
		}
		if (!loaded.manifest.segments.length && loaded.variants?.length) return { code: 1, playlists: loaded.variants, preferred: loaded.preferred }
		const { manifest } = loaded
		const count = manifest.segments.length
		const duration = Math.round(manifest.segments.reduce((sum, segment) => sum + (Number.isFinite(segment.duration) ? segment.duration : 0), 0))
		const countDiffers = task.segment_total > 0 && count !== task.segment_total
		const lengthDiffers = task.duration !== undefined && task.duration > 0 && Math.abs(duration - task.duration) > 2
		if (!isVodPlaylist(manifest) || count === 0 || countDiffers || lengthDiffers) {
			return {
				code: -1,
				messageKey: 'editMismatch',
				params: { now: count, nowDuration: formatTime(duration), was: task.segment_total || '?', wasDuration: task.duration ? formatTime(task.duration) : '?' }
			}
		}
		// Still stopped? The checks above took a moment.
		if (!canEdit(task) || isDownloadActive(task.id)) return { code: -1, messageKey: 'editRunning' }

		if (newDir !== task.dir) {
			const oldVideo = `${videoName(task.dir)}.mp4`
			if (fs.existsSync(task.dir)) fs.renameSync(task.dir, newDir)
			// A merge cut short leaves a partial video named after the folder: it follows the new name.
			const partial = path.join(newDir, oldVideo)
			if (fs.existsSync(partial)) fs.renameSync(partial, path.join(newDir, `${videoName(newDir)}.mp4`))
			task.dir = newDir
			task.taskName = fileName
		}
		task.url = loaded.url
		if (!loaded.masterUrl && url !== loaded.url) task.sourceUrl = url
		else delete task.sourceUrl
		if (loaded.masterUrl) task.masterUrl = loaded.masterUrl
		else delete task.masterUrl
		if (loaded.variant) task.quality = variantQuality(loaded.variant)
		if (loaded.audioUrl) task.audioUrl = loaded.audioUrl
		else delete task.audioUrl
		task.headers = headers
		task.myKeyIV = myKeyIV
		task.url_prefix = request.url_prefix
		task.segment_total = count
		task.duration = duration
		saveTasks()
		sendToRenderer('task-notify-update', task)
		return { code: 0, messageKey: 'editSaved' }
	})

	handle('tasks:details', (_event, id) => {
		const task = findTask(id)
		return task ? taskDetails(task) : null
	})

	// Only tasks that finished with their video. Anything still recording, downloading or queued is
	// left alone whatever its status says, so nothing keeps running after its row is gone. Files stay.
	handle('tasks:clear-finished', () =>
		removeTasks((task) => isClearable(task) && !running.get(task.id) && !isDownloadActive(task.id)).map((task) => task.id)
	)

	handle('config:get', () => currentConfig())

	handle('update:get', () => updateState())
	handle('update:check', () => checkForUpdates('manual'))
	handle('update:install', () => installUpdate())
	handle('update:skip', (_event, version) => {
		assertString(version, 'version')
		if (version.length > 64) throw new TypeError('version is too long')
		return skipVersion(version)
	})
	handle('config:set-update-auto-check', (_event, on) => {
		assertBoolean(on, 'on')
		return setUpdateSetting('updateAutoCheck', on)
	})
	handle('config:set-update-auto-install', (_event, on) => {
		assertBoolean(on, 'on')
		return setUpdateSetting('updateAutoInstall', on)
	})
	handle('config:set-update-beta', (_event, on) => {
		assertBoolean(on, 'on')
		return setUpdateSetting('updateBeta', on)
	})

	// Saved as it will be used ("host:port" gets http://); text that can't be a proxy is never saved (D34).
	handle('config:set-proxy', (_event, proxy) => {
		assertString(proxy, 'proxy')
		const normalized = normalizeProxy(proxy)
		if (normalized === null) return null
		settings.set('config_proxy', normalized)
		setProxy(normalized)
		applyUpdaterProxy(normalized)
		return normalized
	})

	handle('config:set-start-immediately', (_event, start) => {
		assertBoolean(start, 'start')
		settings.set('startImmediately', start)
		return start
	})

	handle('config:set-allow-invalid-certificates', (_event, allow) => {
		assertBoolean(allow, 'allow')
		settings.set('allowInvalidCertificates', allow)
		setAllowInvalidCertificates(allow)
		return allow
	})

	handle('config:set-quality', (_event, quality) => {
		if (!isQuality(quality)) throw new TypeError(`unknown quality: ${String(quality)}`)
		settings.set('defaultQuality', quality)
		return quality
	})

	handle('config:set-theme', (_event, theme) => {
		if (!isTheme(theme)) throw new TypeError(`unknown theme: ${String(theme)}`)
		settings.set('theme', theme)
		applyTheme(theme)
		return theme
	})

	handle('config:set-max-downloads', (_event, count) => {
		if (!isConcurrentDownloads(count)) throw new TypeError(`invalid number of simultaneous downloads: ${String(count)}`)
		settings.set('maxConcurrentDownloads', count)
		// More slots may have opened; fewer slots stop nothing, new tasks just wait longer.
		pumpQueue()
		return count
	})

	handle('config:set-connections', (_event, count) => {
		if (!isConnectionsPerDownload(count)) throw new TypeError(`invalid connections per download: ${String(count)}`)
		settings.set('connectionsPerDownload', count)
		applyConnectionsPerDownload()
		return count
	})

	handle('config:set-segment-timeout', (_event, seconds) => {
		if (!isSegmentTimeout(seconds)) throw new TypeError(`invalid segment timeout: ${String(seconds)}`)
		settings.set('segmentTimeout', seconds)
		setRequestTimeout(seconds)
		return seconds
	})

	handle('config:set-segment-retries', (_event, count) => {
		if (!isSegmentRetries(count)) throw new TypeError(`invalid retries per segment: ${String(count)}`)
		settings.set('segmentRetries', count)
		return count
	})

	handle('config:set-language', (_event, language) => {
		if (!isLanguageSetting(language)) throw new TypeError(`unknown language: ${String(language)}`)
		settings.set('language', language)
		const locale = onLanguageChange(language)
		return { language, locale }
	})

	handle('dialog:choose-save-dir', async () => {
		const saveDir = getSaveDir()
		logger.debug(`choose save dir, current: ${saveDir}`)
		const result = await openDialog({
			title: t('native.dialog.chooseSaveDir'),
			defaultPath: saveDir,
			properties: ['openDirectory', 'createDirectory']
		})
		if (result.canceled || result.filePaths.length !== 1) return null
		logger.debug(`save dir chosen: ${result.filePaths[0]}`)
		settings.set('SaveVideoDir', result.filePaths[0])
		return currentConfig()
	})

	handle('dialog:choose-m3u8', async () => {
		const result = await openDialog({ title: t('native.dialog.chooseM3u8'), properties: ['openFile'] })
		return !result.canceled && result.filePaths.length === 1 ? fileUrlFromPath(result.filePaths[0]) : null
	})

	handle('dialog:choose-ts', async () => {
		const result = await openDialog({
			title: t('native.dialog.chooseTs'),
			properties: ['openFile', 'multiSelections'],
			filters: [
				{ name: t('native.dialog.tsFilter'), extensions: ['ts'] },
				{ name: t('native.dialog.allFiles'), extensions: ['*'] }
			]
		})
		if (result.canceled || !result.filePaths.length) return null
		if (result.filePaths.length === 1) {
			// A single selected folder (possible on some platforms) means "the files inside it".
			const files = listDir(result.filePaths[0])
			if (files.length) {
				const tsFiles = files.filter(isTsFile)
				return tsFiles.length ? tsFiles : files
			}
		}
		const tsFiles = result.filePaths.filter(isTsFile)
		return tsFiles.length ? tsFiles : result.filePaths
	})

	handle('fs:list-ts', (_event, dir) => {
		assertString(dir, 'dir')
		return listDir(dir).filter(isTsFile)
	})

	// Everything checked (D46: only that ts_files was a list; the name went into a path as it came, so "a/b" nested
	// folders and "../x" wrote outside the save folder). A name that can't be used comes back as a problem.
	handle('merge:start', (_event, request) => {
		assertObject<MergeTsRequest>(request, 'request')
		if (!Array.isArray(request.ts_files) || request.ts_files.length === 0) throw new TypeError('ts_files must be a non-empty array')
		for (const file of request.ts_files) assertString(file, 'ts_files[]')
		if (request.mergeType !== 'speed' && request.mergeType !== 'transcoding') throw new TypeError('mergeType must be speed or transcoding')
		assertString(request.name, 'name')
		const name = normalizeFileName(request.name)
		const problem = name ? (fileNameProblem(name, isWindows) ?? mergeNameClash(name)) : null
		if (problem) return { problem }
		run(mergeTsFiles({ ts_files: request.ts_files, mergeType: request.mergeType, name }))
		return {}
	})

	handle('shell:open-dir', (_event, dir) => {
		assertString(dir, 'dir')
		return showDirInExplorer(dir)
	})

	handle('shell:open-log-dir', () => showDirInExplorer(logDir))
	handle('app:recovered-files', () => takeRecoveredFiles())

	// Only videos the app made (a finished download's, a merge's): the player's media scheme serves the file it's given,
	// so any path would have been readable through it (D61).
	handle('player:open', (_event, videoPath) => {
		assertString(videoPath, 'videoPath')
		if (!getTasks().some((task) => task.videopath === videoPath) && !isMergeOutput(videoPath)) throw new TypeError('not a video the app made')
		createPlayerWindow(videoPath)
	})
}
