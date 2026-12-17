import fs from 'node:fs'
import path from 'node:path'
import PQueue from 'p-queue'
import { CookieJar } from 'tough-cookie'
import { ACTIVE_VOD_STATUSES, canRetry, canStart } from '../../shared/tasks'
import type { DownloadInput, VideoTask } from '../../shared/types'
import { FfmpegProcess, resolveFfmpegPath } from '../ffmpeg'
import { logger } from '../logger'
import { getConnectionsPerDownload, getDefaultQuality, getSegmentRetries } from '../settings'
import { isCertificateCode } from '../http'
import { fileErrorCode, formatDateTime, segmentFileName } from '../util'
import { sendToRenderer } from '../windows'
import { KeyStore } from './keys'
import { RateMeter, VideoProgress } from './progress'
import { EncryptionError, loadMediaPlaylist, loadPlaylist, PlaylistError, variantQuality } from './playlist'
import { dequeue, enqueue, isQueued, startNow } from './queue'
import { fetchInit, initPath, initRefusal, initSections, initsDiffer } from './init'
import { SegmentJob } from './segment'
import { addTask, getTasks, nextTaskId, saveTasks } from './state'
import { defaultFileName, taskDir, videoName } from './taskDir'

/** An on-demand download that holds a queue slot. */
interface ActiveDownload {
	/** Aborted on pause or delete: every segment request stops at once. */
	controller: AbortController
	/** Set by pause / delete: the run ends without merging. */
	stopping: boolean
	/** Set by delete: the run ends without touching the task's status. */
	quiet: boolean
	segments?: PQueue
	ffmpeg?: FfmpegProcess
	/** Settles when the run has ended and the slot is free. */
	finished: Promise<void>
	/** Percent done by video time, once the playlist is loaded (a pause keeps it). */
	percent?: () => number
	/** When the run started (Date.now()), for the time active. */
	startedAt: number
	/** Segments (indexes) being downloaded right now, for the details panel's segment map. */
	inFlight: Set<number>
}

/** A running download as the details panel shows it, or undefined when the task isn't running. */
export function runInfo(id: number): { startedAt: number; inFlight: ReadonlySet<number>; connections?: { active: number; max: number } } | undefined {
	const download = active.get(id)
	if (!download) return undefined
	const queue = download.segments
	return { startedAt: download.startedAt, inFlight: download.inFlight, ...(queue ? { connections: { active: queue.pending, max: queue.concurrency } } : {}) }
}

const active = new Map<number, ActiveDownload>()

/** Temporary files a run may leave behind when interrupted (pause, quit, crash). They are never used as segments. */
const TEMP_FILE = /\.(part|dl|dec|copy)$/

/** Pause before retry n (1-based): 1, 2, 4, 8, then 10 seconds, so a struggling server isn't hammered. */
export const retryDelayMs = (retry: number): number => Math.min(10_000, 1000 * 2 ** (retry - 1))

/** Applies the current "connections per download" setting to running downloads (fewer: in-flight segments finish). */
export function applyConnectionsPerDownload(): void {
	const connections = getConnectionsPerDownload()
	for (const download of active.values()) if (download.segments) download.segments.concurrency = connections
}

/**
 * Adds an on-demand (VOD) download at the end of the task list and the download queue
 * (see queue.ts). Returns true if it started right away, false if it waits. With `start` false (Settings → Start
 * Downloads Immediately off) it's only added to the list, as Not started, until the user starts it.
 * Its folder is made when the download starts (downloadAndMerge), not while it waits or isn't started; nameClash
 * counts it as taken from now on.
 */
export function queueDownload(input: DownloadInput, start = true): boolean {
	const id = nextTaskId()
	const taskName = input.fileName || defaultFileName(id)
	const dir = taskDir(taskName)
	logger.info(dir)

	const video: VideoTask = {
		id,
		url: input.url,
		url_prefix: input.url_prefix,
		dir,
		segment_total: 0,
		segment_downloaded: 0,
		time: formatDateTime(),
		status: { key: 'queued' },
		isLiving: false,
		headers: input.headers,
		taskName,
		myKeyIV: input.myKeyIV,
		taskIsDelTs: input.taskIsDelTs,
		success: true,
		videopath: '',
		retries: 0,
		...(input.masterUrl ? { masterUrl: input.masterUrl } : {}),
		...(input.sourceUrl ? { sourceUrl: input.sourceUrl } : {}),
		...(input.quality ? { quality: input.quality } : {}),
		...(input.audioUrl ? { audioUrl: input.audioUrl } : {})
	}
	if (!start) video.status = { key: 'notStarted' }
	addTask(video)
	sendToRenderer('task-notify-create', video)
	return start ? requeue(video) : false
}

