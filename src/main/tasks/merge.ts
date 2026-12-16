import fs from 'node:fs'
import path from 'node:path'
import type { MergeTsRequest } from '../../shared/types'
import { FfmpegProcess, resolveFfmpegPath } from '../ffmpeg'
import { logger } from '../logger'
import { getSaveDir } from '../settings'
import { errorMessage } from '../util'
import { sendToRenderer } from '../windows'

/** Videos Merge Segments made, which the built-in player may open (player:open plays only videos the app made). */
const outputs = new Set<string>()
export const isMergeOutput = (file: string): boolean => outputs.has(file)

/** Merge tab: concatenates user-selected .ts files into one MP4. */
export async function mergeTsFiles(task: MergeTsRequest): Promise<void> {
	const name = task.name || String(Date.now())
	const dir = path.join(getSaveDir(), name)
	fs.mkdirSync(dir, { recursive: true })
	const outPath = path.join(dir, `${Date.now()}.mp4`)

	const ffmpegPath = resolveFfmpegPath()
	if (!fs.existsSync(ffmpegPath)) {
		sendToRenderer('start-merge-ts-status', { code: -1, progress: 100, stage: 'noFfmpeg' })
		return
	}

	sendToRenderer('start-merge-ts-status', { code: 0, progress: 1, stage: 'starting' })
	// "speed" copies the streams; "transcoding" re-encodes, which repairs broken segments.
	const codecArgs = task.mergeType === 'speed' ? ['-c:v', 'copy', '-c:a', 'copy'] : ['-c:v', 'libx264', '-c:a', 'aac']
	const ffmpeg = new FfmpegProcess(ffmpegPath, [...codecArgs, '-f', 'mp4', outPath], (progress) => {
		logger.info(JSON.stringify(progress))
		sendToRenderer('start-merge-ts-status', { code: 0, progress: -1, stage: 'progress', detail: JSON.stringify(progress) })
	})
	ffmpeg.done.then(
		() => {
			logger.info(`${outPath} merge finished.`)
			outputs.add(outPath)
			sendToRenderer('start-merge-ts-status', { code: 1, progress: 100, stage: 'success', dir, path: outPath })
		},
		(error: unknown) => {
			logger.error(error)
			sendToRenderer('start-merge-ts-status', { code: -2, progress: 100, stage: 'failed', detail: errorMessage(error) })
		}
	).catch((error: unknown) => logger.error(error))

	const count = task.ts_files.length
	for (let index = 0; index < count; index++) {
		await ffmpeg.writeFile(task.ts_files[index])
		const percent = Math.floor(((index + 1) * 100) / count)
		sendToRenderer('start-merge-ts-status', { code: 0, progress: percent, stage: 'merging' })
	}
	ffmpeg.end()
}
