import type { TaskStatusKey, VideoTask } from './types'

/**
 * What a task's state allows, shared by the main process (which validates
 * requests) and the task list (which shows one action button).
 */

/** On-demand statuses while a task waits or runs: Pause applies. */
export const ACTIVE_VOD_STATUSES: readonly TaskStatusKey[] = ['queued', 'initializing', 'downloading', 'mergeStarting', 'merging']

/** On-demand statuses Resume / Retry applies to: the finished segments are kept and only the rest is fetched. */
export const PAUSED_STATUSES: readonly TaskStatusKey[] = ['paused', 'pausedAt']
export const FAILED_VOD_STATUSES: readonly TaskStatusKey[] = ['segmentFailed', 'segmentFailedAt', 'linkInvalid', 'linkRefused', 'keyInvalid', 'certificateInvalid', 'mergeFailed']

/** Live statuses while a recording runs: Stop applies (live recordings can't be paused or resumed). */
export const ACTIVE_LIVE_STATUSES: readonly TaskStatusKey[] = ['initializing', 'liveRecording']

export type TaskAction = 'pause' | 'resume' | 'retry' | 'stop'

/** The action button a task shows, or null when there's nothing to do (finished, interrupted live recording). */
export function taskAction(task: VideoTask): TaskAction | null {
	const key = task.status.key
	if (task.isLiving) return ACTIVE_LIVE_STATUSES.includes(key) ? 'stop' : null
	if (ACTIVE_VOD_STATUSES.includes(key)) return 'pause'
	if (PAUSED_STATUSES.includes(key)) return 'resume'
	if (FAILED_VOD_STATUSES.includes(key)) return 'retry'
	return null
}

/**
 * A task that finished with its video (on-demand or a stopped live recording): the only
 * kind "Clear Finished Tasks" removes. Anything waiting, running, paused, failed or
 * interrupted is not finished.
 */
export function isFinished(task: VideoTask): boolean {
	return task.status.key === 'done'
}

/** An on-demand task whose segments may still be in its folder: deleting it asks whether to remove them. */
export function isUnfinishedVod(task: VideoTask): boolean {
	const key = task.status.key
	return !task.isLiving && (ACTIVE_VOD_STATUSES.includes(key) || PAUSED_STATUSES.includes(key) || FAILED_VOD_STATUSES.includes(key))
}
