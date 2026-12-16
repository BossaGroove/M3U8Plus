import fs from 'node:fs'
import path from 'node:path'
import type { CookieJar } from 'tough-cookie'
import type { DownloadInput, VideoTask } from '../../shared/types'
import { FfmpegProcess, resolveFfmpegPath } from '../ffmpeg'
import { errorCode, fetchText, isCertificateError } from '../http'
import { logger } from '../logger'
import { errorMessage, fileErrorCode, formatDateTime, segmentFileName, sleep } from '../util'
import { sendToRenderer } from '../windows'
import { addTask, nextTaskId, running, saveTasks } from './state'
import { KeyStore } from './keys'
import { EncryptionError, parsePlaylist } from './playlist'
import { RateMeter } from './progress'
import { fetchInit, initPath, initRefusal, mapId } from './init'
import { SegmentJob } from './segment'
import { defaultFileName, taskDir, videoName } from './taskDir'

/** How long a recording keeps trying a playlist that fails (at least three target durations) before it ends (D39). */
const RELOAD_GRACE_MS = 60_000

/** When each running recording started (Date.now()), for the time active. */
const recordingStartedAt = new Map<number, number>()

/** Each running recording's waits (playlist reloads, 429 pauses) end at once when this aborts (D33). */
const wakers = new Map<number, AbortController>()

/**
 * Stop and Delete: the recording ends after the segment it's writing, without waiting for its next reload (D33).
 * False if it isn't running.
 */
export function stopRecording(id: number): boolean {
	if (!running.get(id)) return false
	running.set(id, false)
	wakers.get(id)?.abort()
	return true
}

/** When a running recording started, or undefined when it isn't running. */
export const recordingSince = (id: number): number | undefined => recordingStartedAt.get(id)

/**
 * Records a live playlist: re-reads it once per target duration (half that while it doesn't change), downloads the
 * segments it hasn't seen yet and pipes them straight into ffmpeg, until the task is stopped, the playlist ends
 * (#EXT-X-ENDLIST) or it stops returning segments.
 */
