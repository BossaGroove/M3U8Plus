import fs from 'node:fs'
import path from 'node:path'
import type { MergeTsRequest, Problem } from '../../shared/types'
import { FfmpegProcess, resolveFfmpegPath } from '../ffmpeg'
import { logger } from '../logger'
import { getSaveDir } from '../settings'
import { errorMessage, formatDateTime } from '../util'
import { sendToRenderer } from '../windows'

/** Videos Merge Segments made, which the built-in player may open (player:open plays only videos the app made). */
const outputs = new Set<string>()
export const isMergeOutput = (file: string): boolean => outputs.has(file)

/** Why a typed (checked) merge name can't be used: its video already exists in the save folder (D46). */
export function mergeNameClash(name: string): Problem | null {
	return fs.existsSync(path.join(getSaveDir(), `${name}.mp4`)) ? { key: 'fileExists', params: { name: `${name}.mp4` } } : null
}

/** An empty name: the date and time, "2026-12-16 143005", then "… (2)"… while that video exists (as downloads, U19). */
function defaultName(saveDir: string): string {
	const base = formatDateTime().replaceAll(':', '')
	for (let n = 1; ; n++) {
		const name = n === 1 ? base : `${base} (${n})`
		if (!fs.existsSync(path.join(saveDir, `${name}.mp4`))) return name
	}
}

/**
 * Merge tab: concatenates user-selected .ts files into <save folder>/<name>.mp4, as a download's video is named
 * (D46: it went into a folder of that name, as <time>.mp4). `name` comes checked (or empty).
 */
export async function mergeTsFiles(task: MergeTsRequest): Promise<void> {
	const fail = (error: unknown): void => {
		logger.error(error)
		sendToRenderer('start-merge-ts-status', { code: -2, progress: 100, stage: 'failed', detail: errorMessage(error) })
	}
	const saveDir = getSaveDir()
	try {
		fs.mkdirSync(saveDir, { recursive: true })
	} catch (error) {
		return fail(error)
	}
	const outPath = path.join(saveDir, `${task.name || defaultName(saveDir)}.mp4`)

	const ffmpegPath = resolveFfmpegPath()
	if (!fs.existsSync(ffmpegPath)) {
		sendToRenderer('start-merge-ts-status', { code: -1, progress: 100, stage: 'noFfmpeg' })
		return
	}

	sendToRenderer('start-merge-ts-status', { code: 0, progress: 1, stage: 'starting' })
	// "speed" copies the streams; "transcoding" re-encodes, which repairs broken segments.
	const codecArgs = task.mergeType === 'speed' ? ['-c:v', 'copy', '-c:a', 'copy'] : ['-c:v', 'libx264', '-c:a', 'aac']
	const ffmpeg = new FfmpegProcess(ffmpegPath, [...codecArgs, '-f', 'mp4', outPath], (progress) => logger.info(JSON.stringify(progress)))
	try {
		const count = task.ts_files.length
		for (let index = 0; index < count; index++) {
			await ffmpeg.writeFile(task.ts_files[index])
			sendToRenderer('start-merge-ts-status', { code: 0, progress: Math.floor(((index + 1) * 100) / count), stage: 'merging' })
		}
		ffmpeg.end()
		await ffmpeg.done
	} catch (error) {
		// A file that can't be read (moved, a folder, no permission) or ffmpeg failing: the merge ends as failed, with
		// ffmpeg stopped and its partial video removed (D46: ffmpeg waited for more input until the app quit, and the
		// tab sat at "Merging N%").
		ffmpeg.kill()
		fs.rmSync(outPath, { force: true })
		return fail(error)
	}
	logger.info(`${outPath} merge finished.`)
	outputs.add(outPath)
	sendToRenderer('start-merge-ts-status', { code: 1, progress: 100, stage: 'success', dir: saveDir, path: outPath })
}
