import type { Quality } from './quality'
import type { LanguageSetting, Locale } from './i18n'
import type { BulkAction, ConfigDirReply, LanguageReply, MergeTsRequest, MergeTsStatus, Problem, RecoveredFile, TaskAddBatchReply, TaskAddBatchRequest, TaskAddReply, TaskAddRequest, TaskDetails, TaskEditRequest, Theme, UpdateState, UpdateTrigger, VideoTask } from './types'

/**
 * Request/response calls from the UI to the main process (ipcRenderer.invoke ->
 * ipcMain.handle). Each entry is [arguments, result].
 */
export interface InvokeChannels {
	'tasks:list': [[], VideoTask[]]
	'tasks:add': [[request: TaskAddRequest], TaskAddReply]
	'tasks:add-batch': [[request: TaskAddBatchRequest], TaskAddBatchReply]
	/**
	 * Removes a task after stopping its download (or recording). With `deleteFiles`, an on-demand task's
	 * segments and temporary files are deleted too. Returns the removed task, or null when the id is unknown.
	 */
	'tasks:delete': [[id: number, deleteFiles: boolean], VideoTask | null]
	/** Pauses an on-demand task (waiting or running); returns the task, or null when it can't be paused. */
	'tasks:pause': [[id: number], VideoTask | null]
	/** Resumes a paused on-demand task or retries a failed one; returns the task, or null when it can't. */
	'tasks:resume': [[id: number], VideoTask | null]
	/** Stops a live recording (it can't be resumed); returns the task, or null when it isn't recording. */
	'tasks:stop': [[id: number], VideoTask | null]
	/** Removes the finished tasks from the list (files stay); returns their ids. */
	'tasks:clear-finished': [[], number[]]
	/** The selection's Delete: stops and removes these tasks; returns the ids removed. */
	'tasks:delete-many': [[ids: number[], deleteFiles: boolean], number[]]
	/** The selection's Start / Stop / Retry, applied to the tasks it suits; returns the ids acted on. */
	'tasks:act': [[ids: number[], action: BulkAction], number[]]
	/** Edits a stopped download (same video: segment count and length must match); code 1 = pick a quality. */
	'tasks:edit': [[request: TaskEditRequest], TaskAddReply]
	/** The details panel's changing values for one task, or null if it's gone. */
	'tasks:details': [[id: number], TaskDetails | null]
	/** Right-click on the download list: shows the task menu for these tasks (the selection, in list order). */
	'tasks:context-menu': [[ids: number[]], void]
	/** ⌘C in the list: the tasks' links onto the clipboard, one per line. */
	'tasks:copy-links': [[ids: number[]], void]
	/** Plays a finished task's video with the system's default player; false if it has none. */
	'tasks:play': [[id: number], boolean]
	'config:get': [[], ConfigDirReply]
	'config:set-proxy': [[proxy: string], string | null]
	'config:set-allow-invalid-certificates': [[allow: boolean], boolean]
	'config:set-start-immediately': [[start: boolean], boolean]
	/** Saves the language choice, applies it everywhere (also broadcast as locale-changed). */
	'config:set-language': [[language: LanguageSetting], LanguageReply]
	/** Saves the number of simultaneous downloads (CONCURRENT_DOWNLOADS range) and starts waiting tasks if slots opened. */
	/** Saves the theme and applies it to every window and the native UI (also broadcast as theme-changed). */
	'config:set-quality': [[quality: Quality], Quality]
	'config:set-theme': [[theme: Theme], Theme]
	'config:set-max-downloads': [[count: number], number]
	/** Saves the connections per download (CONNECTIONS_PER_DOWNLOAD range); running downloads switch to it at once. */
	'config:set-connections': [[count: number], number]
	/** Saves the segment timeout in seconds (SEGMENT_TIMEOUT range); applies to requests started from now on. */
	'config:set-segment-timeout': [[seconds: number], number]
	/** Saves the retries per segment (SEGMENT_RETRIES range); running downloads use it for their next failure. */
	'config:set-segment-retries': [[count: number], number]
	/** Folder picker for the save folder; returns the new config, or null when cancelled. */
	'dialog:choose-save-dir': [[], ConfigDirReply | null]
	/** File picker for a local .m3u8; returns a file:/// URL, or null when cancelled. */
	'dialog:choose-m3u8': [[], string | null]
	/** File picker for .ts files to merge; returns the chosen files, or null when cancelled. */
	'dialog:choose-ts': [[], string[] | null]
	/** Full paths of the .ts files in a folder (for a folder dropped on the merge tab). */
	'fs:list-ts': [[dir: string], string[]]
	/** Starts a merge; a name that can't be used comes back as a problem, and nothing starts. */
	'merge:start': [[request: MergeTsRequest], { problem?: Problem }]
	/** Opens the folder (or its nearest existing parent) in Finder / Explorer; returns what was opened. */
	'shell:open-dir': [[dir: string], string]
	'shell:open-log-dir': [[], string]
	/** Saved files that were damaged at launch and set aside; each is returned once. */
	'app:recovered-files': [[], RecoveredFile[]]
	'player:open': [[videoPath: string], void]
	/** Settings → Software Update and where it stands. */
	'update:get': [[], UpdateState]
	/** Check Now: checks for an update; the outcome comes as update-state (trigger manual). */
	'update:check': [[], void]
	/** Install and Restart: downloads the update offered, if it isn't yet, then restarts into it. */
	'update:install': [[], void]
	/** Skip This Version: automatic checks stop offering this version. */
	'update:skip': [[version: string], UpdateState]
	'config:set-update-auto-check': [[on: boolean], UpdateState]
	'config:set-update-auto-install': [[on: boolean], UpdateState]
	'config:set-update-beta': [[on: boolean], UpdateState]
}

