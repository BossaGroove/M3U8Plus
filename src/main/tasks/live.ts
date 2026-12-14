import fs from 'node:fs'
import path from 'node:path'
import { Parser } from 'm3u8-parser'
import type { CookieJar } from 'tough-cookie'
import type { DownloadInput, VideoTask } from '../../shared/types'
import { FfmpegProcess, resolveFfmpegPath } from '../ffmpeg'
import { downloadToFile, fetchText } from '../http'
import { logger } from '../logger'
import { errorMessage, formatDateTime, originOf, parentUriOf, segmentFileName, sleep } from '../util'
import { sendToRenderer } from '../windows'
import { addTask, running, saveTasks } from './state'
import { RateMeter } from './progress'
import { taskDir, videoName } from './taskDir'

/**
 * Records a live playlist: re-reads it roughly once per playlist duration,
 * downloads segments it hasn't seen yet and pipes them straight into ffmpeg,
 * until the task is stopped or the playlist stops returning segments.
 */
export async function startDownloadLive(input: DownloadInput, jar?: CookieJar): Promise<void> {
	const id = Date.now()
	const { headers, myKeyIV, url } = input
	const taskName = input.fileName || `${id}`
	const dir = taskDir(taskName)
	logger.info(dir)
	fs.mkdirSync(dir, { recursive: true })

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

	let parentUri = parentUriOf(url)
	const ffmpegPath = resolveFfmpegPath()
	const seen = new Set<string>()
	let ffmpeg: FfmpegProcess | null = null
	let outputStarted = false
	running.set(id, true)

	// TODO(bug D11): live recording ignores encryption (EXT-X-KEY) and the user's key.
	while (running.get(id)) {
		try {
			let body: string | undefined
			try {
				const fetched = await fetchText(url, headers, jar)
				body = fetched.body
				// Segment URIs resolve against where the playlist finally came from (after redirects).
				parentUri = parentUriOf(fetched.url)
			} catch (error) {
				logger.error(error)
			}
			if (!body) break

			const parser = new Parser()
			parser.push(body)
			parser.end()
			const segments = parser.manifest.segments
			logger.info(`live playlist: ${segments.length} segments`)
			if (!segments.length) break

			// Time the next playlist reload from when this round of downloads started.
			const roundStart = Date.now()
			let roundDuration = 0
			for (const segment of segments) {
				if (seen.has(segment.uri)) continue
				if (!running.get(id)) break
				roundDuration += segment.duration * 1000

				let uriTs: string
				if (/^http/.test(segment.uri)) uriTs = segment.uri
				else if (segment.uri.startsWith('/')) uriTs = (originOf(url) ?? parentUri) + segment.uri
				else uriTs = parentUri + segment.uri

				const fileName = segmentFileName(countDownloaded)
				const filePath = path.join(dir, fileName)
				const dlPath = path.join(dir, fileName + '.dl')

				for (let attempt = 0; attempt < 3; attempt++) {
					if (!running.get(id)) break
					await downloadToFile(uriTs, dlPath, headers, undefined, jar, (bytes) => meter.add(bytes)).catch((error: unknown) => {
						logger.error(error)
						fs.rmSync(dlPath, { force: true })
					})
					if (fs.existsSync(dlPath)) {
						if (fs.statSync(dlPath).size > 0) fs.renameSync(dlPath, filePath)
						else fs.unlinkSync(dlPath)
					}
					if (!fs.existsSync(filePath)) continue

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

					if (ffmpeg) {
						await ffmpeg.writeFile(filePath)
						fs.unlinkSync(filePath)
					}
					countDownloaded++
					recordedSeconds += Number.isFinite(segment.duration) ? segment.duration : 0
					video.segment_downloaded = countDownloaded
					const speed = meter.rate()
					video.status = { key: 'liveRecording', params: { count: countDownloaded, seconds: Math.round(recordedSeconds), ...(speed === undefined ? {} : { speed: Math.round(speed) }) } }
					sendToRenderer('task-notify-update', video)
					break
				}
			}

			if (running.get(id)) {
				// Reload the playlist one second before the new segments would run out.
				const wait = roundDuration - 1000 - (Date.now() - roundStart)
				if (wait > 0) await sleep(wait)
			}
		} catch (error) {
			// Previously this read error.response.body, which threw for non-HTTP errors and
			// left ffmpeg running; now the error is logged and the recording is closed below.
			logger.error(error)
			break
		}
	}

	ffmpeg?.end()

	if (countDownloaded <= 0) {
		video.videopath = ''
		video.status = { key: 'liveFailed' }
		sendToRenderer('task-notify-end', video)
	}
}