export async function startDownloadLive(input: DownloadInput, jar?: CookieJar): Promise<void> {
	const id = nextTaskId()
	const { headers, myKeyIV, url } = input
	const taskName = input.fileName || defaultFileName(id)
	const dir = taskDir(taskName)
	logger.info(dir)

	let countDownloaded = 0
	// Shown while recording: the recorded time and the speed over the last 10 s.
	let recordedSeconds = 0
	const meter = new RateMeter(10000)
	const video: VideoTask = {
		id,
		url,
		dir,
		segment_total: 100,
		segment_downloaded: countDownloaded,
		time: formatDateTime(),
		status: { key: 'initializing' },
		isLiving: true,
		myKeyIV,
		taskName,
		headers,
		videopath: ''
	}
	addTask(video)
	sendToRenderer('task-notify-create', video)
	// Made once the row exists: a folder that can't be made shows there (D37: the dialog said the recording started
	// and no row ever appeared).
	try {
		fs.mkdirSync(dir, { recursive: true })
	} catch (error) {
		logger.error(error)
		video.status = { key: 'writeFailed', params: { code: fileErrorCode(error) } }
		sendToRenderer('task-notify-end', video)
		saveTasks()
		return
	}

	// Where the playlist finally came from (after redirects): segment and key URIs resolve against it.
	let playlistUrl = url
	// Segments are fetched (and decrypted) like an on-demand download's: same job, a key store for this recording.
	const keys = new KeyStore(headers, jar)
	const controller = new AbortController()
	// Why the recording stopped early, if nothing could be recorded: a refused encryption or a key that can't work.
	let stopStatus: VideoTask['status'] | undefined
	const ffmpegPath = resolveFfmpegPath()
	// Which listed segments are new (D38, D41): by media sequence number when the playlist numbers them, so a segment
	// that failed is never written after later ones, and a per-request token in its URI (or a file name used again)
	// can't make it look new (or old); by URI, as before, when the playlist has no EXT-X-MEDIA-SEQUENCE.
	let nextSequence: number | undefined
	const seenUris = new Set<string>()
	const seenPaths = new Set<string>()
	const pathOf = (uri: string): string => uri.split(/[?#]/)[0]
	let ffmpeg: FfmpegProcess | null = null
	let outputStarted = false
	let noFfmpeg = false
	// fMP4 / CMAF: the init section last written to ffmpeg, and how many were fetched.
	let initWritten = ''
	let initCount = 0
	// The init section's bytes written to ffmpeg, and whether a different one ended the recording (D58).
	let lastInit: Buffer | undefined
	let formatChanged = false
	const wake = new AbortController()
	// A reload that fails (an error, an empty playlist) is tried again for a while before the recording ends (D39: one
	// failure ended it): a moment's 403/404 while the encoder restarts, or a network change, mustn't end a long recording.
	let failingSince: number | undefined
	let failures = 0
	let target = 6000
	const retryReload = async (why: string): Promise<boolean> => {
		failingSince ??= Date.now()
		const grace = Math.max(RELOAD_GRACE_MS, 3 * target)
		if (Date.now() - failingSince >= grace) {
			logger.info(`live: the playlist failed for ${Math.round(grace / 1000)} s (${why}); the recording ends`)
			return false
		}
		failures++
		logger.info(`live: playlist reload ${failures} failed (${why}); trying again`)
		await sleep(Math.min(target, 1000 * 2 ** Math.min(failures - 1, 5)), wake.signal)
		return running.get(id) === true
	}
	running.set(id, true)
	wakers.set(id, wake)
	recordingStartedAt.set(id, Date.now())

	while (running.get(id)) {
		try {
			const reloadStart = Date.now()
			let body: string | undefined
			try {
				const fetched = await fetchText(url, headers, jar, wake.signal)
				body = fetched.body
				playlistUrl = fetched.url
			} catch (error) {
				logger.error(error)
				if (isCertificateError(error)) {
					stopStatus = { key: 'certificateInvalid', params: { code: errorCode(error) ?? '' } }
					break
				}
			}
			if (!body) {
				if (!running.get(id)) break
				if (await retryReload('no playlist')) continue
				break
			}

			let manifest
			try {
				manifest = parsePlaylist(body)
			} catch (error) {
				if (!(error instanceof EncryptionError)) throw error
				stopStatus = error.status
				break
			}
			const segments = manifest.segments
			video.encrypted ||= segments.some((segment) => segment.key !== undefined)
			logger.info(`live playlist: ${segments.length} segments`)
			if (!segments.length) {
				if (await retryReload('no segments')) continue
				break
			}
			failingSince = undefined
			failures = 0
			const longest = Math.max(0, ...segments.map((segment) => (Number.isFinite(segment.duration) ? segment.duration : 0)))
			target = Math.min(60, Math.max(1, manifest.targetDuration ?? (longest || 6))) * 1000

			const numbered = /^#EXT-X-MEDIA-SEQUENCE:/m.test(body)
			const base = manifest.mediaSequence ?? 0
			// The numbers started over (the server restarted the stream): every listed segment is older than the last
			// one written, and none of them was seen before.
			if (numbered && nextSequence !== undefined && base + segments.length < nextSequence - 1 && segments.every((segment) => !seenPaths.has(pathOf(segment.uri)))) {
				logger.info(`live: the media sequence started over at ${base}`)
				nextSequence = base
			}
			const isNew = (segment: (typeof segments)[number], position: number): boolean =>
				numbered ? nextSequence === undefined || base + position >= nextSequence : !seenUris.has(segment.uri)
			const changed = segments.some(isNew)
			for (const [position, segment] of segments.entries()) {
				if (!isNew(segment, position)) continue
				if (!running.get(id)) break
				const sequence = base + position

				const filePath = path.join(dir, segmentFileName(countDownloaded))
				// Downloaded and, for an encrypted stream, decrypted (playlist key or the custom key; the IV from the
				// playlist or the media sequence number) into NNNNNN.ts, as for an on-demand download (was D11).
				const job = new SegmentJob({
					idx: countDownloaded,
					sequence,
					dir,
					url: playlistUrl,
					headers,
					myKeyIV,
					segment,
					signal: controller.signal,
					jar,
					keys,
					onBytes: (bytes) => {
						meter.add(bytes)
						video.bytes = (video.bytes ?? 0) + bytes
					}
				})
				let attempted = false
				for (let attempt = 0, throttles = 0; attempt < 3; attempt++) {
					if (!running.get(id)) break
					attempted = true
					const result = await job.run()
					// Asked to slow down (429): wait as asked, without counting it, up to ten times.
					if (result === 'throttled' && throttles++ < 10) {
						attempt--
						await sleep(job.retryAfterMs ?? 2000 * throttles, wake.signal)
						continue
					}
					if (result === 'keyInvalid' || result === 'certificateInvalid') {
						stopStatus = result === 'keyInvalid' ? { key: 'keyInvalid' } : { key: 'certificateInvalid', params: { code: job.certificateCode } }
						running.set(id, false)
						break
					}
					if (result === 'fatal') break
					if (result !== 'done' || !fs.existsSync(filePath)) {
						// A pause before trying again, 1 s then 2 s (D38: the three attempts ran back to back, so an edge
						// server that hadn't got the segment yet failed all of them within milliseconds).
						if (attempt < 2) await sleep(1000 * 2 ** attempt, wake.signal)
						continue
					}

					if (!outputStarted) {
						// Never overwrite an earlier recording in the same folder.
						const name = videoName(dir)
						let outPath = path.join(dir, `${name}.mp4`)
						for (let n = 2; fs.existsSync(outPath); n++) outPath = path.join(dir, `${name} (${n}).mp4`)

						if (fs.existsSync(ffmpegPath)) {
							outputStarted = true
							ffmpeg = new FfmpegProcess(ffmpegPath, ['-c:v', 'copy', '-c:a', 'copy', outPath], (progress) =>
								logger.info(JSON.stringify(progress))
							)
							ffmpeg.done.then(
								() => {
									video.videopath = outPath
									video.completedAt = formatDateTime()
									video.status = formatChanged ? { key: 'liveFormatChanged' } : { key: 'done' }
									sendToRenderer('task-notify-end', video)
									saveTasks()
								},
								(error: unknown) => {
									// ffmpeg stopped (a full disk, a stream it can't copy): the recording ends now, saying so.
									// It went on fetching segments into nothing, deleting each, and stayed "Recording" (D40).
									logger.error(`live: ffmpeg stopped: ${errorMessage(error)}`)
									video.videopath = ''
									video.status = { key: 'recordingFailed' }
									sendToRenderer('task-notify-end', video)
									saveTasks()
									if (running.get(id)) {
										running.set(id, false)
										wake.abort()
									}
								}
							).catch((error: unknown) => logger.error(error))
						} else {
							// No ffmpeg: the segments stay in the folder, and the recording ends as done without a video.
							outputStarted = true
							noFfmpeg = true
						}
					}

					// fMP4 / CMAF (D26): the segment's init section goes in first, and again whenever it changes.
					const map = segment.map as Parameters<typeof mapId>[0] | undefined
					if (ffmpeg && map?.uri && mapId(map) !== initWritten) {
						const fetched = await fetchInit(map, initCount, { dir, url: playlistUrl, headers, myKeyIV, signal: controller.signal, jar, keys, sequence })
						if (fetched.result !== 'done') {
							if (fetched.result !== 'aborted') stopStatus = initRefusal(fetched)
							running.set(id, false)
							break
						}
						const initBytes = fs.readFileSync(initPath(dir, initCount))
						fs.unlinkSync(initPath(dir, initCount))
						if (lastInit && !initBytes.equals(lastInit)) {
							// Another init section: it can't go into the same MP4 (D58). The recording ends here, with
							// what came before; this segment, of the new format, isn't kept.
							formatChanged = true
							fs.rmSync(filePath, { force: true })
							running.set(id, false)
							break
						}
						if (!lastInit) await ffmpeg.write(initBytes)
						lastInit = initBytes
						initWritten = mapId(map)
						initCount++
					}
					// ffmpeg has stopped: keep the segment (it would go nowhere) and end (D40).
					if (ffmpeg && !ffmpeg.alive) break
					if (ffmpeg) {
						await ffmpeg.writeFile(filePath)
						fs.unlinkSync(filePath)
					}
					countDownloaded++
					recordedSeconds += Number.isFinite(segment.duration) ? segment.duration : 0
					video.duration = Math.round(recordedSeconds)
					video.segment_downloaded = countDownloaded
					const speed = meter.rate()
					video.status = { key: 'liveRecording', params: { count: countDownloaded, seconds: Math.round(recordedSeconds), ...(speed === undefined ? {} : { speed: Math.round(speed) }) } }
					sendToRenderer('task-notify-update', video)
					break
				}
				// Written or given up, it's behind us: a segment that failed is never fetched again and written after
				// later ones (D38: the next reload still listed it, and its timestamps then went backwards in the MP4).
				if (attempted && running.get(id)) {
					if (nextSequence === undefined || sequence >= nextSequence) nextSequence = sequence + 1
					seenUris.add(segment.uri)
					seenPaths.add(pathOf(segment.uri))
				}
			}

			// The stream ended: what the playlist lists is all there is (D33).
			if (manifest.endList) break
			if (running.get(id)) {
				// HLS (RFC 8216 §6.3.4): reload one target duration after the last reload began when the playlist had
				// changed, half that when it hadn't (D33: it reloaded at once, as fast as the server answered).
				const wait = (changed ? target : target / 2) - (Date.now() - reloadStart)
				if (wait > 0) await sleep(wait, wake.signal)
			}
		} catch (error) {
			// Previously this read error.response.body, which threw for non-HTTP errors and
			// left ffmpeg running; now the error is logged and the recording is closed below.
			logger.error(error)
			break
		}
	}

	controller.abort()
	// Ended (stopped, the stream's end, an error): no longer running, so Clear Finished takes it once Done (D56).
	running.delete(id)
	wakers.delete(id)
	ffmpeg?.end()
	video.activeSeconds = Math.round((video.activeSeconds ?? 0) + (Date.now() - (recordingStartedAt.get(id) ?? Date.now())) / 1000)
	recordingStartedAt.delete(id)
	saveTasks()

	if (countDownloaded <= 0) {
		video.videopath = ''
		video.status = stopStatus ?? { key: 'liveFailed' }
		sendToRenderer('task-notify-end', video)
		saveTasks()
	} else if (noFfmpeg) {
		// Every status update said "Recording"; the end says what happened (D40: it stayed "Recording" for good).
		video.videopath = ''
		video.status = { key: 'doneNoFfmpeg' }
		sendToRenderer('task-notify-end', video)
		saveTasks()
	}
}
