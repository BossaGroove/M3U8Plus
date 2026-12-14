import type { VideoTask } from '../../shared/types'
import { logger } from '../logger'
import { getMaxConcurrentDownloads } from '../settings'

/**
 * The download queue for on-demand (VOD) tasks: at most the "simultaneous
 * downloads" setting run at once; the rest wait here, first in, first out.
 * A task keeps its slot until its run ends (done, failed or stopped,
 * including the merge). Live recordings don't use the queue: waiting would
 * lose the part of the broadcast that airs in the meantime.
 */

interface Entry {
	task: VideoTask
	run: () => Promise<void>
}

const waiting: Entry[] = []
let active = 0
/**
 * How many entries at the front were put there in this turn of the event loop: tasks resumed together (the
 * selection's Start) go to the front in the order they come, not each ahead of the one before.
 */
let frontBatch = 0

/**
 * Puts a task in the queue, at the back (new tasks) or the front (a resumed task
 * starts next, without interrupting running ones). Returns true if it started right away.
 */
export function enqueue(task: VideoTask, run: () => Promise<void>, front = false): boolean {
	const entry: Entry = { task, run }
	if (front) {
		waiting.splice(Math.min(frontBatch, waiting.length), 0, entry)
		if (frontBatch++ === 0) setImmediate(() => (frontBatch = 0))
	} else waiting.push(entry)
	pumpQueue()
	return !waiting.includes(entry)
}

/** Takes the task with this id out of the queue; returns its waiting records (empty if it wasn't waiting). */
export function dequeue(id: number): VideoTask[] {
	const removed: VideoTask[] = []
	for (let i = waiting.length - 1; i >= 0; i--) {
		if (waiting[i].task.id === id) removed.unshift(...waiting.splice(i, 1).map((entry) => entry.task))
	}
	return removed
}

/** Whether a task with this id is waiting in the queue. */
export function isQueued(id: number): boolean {
	return waiting.some((entry) => entry.task.id === id)
}

/** Starts waiting tasks while slots are free. Called on enqueue, when a run ends and when the limit changes. */
export function pumpQueue(): void {
	const limit = getMaxConcurrentDownloads()
	while (active < limit && waiting.length) {
		const entry = waiting.shift()!
		if (frontBatch > 0) frontBatch--
		active++
		Promise.resolve()
			.then(entry.run)
			.catch((error: unknown) => logger.error(error instanceof Error ? (error.stack ?? error.message) : String(error)))
			.finally(() => {
				active--
				pumpQueue()
			})
	}
}