/**
 * Puts an existing VOD task (back) in the queue, in place (same record, same
 * folder): a resumed or retried task goes to the front, a task still waiting
 * at the last quit to the back.
 */
export function requeue(video: VideoTask, front = false, force = false): boolean {
	if (video.status.key !== 'queued') {
		video.status = { key: 'queued' }
		sendToRenderer('task-notify-update', video)
		saveTasks()
	}
	return enqueue(video, () => run(video), front, force)
}

/**
 * Resumes a paused task or retries a failed one, in place: it goes to the front
 * of the queue and fetches only the segments that aren't complete on disk. If
 * its previous run is still winding down (just paused or failed), it is queued
 * once that run has ended, so two runs never share a task. Returns false if it
 * is already waiting.
 */
export function resumeDownload(video: VideoTask, force = false): boolean {
	if (isQueued(video.id) || pendingResumes.has(video.id)) return false
	const previous = active.get(video.id)
	if (previous) {
		video.status = { key: 'queued' }
		sendToRenderer('task-notify-update', video)
		const pending = { cancelled: false, force }
		pendingResumes.set(video.id, pending)
		void previous.finished.then(() => {
			if (pendingResumes.get(video.id) === pending) pendingResumes.delete(video.id)
			// Not when Stop or Delete came meanwhile, or the task is gone (D55: it started anyway, a Delete's with no row).
			if (!pending.cancelled && getTasks().includes(video)) requeue(video, true, pending.force)
		})
		return true
	}
	requeue(video, true, force)
	return true
}

/**
 * Force Start: starts a waiting, paused, not started or failed task now, past the download limit (see startNow in
 * queue.ts: the limit itself doesn't change). Returns false if there's nothing to start.
 */
export function forceStartDownload(video: VideoTask): boolean {
	if (startNow(video.id)) return true
	const pending = pendingResumes.get(video.id)
	if (pending) {
		pending.force = true
		return true
	}
	return (canStart(video) || canRetry(video)) && resumeDownload(video, true)
}

/** Resumes waiting for the task's previous run to wind down (see resumeDownload); Stop and Delete cancel them. */
const pendingResumes = new Map<number, { cancelled: boolean; force: boolean }>()

/** Cancels a resume waiting for the previous run; true if there was one. */
function cancelPendingResume(id: number): boolean {
	const pending = pendingResumes.get(id)
	if (!pending) return false
	pending.cancelled = true
	pendingResumes.delete(id)
	return true
}

/**
 * Pauses a VOD task: a waiting one leaves the queue; a running one has its
 * requests aborted at once and ends as "Paused" without merging. Finished
 * segments stay in the folder. Returns false if the task isn't waiting or running.
 */
export function pauseDownload(video: VideoTask): boolean {
	// Retried a moment ago, its previous run still winding down: it doesn't start after all (D55).
	if (cancelPendingResume(video.id)) {
		markPaused(video)
		return true
	}
	if (dequeue(video.id).length) {
		markPaused(video)
		return true
	}
	const download = active.get(video.id)
	if (!download) return false
	stop(download)
	return true
}

/** Stops a VOD task for good (delete): leaves the queue, aborts, and resolves once the run has ended. */
export async function cancelDownload(id: number): Promise<void> {
	cancelPendingResume(id)
	dequeue(id)
	const download = active.get(id)
	if (!download) return
	download.quiet = true
	stop(download)
	await download.finished
}

/** Whether the task is downloading or merging, or waiting in the queue. */
export function isDownloadActive(id: number): boolean {
	return active.has(id) || isQueued(id)
}

function stop(download: ActiveDownload): void {
	download.stopping = true
	download.controller.abort()
	download.segments?.clear()
	download.ffmpeg?.kill()
}

/** Number of the task's segments already complete on disk. */
function segmentsOnDisk(video: VideoTask): number {
	let count = 0
	for (let idx = 0; idx < video.segment_total; idx++) if (fs.existsSync(path.join(video.dir, segmentFileName(idx)))) count++
	return count
}

