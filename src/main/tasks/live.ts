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
	const seen = new Set<string>()
	let ffmpeg: FfmpegProcess | null = null
	let outputStarted = false
	// fMP4 / CMAF: the init section last written to ffmpeg, and how many were fetched.
	let initWritten = ''
	let initCount = 0
	const wake = new AbortController()
	running.set(id, true)
	wakers.set(id, wake)
	recordingStartedAt.set(id, Date.now())

	while (running.get(id)) {
		try {
			const reloadStart = Date.now()
			let body: string | undefined
			try {
				const fetched = await fetchText(url, headers, jar)
				body = fetched.body
				playlistUrl = fetched.url
			} catch (error) {
				logger.error(error)
				if (isCertificateError(error)) stopStatus = { key: 'certificateInvalid', params: { code: errorCode(error) ?? '' } }
			}
			if (!body) break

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
			if (!segments.length) break

			const changed = segments.some((segment) => !seen.has(segment.uri))
			for (const [position, segment] of segments.entries()) {
				if (seen.has(segment.uri)) continue
				if (!running.get(id)) break

				const filePath = path.join(dir, segmentFileName(countDownloaded))
				// Downloaded and, for an encrypted stream, decrypted (playlist key or the custom key; the IV from the
				// playlist or the media sequence number) into NNNNNN.ts, as for an on-demand download (was D11).
				const job = new SegmentJob({
					idx: countDownloaded,
					sequence: (manifest.mediaSequence ?? 0) + position,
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
				for (let attempt = 0, throttles = 0; attempt < 3; attempt++) {
					if (!running.get(id)) break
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
					if (result !== 'done' || !fs.existsSync(filePath)) continue

					seen.add(segment.uri)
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
									video.status = { key: 'done' }
									sendToRenderer('task-notify-end', video)
									saveTasks()
								},
								(error: unknown) => logger.info(errorMessage(error))
							).catch((error: unknown) => logger.error(error))
						} else {
							video.videopath = outPath
							video.status = { key: 'doneNoFfmpeg' }
							sendToRenderer('task-notify-update', video)
						}
					}

					// fMP4 / CMAF (D26): the segment's init section goes in first, and again whenever it changes.
					const map = segment.map as Parameters<typeof mapId>[0] | undefined
					if (ffmpeg && map?.uri && mapId(map) !== initWritten) {
						const fetched = await fetchInit(map, initCount, { dir, url: playlistUrl, headers, myKeyIV, signal: controller.signal, jar, keys, sequence: (manifest.mediaSequence ?? 0) + position })
						if (fetched.result !== 'done') {
							if (fetched.result !== 'aborted') stopStatus = initRefusal(fetched)
							running.set(id, false)
							break
						}
						await ffmpeg.writeFile(initPath(dir, initCount))
						fs.unlinkSync(initPath(dir, initCount))
						initWritten = mapId(map)
						initCount++
					}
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
			}

			// The stream ended: what the playlist lists is all there is (D33).
			if (manifest.endList) break
			if (running.get(id)) {
				// HLS (RFC 8216 §6.3.4): reload one target duration after the last reload began when the playlist had
				// changed, half that when it hadn't (D33: it reloaded at once, as fast as the server answered).
				const longest = Math.max(0, ...segments.map((segment) => (Number.isFinite(segment.duration) ? segment.duration : 0)))
				const target = Math.min(60, Math.max(1, manifest.targetDuration ?? (longest || 6))) * 1000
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
	}
}