/** Push messages from the main process to the UI, with their arguments. */
export interface EventChannels {
	'task-notify-create': [task: VideoTask]
	'task-notify-update': [task: VideoTask]
	'task-notify-end': [task: VideoTask]
	'start-merge-ts-status': [status: MergeTsStatus]
	/** Sent to every window when the language changes. */
	'locale-changed': [locale: Locale]
	/** App menu → Settings…: the main window switches to its Settings tab. */
	'show-settings': []
	/** App menu → File → New Download… (⌘N): the main window opens New Download on its Downloads tab. */
	'show-new-download': []
	/** Sent to every window when the theme changes. */
	'theme-changed': [theme: Theme]
	/** Software Update changed: a check started or ended, a download progressed, a setting changed. */
	'update-state': [state: UpdateState, trigger: UpdateTrigger]
	/** The task menu's Edit… or Delete…: the window opens that dialog for these tasks. */
	'task-menu': [action: 'edit' | 'delete', ids: number[]]
}

export type InvokeChannel = keyof InvokeChannels
export type InvokeArgs<C extends InvokeChannel> = InvokeChannels[C][0]
export type InvokeResult<C extends InvokeChannel> = InvokeChannels[C][1]
export type EventChannel = keyof EventChannels

/** Runtime allowlists, checked by the preload script. */
export const INVOKE_CHANNELS: readonly InvokeChannel[] = [
	'tasks:list',
	'tasks:add',
	'tasks:add-batch',
	'tasks:delete',
	'tasks:pause',
	'tasks:resume',
	'tasks:stop',
	'tasks:clear-finished',
	'tasks:delete-many',
	'tasks:act',
	'tasks:details',
	'tasks:edit',
	'tasks:context-menu',
	'tasks:copy-links',
	'tasks:play',
	'config:get',
	'config:set-proxy',
	'config:set-allow-invalid-certificates',
	'config:set-start-immediately',
	'config:set-language',
	'config:set-quality',
	'config:set-theme',
	'config:set-max-downloads',
	'config:set-connections',
	'config:set-segment-timeout',
	'config:set-segment-retries',
	'dialog:choose-save-dir',
	'dialog:choose-m3u8',
	'dialog:choose-ts',
	'fs:list-ts',
	'merge:start',
	'shell:open-dir',
	'shell:open-log-dir',
	'app:recovered-files',
	'player:open',
	'update:get',
	'update:check',
	'update:install',
	'update:skip',
	'config:set-update-auto-check',
	'config:set-update-auto-install',
	'config:set-update-beta'
]
export const EVENT_CHANNELS: readonly EventChannel[] = [
	'task-notify-create',
	'task-notify-update',
	'task-notify-end',
	'start-merge-ts-status',
	'locale-changed',
	'show-settings',
	'show-new-download',
	'theme-changed',
	'update-state',
	'task-menu'
]

/** What the preload script exposes to the UI as `window.api`. */
export interface PreloadApi {
	invoke<C extends InvokeChannel>(channel: C, ...args: InvokeArgs<C>): Promise<InvokeResult<C>>
	/** Subscribes to a push message; returns an unsubscribe function. */
	on<C extends EventChannel>(channel: C, listener: (...args: EventChannels[C]) => void): () => void
	/** Local path of a dragged-and-dropped File ('' when it has none). */
	getPathForFile(file: File): string
}

/** Custom URL scheme the player uses to stream local video files. */
export const MEDIA_SCHEME = 'm3u8plus-media'