/** Sets "Paused" (with progress when the playlist was loaded), announces and saves it. */
function markPaused(video: VideoTask, announce = true, percent?: number): void {
	if (video.segment_total > 0) {
		video.segment_downloaded = segmentsOnDisk(video)
		// By video time when the run knew it; by segment count otherwise (a task found interrupted at launch).
		const done = percent ?? Math.floor((video.segment_downloaded * 100) / video.segment_total)
		video.status = { key: 'pausedAt', params: { done: video.segment_downloaded, total: video.segment_total, percent: done } }
	} else {
		video.status = { key: 'paused' }
	}
	if (announce) {
		sendToRenderer('task-notify-update', video)
		saveTasks()
	}
}

/**
 * At launch: tasks still waiting go back in the queue (oldest first). On-demand
 * tasks that were running when the app quit or crashed become "Paused" (resume
 * them by hand); interrupted live recordings can't continue and say so.
 */
export function restoreTasks(tasks: VideoTask[]): void {
	let changed = false
	// Oldest first, as the list is: waiting tasks go back in the queue in the order they were added.
	for (const task of tasks) {
		const key: string = task.status.key
		if (task.isLiving) {
			if (key === 'initializing' || key === 'liveRecording') {
				task.status = { key: 'liveInterrupted' }
				changed = true
			}
		} else if (key === 'queued') {
			requeue(task)
		} else if (['initializing', 'downloading', 'mergeStarting', 'merging', 'stopped'].includes(key)) {
			// 'stopped': stopped while waiting, in development builds before Pause existed.
			markPaused(task, false)
			changed = true
		}
	}
	if (changed) saveTasks()
}

/** Removes the files a VOD task created in its folder (segments, temporary files, key, partial MP4), then the folder if empty. */
export function deleteTaskFiles(video: VideoTask): void {
	const ours = (name: string): boolean =>
		/^a?\d+\.ts$/.test(name) || /^a?init\d+\.mp4$/.test(name) || /^audio\.(ts|mp4)$/.test(name) || TEMP_FILE.test(name) || name === 'aes.key' || name === 'index.txt' || name === `${videoName(video.dir)}.mp4`
	// A download that never started has no folder.
	if (!fs.existsSync(video.dir)) return
	try {
		for (const name of fs.readdirSync(video.dir)) if (ours(name)) fs.rmSync(path.join(video.dir, name), { force: true })
		if (fs.readdirSync(video.dir).length === 0) fs.rmdirSync(video.dir)
	} catch (error) {
		logger.error(error)
	}
}

/** Runs a download in its queue slot; the slot is freed when this returns. */
async function run(video: VideoTask): Promise<void> {
	let settle!: () => void
	const download: ActiveDownload = {
		controller: new AbortController(),
		stopping: false,
		quiet: false,
		finished: new Promise<void>((resolve) => (settle = resolve)),
		startedAt: Date.now(),
		inFlight: new Set()
	}
	active.set(video.id, download)
	try {
		await downloadAndMerge(video, download)
	} catch (error) {
		// What downloadAndMerge didn't handle (the folder can't be made on an unplugged or read-only disk, a full disk
		// while joining audio): the task ends as failed, so Retry and Edit apply, instead of staying Queued or Merging
		// with nothing running, and Queued again at every launch (D37). Failures it handled set their own status.
		if (!download.quiet && ACTIVE_VOD_STATUSES.includes(video.status.key)) {
			if (download.stopping) markPaused(video, true, download.percent?.())
			else {
				video.success = false
				video.status = { key: 'writeFailed', params: { code: fileErrorCode(error) } }
				sendToRenderer('task-notify-end', video)
			}
		}
		throw error
	} finally {
		active.delete(video.id)
		video.activeSeconds = Math.round((video.activeSeconds ?? 0) + (Date.now() - download.startedAt) / 1000)
		// Not after a delete: the record is gone and saving can't bring it back, but there's nothing to save either.
		if (!download.quiet) saveTasks()
		settle()
	}
}

/**
 * Downloads the segments of the task's playlist that aren't in the folder yet,
 * then concatenates them into an MP4 with ffmpeg. Pausing aborts the requests
 * (or the merge) and ends the run as "Paused"; the finished segments stay.
 */
