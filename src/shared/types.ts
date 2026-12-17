// Data shapes shared by the main process and the UI.
// Field names (snake_case, ...) are kept from the original app because tasks
// are persisted in config_videos.json with these names.
//
// Nothing here carries display text: statuses and messages are keys (with
// parameters) that the UI translates with src/locale/*.json.

import type { Quality } from './quality'
import type { LanguageSetting, Locale } from './i18n'

/** Keys under task.status in the locale files. */
export type TaskStatusKey =
	| 'notStarted'
	| 'initializing'
	| 'downloading'
	| 'mergeStarting'
	| 'merging'
	| 'done'
	| 'doneNoFfmpeg'
	| 'segmentFailed'
	| 'linkInvalid'
	/** The server refused the playlist: params.status is the HTTP status. */
	| 'linkRefused'
	/** The key isn't an AES-128 key (wrong size): no segment can be decrypted. */
	| 'keyInvalid'
	/** DRM (params.system: FairPlay, Widevine, PlayReady…): can't be downloaded. */
	| 'drmProtected'
	/** An encryption method other than AES-128 (params.method, e.g. SAMPLE-AES). */
	| 'encryptionUnsupported'
	/** An HTTPS certificate was refused (params.code, e.g. DEPTH_ZERO_SELF_SIGNED_CERT). */
	| 'certificateInvalid'
	| 'mergeFailed'
	/** The task's folder couldn't be made or written (params.code: EACCES, ENOSPC…): Retry once it can (D37). */
	| 'writeFailed'
	/** A live recording's ffmpeg stopped (a full disk, a stream it can't copy): the recording ended there (D40). */
	| 'recordingFailed'
	/** fMP4 init sections that differ: no one video can be made of them (D58). */
	| 'formatChanges'
	/** A live recording that ended where the stream changed format; its video has what came before (D58). */
	| 'liveFormatChanged'
	| 'liveRecording'
	| 'liveFailed'
	/** Waiting in the download queue. */
	| 'queued'
	/** A segment kept failing: {segment} (1-based) after {attempts} attempts. Retry continues the download. */
	| 'segmentFailedAt'
	| 'initFailed'
	| 'rateLimited'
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
	/**
	 * The file name (without ".mp4"): the task folder and its video are named after it. Older
	 * records hold the name as typed; their folder (`dir`) has it with characters stripped.
	 */
	taskName: string
	myKeyIV: string
	taskIsDelTs?: boolean
	success?: boolean
	videopath: string
	/**
	 * The master playlist `url` (a variant of it) was chosen from. A resumed download fetches it
	 * again for its cookies, then continues with the same variant.
	 */
	masterUrl?: string
	/**
	 * The link as typed, when a redirect led elsewhere (often a signed address that expires): a resumed download falls
	 * back to it when the stored address is refused, and Copy Link copies it (D59).
	 */
	sourceUrl?: string
	/** The variant's audio track when it's in a playlist of its own (EXT-X-MEDIA TYPE=AUDIO; D28): downloaded too. */
	audioUrl?: string
	// Shown in the details panel; records saved before these existed show "—".
	/** When the video was finished ("yyyy-mm-dd HH:MM:ss"). */
	completedAt?: string
	/** Seconds spent downloading or recording, over every finished run. */
	activeSeconds?: number
	/** The chosen variant of a master playlist. */
	quality?: { width?: number; height?: number; bandwidth?: number }
	/** Length in seconds: the playlist's (on-demand) or recorded so far (live). */
	duration?: number
	/** Whether the playlist's segments are encrypted (AES-128). */
	encrypted?: boolean
	/** Segment retries over every run. */
	retries?: number
	/** Size of the finished video, or bytes received so far (live). */
	bytes?: number
}

/** What the details panel shows that changes while a task runs (tasks:details). */
export interface TaskDetails {
	/** One letter per segment: d done, r being downloaded, f failed, - not yet. Empty while unknown and for live recordings. */
	segments: string
	/** Bytes downloaded so far (segments on disk, the finished video, or received by a live recording). */
	bytes: number
	/** Seconds spent downloading or recording, the run in progress included. */
	activeSeconds: number
	/** Segment requests in flight and the limit, while downloading. */
	connections?: { active: number; max: number }
	/** Whether the task's video file and its folder are where the record says (moved or deleted otherwise; U10). */
	videoExists: boolean
	folderExists: boolean
}

/** What the bulk buttons do to the selected tasks (tasks:act). */
export type BulkAction = 'start' | 'stop' | 'retry' | 'force'

/** What starts a new download. */
export interface DownloadInput {
	url: string
	url_prefix?: string
	headers: Record<string, string>
	/** Checked file name; empty = the task id. */
	fileName: string
	/** The master playlist `url` was chosen from, if any. */
	masterUrl?: string
	/** The link as typed, when a redirect led to `url` (D59). */
	sourceUrl?: string
	/** The chosen variant's resolution and bandwidth, if `url` was chosen from a master playlist. */
	quality?: VideoTask['quality']
	/** The chosen variant's separate audio track (D28). */
	audioUrl?: string
	myKeyIV: string
	taskIsDelTs?: boolean
}

