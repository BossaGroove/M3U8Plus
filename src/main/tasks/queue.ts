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
 * `force` (Force Start) starts it now, past the limit; see startNow.
 */
export function enqueue(task: VideoTask, run: () => Promise<void>, front = false, force = false): boolean {
	const entry: Entry = { task, run }
	if (force) {
		launch(entry)
		return true
	}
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

/**
 * Force Start: takes a waiting task out of the queue and starts it now, past the limit. While it runs it counts
 * like any other, so the queue starts the next task only once fewer than the limit run: with 4 allowed and 4
 * running, a forced fifth makes 5, and when one of the 5 ends the queue still waits (owner, 2026-12-17: forcing
 * never raises the limit). Returns false if the task wasn't waiting.
 */
export function startNow(id: number): boolean {
	const index = waiting.findIndex((entry) => entry.task.id === id)
	if (index < 0) return false
	const [entry] = waiting.splice(index, 1)
	if (index < frontBatch) frontBatch--
	launch(entry)
	return true
}

/** Starts waiting tasks while slots are free. Called on enqueue, when a run ends and when the limit changes. */
export function pumpQueue(): void {
	const limit = getMaxConcurrentDownloads()
	while (active < limit && waiting.length) {
		const entry = waiting.shift()!
		if (frontBatch > 0) frontBatch--
		launch(entry)
	}
}

/** Runs a task, holding a slot until its run ends; then the queue fills what's free. */
function launch(entry: Entry): void {
	active++
	Promise.resolve()
		.then(entry.run)
		.catch((error: unknown) => logger.error(error instanceof Error ? (error.stack ?? error.message) : String(error)))
		.finally(() => {
			active--
			pumpQueue()
		})
}