async function downloadAndMerge(video: VideoTask, download: ActiveDownload): Promise<void> {
	const { dir, headers, url_prefix: urlPrefix, myKeyIV } = video
	const { signal } = download.controller
	const safeName = videoName(dir)
	const paused = (): void => {
		if (!download.quiet) markPaused(video, true, download.percent?.())
	}

	fs.mkdirSync(dir, { recursive: true })
	// Leftovers of an interrupted run are incomplete by definition: remove them, never use them.
	for (const name of fs.readdirSync(dir)) if (TEMP_FILE.test(name)) fs.rmSync(path.join(dir, name), { force: true })
	video.success = true
	video.status = { key: 'initializing' }
	sendToRenderer('task-notify-update', video)

	// One cookie jar per run: cookies the playlists set go back with every request of this download.
	const jar = new CookieJar()
	// One key store per run: each key URI is fetched once and kept in memory (no key file in the folder).
	const keys = new KeyStore(headers, jar)
	let loaded: Awaited<ReturnType<typeof loadPlaylist>>
	// A separate audio track (D28): its own playlist, downloaded alongside the video's and muxed in at the end.
	let audio: Awaited<ReturnType<typeof loadMediaPlaylist>> | undefined
	const audioUrl = (): string | undefined => loaded.audioUrl ?? video.audioUrl
	try {
		// A variant chosen in an earlier run (or when the task was added) is kept, so all segments match.
		const load = (src: string): ReturnType<typeof loadPlaylist> =>
			loadPlaylist(src, headers, { quality: getDefaultQuality(), jar, signal, ...(video.masterUrl ? { variantUrl: video.url } : {}) })
		try {
			loaded = await load(video.masterUrl ?? video.url)
		} catch (error) {
			// The stored address (where a redirect led, often signed) is refused now: the link as typed, followed
			// again, usually leads to a fresh one (D59: the download failed for good as "link refused").
			const refused = error instanceof PlaylistError && [401, 403, 404, 410].includes(error.status ?? 0)
			if (!refused || !video.sourceUrl || signal.aborted) throw error
			logger.info('resume: the stored playlist address was refused; following the link as typed')
			loaded = await load(video.sourceUrl)
		}
		const audioSrc = audioUrl()
		if (audioSrc) audio = await loadMediaPlaylist(audioSrc, headers, jar, signal)
	} catch (error) {
		if (download.stopping) return paused()
		video.status =
			error instanceof EncryptionError
				? error.status
				: error instanceof PlaylistError && isCertificateCode(error.code)
					? { key: 'certificateInvalid', params: { code: error.code ?? '' } }
					: error instanceof PlaylistError && error.status
						? { key: 'linkRefused', params: { status: error.status } }
						: { key: 'linkInvalid' }
		sendToRenderer('task-notify-end', video)
		saveTasks()
		throw error
	}
	if (download.stopping) return paused()
	const { url, manifest } = loaded
	const segments = manifest.segments
	// The video's tracks: its own playlist, and a separate audio track's when there is one. Audio files are named
	// "a000001.ts" / "ainit1.mp4" next to the video's.
	const tracks = [
		{ prefix: '', segments, url, sequence: manifest.mediaSequence ?? 0 },
		...(audio ? [{ prefix: 'a', segments: audio.manifest.segments, url: audio.url, sequence: audio.manifest.mediaSequence ?? 0 }] : [])
	]
	// Every segment to fetch, video first, with where it goes.
	const items = tracks.flatMap((track) =>
		track.segments.map((segment, idx) => ({ segment, idx, prefix: track.prefix, file: `${track.prefix}${segmentFileName(idx)}`, url: track.url, sequence: track.sequence + idx }))
	)
	const countSeg = items.length
	let countDownloaded = 0
	let videoDownloaded = 0
	if (loaded.masterUrl) video.masterUrl = loaded.masterUrl
	const audioSrc = audioUrl()
	if (audio && audioSrc) video.audioUrl = audioSrc
	video.url = url
	video.segment_total = segments.length
	video.duration = Math.round(segments.reduce((sum, segment) => sum + (Number.isFinite(segment.duration) ? segment.duration : 0), 0))
	video.encrypted = segments.some((segment) => segment.key !== undefined)
	// A resumed run loads its variant directly, so the quality noted the first time stays.
	if (loaded.variant) video.quality = variantQuality(loaded.variant)
	// Progress by video time, speed over the last seconds, and time left from the bytes per second of video so far.
	const progress = new VideoProgress(items.map((item) => item.segment.duration))
	const meter = new RateMeter()
	download.percent = () => progress.percent(countDownloaded, countSeg)
	// Rate limiting (HTTP 429): until when the download waits (see throttle below).
	let throttledUntil = 0
	const report = (): void => {
		if (!video.success || download.stopping) return
		const speed = meter.rate()
		const left = progress.secondsLeft(speed)
		const waiting = Math.ceil((throttledUntil - Date.now()) / 1000)
		video.status = {
			key: 'downloading',
			params: {
				done: countDownloaded,
				total: countSeg,
				percent: progress.percent(countDownloaded, countSeg),
				...(speed === undefined ? {} : { speed: Math.round(speed) }),
				...(left === undefined ? {} : { left }),
				...(waiting > 0 ? { waiting } : {})
			}
		}
		sendToRenderer('task-notify-update', video)
	}
	saveTasks()

	// fMP4 / CMAF (D26): each track's init sections first; kept in the folder, so a resume doesn't fetch them again.
	const trackInits = tracks.map((track) => initSections(track.segments))
	for (const [t, track] of tracks.entries()) {
		for (const [n, map] of trackInits[t].maps.entries()) {
			const sequence = track.sequence + Math.max(0, trackInits[t].of.indexOf(n))
			const fetched = await fetchInit(map, n, { dir, url: track.url, urlPrefix, headers, myKeyIV, signal, jar, keys, sequence, prefix: track.prefix })
			if (fetched.result === 'done') continue
			if (fetched.result === 'aborted' || download.stopping) return paused()
			video.success = false
			video.status = initRefusal(fetched)
			sendToRenderer('task-notify-end', video)
			saveTasks()
			return
		}
	}
	// Init sections that differ can't go into one MP4: said now, before any segment downloads (D58).
	if (tracks.some((track, t) => initsDiffer(dir, trackInits[t].maps.length, track.prefix))) {
		video.success = false
		video.status = { key: 'formatChanges' }
		sendToRenderer('task-notify-end', video)
		saveTasks()
		return
	}
	const inits = trackInits[0]

	const queue = new PQueue({ concurrency: getConnectionsPerDownload() })
	download.segments = queue
	// Retries waiting out their pause. They aren't in the queue yet, so the download
	// isn't finished until they have run too (or the run was aborted).
	const retryTimers = new Set<NodeJS.Timeout>()
	let wake: (() => void) | undefined
	signal.addEventListener(
		'abort',
		() => {
			for (const timer of retryTimers) clearTimeout(timer)
			retryTimers.clear()
			// A queue paused for a rate limit would never go idle: let what's in flight end.
			queue.clear()
			queue.start()
			wake?.()
		},
		{ once: true }
	)
	const fail = (idx: number, attempts: number, uri: string): void => {
		if (!video.success) return
		video.success = false
		download.controller.abort()
		queue.clear()
		logger.info(`URL:${video.url} | ${uri} download failed after ${attempts} attempts`)
		video.status = { key: 'segmentFailedAt', params: { segment: idx + 1, attempts } }
		sendToRenderer('task-notify-end', video)
		saveTasks()
	}
	// A key that can't be an AES-128 key, or a refused certificate: retrying can't help, so stop at once.
	const stopWith = (status: VideoTask['status']): void => {
		if (!video.success) return
		video.success = false
		download.controller.abort()
		queue.clear()
		video.status = status
		sendToRenderer('task-notify-end', video)
		saveTasks()
	}
	// Rate limiting (HTTP 429, or 503 with Retry-After): not a failed attempt. The download waits as long as the
	// server asked (else 2, 4, 8… up to 60 s), goes on with half the connections, and adds one back after every five
	// segments. Ten minutes without a single segment ends it as rateLimited (Retry applies).
	let throttleRounds = 0
	let sinceThrottle = 0
	let lastSegmentAt = Date.now()
	type Item = (typeof items)[number]
	const throttle = (job: SegmentJob, item: Item, order: number): void => {
		const now = Date.now()
		if (now - lastSegmentAt > 10 * 60_000) return stopWith({ key: 'rateLimited' })
		// The first 429 of a burst sets the wait; those still in flight just go back in line.
		if (now >= throttledUntil) {
			throttleRounds++
			sinceThrottle = 0
			queue.concurrency = Math.max(1, Math.floor(queue.concurrency / 2))
			const wait = job.retryAfterMs ?? Math.min(60_000, 1000 * 2 ** throttleRounds)
			throttledUntil = now + wait
			queue.pause()
			const timer = setTimeout(() => {
				retryTimers.delete(timer)
				if (!signal.aborted) queue.start()
				wake?.()
			}, wait)
			retryTimers.add(timer)
			logger.info(`rate limited (HTTP 429): waiting ${Math.round(wait / 1000)} s, then ${queue.concurrency} connections`)
			report()
		}
		if (!signal.aborted) void queue.add(() => runJob(job, item, order))
	}
	const runJob = async (job: SegmentJob, item: Item, order: number): Promise<void> => {
		const { idx, segment } = item
		const uri = segment.uri
		// The details panel's segment map shows the video's segments.
		if (!item.prefix) download.inFlight.add(idx)
		const result = await job.run().finally(() => download.inFlight.delete(idx))
		if (result === 'keyInvalid') return stopWith({ key: 'keyInvalid' })
		if (result === 'certificateInvalid') return stopWith({ key: 'certificateInvalid', params: { code: job.certificateCode } })
		if (result === 'throttled') return throttle(job, item, order)
		if (result === 'done') {
			lastSegmentAt = Date.now()
			if (throttleRounds > 0 && queue.concurrency < getConnectionsPerDownload() && ++sinceThrottle >= 5) {
				queue.concurrency++
				sinceThrottle = 0
			}
			countDownloaded++
			if (!item.prefix) video.segment_downloaded = ++videoDownloaded
			progress.segmentDone(order, fs.statSync(path.join(dir, item.file)).size)
			report()
			return
		}
		if (result === 'aborted' || download.stopping || !video.success) return
		// "Retries per Segment" is read at each failure, so a change applies to running downloads.
		if (result === 'retry' && job.attempts <= getSegmentRetries()) {
			video.retries = (video.retries ?? 0) + 1
			const timer = setTimeout(() => {
				retryTimers.delete(timer)
				if (!signal.aborted) void queue.add(() => runJob(job, item, order))
				wake?.()
			}, retryDelayMs(job.attempts))
			retryTimers.add(timer)
			return
		}
		fail(idx, job.attempts, uri)
	}
	items.forEach((item, order) => {
		const job = new SegmentJob({ idx: item.idx, sequence: item.sequence, dir, url: item.url, urlPrefix, headers, myKeyIV, segment: item.segment, signal, jar, keys, onBytes: (bytes) => meter.add(bytes), fileName: item.file })
		void queue.add(() => runJob(job, item, order))
	})
	// Speed and time left change between segments too.
	const ticker = setInterval(report, 1000)
	try {
		for (;;) {
			await queue.onIdle()
			if (retryTimers.size === 0) break
			await new Promise<void>((resolve) => (wake = resolve))
		}
	} finally {
		clearInterval(ticker)
	}
	download.segments = undefined

	if (download.stopping) return paused()
	if (!video.success) return

	if (!countSeg) {
		video.status = { key: 'linkInvalid' }
		sendToRenderer('task-notify-end', video)
		saveTasks()
		logger.error(`[${url}] download failed: the playlist has no segments`)
		return
	}
	// Merge only a complete set: every segment must be on disk (a safety net; each job already ensured it).
	const fileSegments = segments.map((_, idx) => path.join(dir, segmentFileName(idx)))
	const initFiles = inits.maps.map((_, n) => initPath(dir, n))
	const audioInits = audio ? trackInits[1] : undefined
	const audioFiles = audio ? audio.manifest.segments.map((_, idx) => path.join(dir, `a${segmentFileName(idx)}`)) : []
	const audioInitFiles = audioInits ? audioInits.maps.map((_, n) => initPath(dir, n, 'a')) : []
	const missing = [...fileSegments, ...initFiles, ...audioFiles, ...audioInitFiles].findIndex((file) => !fs.existsSync(file))
	if (missing >= 0) {
		logger.error(`[${url}] segment ${missing + 1} missing before merge`)
		video.success = false
		video.status = { key: 'segmentFailed' }
		sendToRenderer('task-notify-end', video)
		saveTasks()
		return
	}

	logger.info('download success')
	video.status = { key: 'mergeStarting' }
	sendToRenderer('task-notify-end', video)

	const outPath = path.join(dir, safeName + '.mp4')
	const ffmpegPath = resolveFfmpegPath()
	if (!fs.existsSync(ffmpegPath)) {
		video.videopath = outPath
		video.status = { key: 'doneNoFfmpeg' }
		sendToRenderer('task-notify-end', video)
		saveTasks()
		return
	}

	// A separate audio track (D28): its segments (its init section ahead of them, once) joined into one file,
	// ffmpeg's second input; the picture comes through the pipe as usual.
	let joinedAudio: string | undefined
	if (audioInits) {
		joinedAudio = path.join(dir, audioInitFiles.length ? 'audio.mp4' : 'audio.ts')
		fs.writeFileSync(joinedAudio, '')
		let initDone = false
		for (const [i, file] of audioFiles.entries()) {
			const n = audioInits.of[i]
			if (n >= 0 && !initDone) {
				fs.appendFileSync(joinedAudio, fs.readFileSync(audioInitFiles[n]))
				initDone = true
			}
			fs.appendFileSync(joinedAudio, fs.readFileSync(file))
		}
	}
	const outputArgs = joinedAudio
		? ['-i', joinedAudio, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'copy', '-f', 'mp4', outPath]
		: ['-c:v', 'copy', '-c:a', 'copy', '-f', 'mp4', outPath]
	const ffmpeg = new FfmpegProcess(ffmpegPath, outputArgs, (progress) => logger.info(JSON.stringify(progress)))
	download.ffmpeg = ffmpeg
	// The fMP4 init section goes ahead of the first segment that uses it (D26), once: init sections that differ
	// were refused before the download (D58), so any later one has the same bytes, and a second copy is only a
	// duplicate moov box for ffmpeg to skip.
	let initDone = false
	for (let i = 0; i < fileSegments.length && !download.stopping; i++) {
		const percent = Math.floor(((i + 1) * 100) / fileSegments.length)
		video.status = { key: 'merging', params: { percent } }
		sendToRenderer('task-notify-end', video)
		const n = inits.of[i]
		if (n >= 0 && !initDone) {
			await ffmpeg.writeFile(initFiles[n])
			initDone = true
		}
		await ffmpeg.writeFile(fileSegments[i])
	}
	if (!download.stopping) ffmpeg.end()

	try {
		await ffmpeg.done.finally(() => joinedAudio && fs.rmSync(joinedAudio, { force: true }))
	} catch (error) {
		if (download.stopping) {
			// Paused while merging: drop the partial MP4; the segments are intact and Resume merges again.
			fs.rmSync(outPath, { force: true })
			return paused()
		}
		logger.error(error)
		video.videopath = ''
		video.status = { key: 'mergeFailed' }
		sendToRenderer('task-notify-end', video)
		saveTasks()
		return
	}

	logger.info(`${outPath} merge finished.`)
	video.videopath = ''
	if (fs.existsSync(outPath)) {
		// Next to the task's own folder, not in the current save folder (D36: it may have changed since, and the
		// video then replaced a file there, or the move failed across disks and the task stayed Merging); never over
		// a file that has appeared there meanwhile: "name (2).mp4"… then, as recordings do.
		const parent = path.dirname(dir)
		let finalPath = path.join(parent, `${safeName}.mp4`)
		for (let n = 2; fs.existsSync(finalPath); n++) finalPath = path.join(parent, `${safeName} (${n}).mp4`)
		fs.renameSync(outPath, finalPath)
		video.videopath = finalPath
		video.bytes = fs.statSync(finalPath).size
	}
	video.completedAt = formatDateTime()
	video.status = { key: 'done' }
	sendToRenderer('task-notify-end', video)
	// Saved before cleaning up: the cleanup used to throw on a file left in the folder (aes.key), and the
	// finished status was then never saved (D7). Only files the download created are removed, and the folder
	// only if it ends up empty.
	saveTasks()
	if (video.taskIsDelTs) deleteTaskFiles(video)
}