export interface TaskAddRequest {
	url: string
	/** Raw "Name: value" lines typed by the user. */
	headers: string
	myKeyIV: string
	/** Optional file name (without ".mp4"); checked by the main process too. */
	fileName: string
	taskIsDelTs: boolean
	url_prefix: string
}

/** One batch source: a line of the Sources box or a row of an imported CSV file. */
export interface SourceEntry {
	/** Line (or CSV row) it came from, for messages. */
	line: number
	url: string
	/** Empty = the task id. */
	fileName: string
}

export interface TaskAddBatchRequest {
	entries: SourceEntry[]
	/** Raw "Name: value" lines, applied to every entry (each gets its own Origin / Referer). */
	headers: string
	taskIsDelTs: boolean
}

/** Keys under "problems" in the locale files: why a source or a file name can't be used. */
export type ProblemKey =
	// CSV syntax
	| 'unclosedQuote'
	| 'textAfterQuote'
	| 'quoteInField'
	| 'tooManyFields'
	// a source
	| 'missingUrl'
	| 'invalidUrl'
	| 'nameLooksLikeUrl'
	| 'duplicateName'
	// a file name
	| 'badChar'
	| 'controlChar'
	| 'leadingDot'
	| 'trailingDot'
	| 'reservedName'
	| 'tooLong'
	| 'fileExists'
	| 'folderExists'
	// an imported file
	| 'noUrlColumn'
	| 'noRows'
	| 'notUtf8'
	| 'fileTooLarge'
	/** More lines than one batch takes (params.max) (D52). */
	| 'tooManyLines'

export interface Problem {
	/** Line (or CSV row) it concerns; absent for the whole file. */
	line?: number
	key: ProblemKey
	params?: MessageParams
}

/** A variant stream offered by a master playlist. */
export interface PlaylistVariant {
	uri: string
	attributes: Record<string, unknown>
}

/** Keys under addTask in the locale files. */
export type AddTaskMessageKey = 'vodReady' | 'vodQueued' | 'vodAdded' | 'editSaved' | 'editMismatch' | 'editOtherQuality' | 'editNotFromMaster' | 'editRunning' | 'editGone' | 'liveReady' | 'parseFailed' | 'batchAdded' | 'playlistRefused' | 'playlistUnreachable' | 'drmProtected' | 'encryptionUnsupported' | 'certificateInvalid'

export interface TaskAddReply {
	/** -1 failed, 0 started, 1 master playlist: pick one of `playlists`. */
	code: number
	/** Absent for code 1. */
	messageKey?: AddTaskMessageKey
	params?: MessageParams
	playlists?: PlaylistVariant[]
	/** Code 1: the variant Default Quality picks (the picker starts on it). */
	preferred?: string
	/** Code -1: the file name can't be used. */
	problem?: Problem
}

/** Edit a stopped download: a new source for the same video (an expired link), file name, headers, custom key. */
export interface TaskEditRequest {
	id: number
	url: string
	/** Raw "Name: value" lines. */
	headers: string
	myKeyIV: string
	/** Empty keeps the current name. */
	fileName: string
	url_prefix: string
}

export interface TaskAddBatchReply {
	/** 0 all added, -1 nothing added (see `problems`). */
	code: number
	messageKey?: 'batchAdded' | 'batchAddedNotStarted'
	params?: MessageParams
	problems?: Problem[]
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
	/** Which variant of a master playlist to download. */
	defaultQuality: Quality
	/** Download from HTTPS servers whose certificate is invalid (off: they are refused). */
	allowInvalidCertificates: boolean
	/** New downloads (one or a batch) start right away; off: they're only added to the list, as Not started. */
	startImmediately: boolean
	/** How many on-demand downloads run at the same time. */
	maxConcurrentDownloads: number
	/** How many segments each on-demand download fetches at the same time. */
	connectionsPerDownload: number
	/** Seconds without any data after which a request is abandoned (and the segment retried). */
	segmentTimeout: number
	/** How many times a failing segment is retried before the download stops as failed. */
	segmentRetries: number
}

/**
 * Where Software Update stands. unsupported: a development build (no update feed). error: the check or download
 * failed (details in the log). ready: downloaded; it installs when the app quits, or at once with update:install.
 */
export type UpdateStatus =
	| { state: 'idle' }
	| { state: 'unsupported' }
	| { state: 'checking' }
	| { state: 'none' }
	| { state: 'available'; version: string; notes: string }
	| { state: 'downloading'; version: string; notes: string; percent: number }
	| { state: 'ready'; version: string; notes: string }
	| { state: 'error'; during: 'check' | 'install' }

/** Settings → Software Update, and where it stands (update:get, update-state). */
export interface UpdateState {
	autoCheck: boolean
	autoInstall: boolean
	beta: boolean
	/** When the last check finished ("yyyy-mm-dd HH:MM:ss"), or '' if never. */
	lastChecked: string
	/** The version Skip This Version was chosen for ('' for none): automatic checks don't offer it again. */
	skipped: string
	/** This app's version. */
	version: string
	status: UpdateStatus
}

/** Why an update-state message was sent: a check the user asked for, an automatic one, or another change. */
export type UpdateTrigger = 'manual' | 'auto' | 'change'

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

/** A saved file the app couldn't read at launch and moved aside (D31); `copy` is where it is now. */
export interface RecoveredFile {
	kind: 'settings' | 'tasks'
	copy: string
}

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
