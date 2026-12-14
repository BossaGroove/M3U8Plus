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
/** Ids that have been given a slot in this session. */
const started = new Set<number>()

/** Puts a task at the back of the queue; returns true if it started right away. */
export function enqueue(task: VideoTask, run: () => Promise<void>): boolean {
  const entry: Entry = { task, run }
  waiting.push(entry)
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

export function clearQueue(): void {
  waiting.length = 0
}

/** Whether a task with this id has started downloading in this session (false while it only waited). */
export function hasStarted(id: number): boolean {
  return started.has(id)
}

/** Starts waiting tasks while slots are free. Called on enqueue, when a run ends and when the limit changes. */
export function pumpQueue(): void {
  const limit = getMaxConcurrentDownloads()
  while (active < limit && waiting.length) {
    const entry = waiting.shift()!
    active++
    started.add(entry.task.id)
    Promise.resolve()
      .then(entry.run)
      .catch((error: unknown) => logger.error(error instanceof Error ? (error.stack ?? error.message) : String(error)))
      .finally(() => {
        active--
        pumpQueue()
      })
  }
}
