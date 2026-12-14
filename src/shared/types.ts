// Data shapes shared by the main process and the UI.
// Field names (snake_case, ...) are kept from the original app because tasks
// are persisted in config_videos.json with these names.
//
// Nothing here carries display text: statuses and messages are keys (with
// parameters) that the UI translates with src/locale/*.json.

import type { LanguageSetting, Locale } from './i18n'

/** Keys under task.status in the locale files. */
export type TaskStatusKey =
	| 'initializing'
	| 'downloading'
	| 'mergeStarting'
	| 'merging'
	| 'done'
	| 'doneNoFfmpeg'
	| 'segmentFailed'
	| 'linkInvalid'
	| 'mergeFailed'
	| 'liveRecording'
	| 'liveFailed'
	/** Waiting in the download queue. */
	| 'queued'
	/** A segment kept failing: {segment} (1-based) after {attempts} attempts. Retry continues the download. */
	| 'segmentFailedAt'
	/** Paused before its playlist was loaded (no progress to show). */
	| 'paused'
	/** Paused with {done, total} segments complete on disk; Resume fetches the rest. */
	| 'pausedAt'
	/** A live recording that was running when the app quit or crashed. */
	| 'liveInterrupted'
	/** A status saved as plain text by an earlier version; shown as-is (params.text). */
	| 'legacyText'

export type MessageParams = Record<string, string | number>

export interface TaskStatus {
	key: TaskStatusKey
	params?: MessageParams
}

/** A download task as stored in config_videos.json and shown in the task list. */
export interface VideoTask {
	id: number
	url: string
	url_prefix?: string
	dir: string
	segment_total: number
	segment_downloaded: number
	/** Creation time, "yyyy-mm-dd HH:MM:ss". */
	time: string
	status: TaskStatus
	isLiving: boolean
	headers: Record<string, string>
	taskName: string
	myKeyIV: string
	taskIsDelTs?: boolean
	success?: boolean
	videopath: string
}

/** What starts a new download. */
export interface DownloadInput {
	url: string
	url_prefix?: string
	headers: Record<string, string>
	taskName: string
	myKeyIV: string
	taskIsDelTs?: boolean
}

export interface TaskAddRequest {
	url: string
	/** Raw "Name: value" lines typed by the user. */
	headers: string
	myKeyIV: string
	taskName: string
	taskIsDelTs: boolean
	url_prefix: string
}

export interface TaskAddMultiRequest {
	/** One URL per line, optionally "url----task name". */
	m3u8_urls: string
	headers: string
	taskIsDelTs: boolean
	myKeyIV: string
	taskName: string
}

/** A variant stream offered by a master playlist. */
export interface PlaylistVariant {
	uri: string
	attributes: Record<string, unknown>
}

/** Keys under addTask in the locale files. */
export type AddTaskMessageKey = 'vodReady' | 'vodQueued' | 'liveReady' | 'parseFailed' | 'batchAdded'

export interface TaskAddReply {
	/** -1 failed, 0 started, 1 master playlist: pick one of `playlists`. */
	code: number
	/** Absent for code 1. */
	messageKey?: AddTaskMessageKey
	params?: MessageParams
	playlists?: PlaylistVariant[]
}

export interface ConfigDirReply {
	config_save_dir: string
	config_ffmpeg: string
	config_proxy?: string
	/** The user's choice in Settings. */
	language: LanguageSetting
	/** The language actually in use (resolves "system"). */
	locale: Locale
	/** What "system" resolves to on this machine. */
	systemLocale: Locale
	/** Light or dark theme. */
	theme: Theme
	/** How many on-demand downloads run at the same time. */
	maxConcurrentDownloads: number
	/** How many segments each on-demand download fetches at the same time. */
	connectionsPerDownload: number
	/** Seconds without any data after which a request is abandoned (and the segment retried). */
	segmentTimeout: number
	/** How many times a failing segment is retried before the download stops as failed. */
	segmentRetries: number
}

interface IntRange {
	min: number
	max: number
	default: number
}

const inRange =
	(range: IntRange) =>
	(value: unknown): value is number =>
		Number.isInteger(value) && (value as number) >= range.min && (value as number) <= range.max

/** The app's colour themes (Settings → Theme); there is no "follow the system" option. */
export const THEMES = ['light', 'dark'] as const
export type Theme = (typeof THEMES)[number]
export const isTheme = (value: unknown): value is Theme => THEMES.includes(value as Theme)

/** Range of the "Simultaneous Downloads" setting. */
export const CONCURRENT_DOWNLOADS = { min: 1, max: 10, default: 1 } as const
export const isConcurrentDownloads = inRange(CONCURRENT_DOWNLOADS)

/** Range of the "Connections per Download" setting; the default is the value the app always used. */
export const CONNECTIONS_PER_DOWNLOAD = { min: 1, max: 32, default: 10 } as const
export const isConnectionsPerDownload = inRange(CONNECTIONS_PER_DOWNLOAD)

/** Range of the "Segment Timeout" setting, in seconds (no data for this long = the attempt failed). */
export const SEGMENT_TIMEOUT = { min: 5, max: 300, default: 30 } as const
export const isSegmentTimeout = inRange(SEGMENT_TIMEOUT)

/** Range of the "Retries per Segment" setting (0 = one attempt only). */
export const SEGMENT_RETRIES = { min: 0, max: 50, default: 10 } as const
export const isSegmentRetries = inRange(SEGMENT_RETRIES)

export interface LanguageReply {
	language: LanguageSetting
	locale: Locale
}

export interface MergeTsRequest {
	ts_files: string[]
	mergeType: 'speed' | 'transcoding'
	name: string
}

/**
 * Merge-tab progress. `stage` picks the text (merge.stage.* in the locale files):
 * starting, merging (with `progress`), progress (raw ffmpeg stats in `detail`),
 * success, noFfmpeg, failed (error text in `detail`).
 */
export type MergeStage = 'starting' | 'merging' | 'progress' | 'success' | 'noFfmpeg' | 'failed'

export interface MergeTsStatus {
	/** -2 ffmpeg error, -1 no ffmpeg, 0 in progress, 1 done. */
	code: number
	/** 0-100, or -1 when only the detail changed. */
	progress: number
	stage: MergeStage
	detail?: string
	dir?: string
	path?: string
}
