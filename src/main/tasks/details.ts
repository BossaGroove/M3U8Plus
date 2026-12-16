import fs from 'node:fs'
import path from 'node:path'
import type { TaskDetails, VideoTask } from '../../shared/types'
import { segmentFileName } from '../util'
import { recordingSince } from './live'
import { runInfo } from './vod'

const FINISHED = ['done', 'doneNoFfmpeg', 'merging', 'mergeStarting']

/**
 * What the details panel shows that changes while a task runs: the segment map (from the files in the task's
 * folder, the segments in flight, the one that failed), bytes so far and the time active. Asked for about once
 * a second while the panel is open, for the one task it shows.
 */
export function taskDetails(task: VideoTask): TaskDetails {
	// The panel points at the video for a finished task, and says so when it has been moved or deleted (U10).
	const files = { videoExists: Boolean(task.videopath) && fs.existsSync(task.videopath), folderExists: fs.existsSync(task.dir) }
	const run = task.isLiving ? undefined : runInfo(task.id)
	const since = task.isLiving ? recordingSince(task.id) : run?.startedAt
	const activeSeconds = Math.round((task.activeSeconds ?? 0) + (since === undefined ? 0 : (Date.now() - since) / 1000))
	if (task.isLiving) return { segments: '', bytes: task.bytes ?? 0, activeSeconds, ...files }

	const total = task.segment_total
	if (!total) return { segments: '', bytes: 0, activeSeconds, ...files }
	if (FINISHED.includes(task.status.key)) return { segments: 'd'.repeat(total), bytes: task.bytes ?? folderBytes(task.dir), activeSeconds, ...files }

	const sizes = segmentSizes(task.dir)
	const failed = task.status.key === 'segmentFailedAt' ? Number(task.status.params?.segment) - 1 : -1
	// The map shows the video's segments; the bytes count a separate audio track's too (a000001.ts…, D28).
	let segments = ''
	let bytes = 0
	for (const size of sizes.values()) bytes += size
	for (let i = 0; i < total; i++) {
		const size = sizes.get(segmentFileName(i))
		segments += size !== undefined ? 'd' : run?.inFlight.has(i) ? 'r' : i === failed ? 'f' : '-'
	}
	return { segments, bytes, activeSeconds, ...(run?.connections ? { connections: run.connections } : {}), ...files }
}

/** Sizes of the finished segment files (NNNNNN.ts, and aNNNNNN.ts for a separate audio track) in a task's folder, by name. */
function segmentSizes(dir: string): Map<string, number> {
	const sizes = new Map<string, number>()
	try {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			if (entry.isFile() && /^a?\d+\.ts$/.test(entry.name)) sizes.set(entry.name, fs.statSync(path.join(dir, entry.name)).size)
		}
	} catch {
		// No folder (deleted, or not created yet): nothing downloaded.
	}
	return sizes
}

/** Bytes of the segments still in a task's folder (merging: the video isn't finished yet). */
function folderBytes(dir: string): number {
	let bytes = 0
	for (const size of segmentSizes(dir).values()) bytes += size
	return bytes
}
