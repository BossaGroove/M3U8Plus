import type { BulkAction, TaskStatusKey, VideoTask } from './types'

/**
 * What a task's state allows, shared by the main process (which validates
 * requests) and the task list (whose Start / Stop / Retry buttons count the
 * selected tasks each one suits).
 */

/** On-demand statuses while a task waits or runs: Pause applies. */
export const ACTIVE_VOD_STATUSES: readonly TaskStatusKey[] = ['queued', 'initializing', 'downloading', 'mergeStarting', 'merging']

/** On-demand statuses Resume / Retry applies to: the finished segments are kept and only the rest is fetched. */
export const PAUSED_STATUSES: readonly TaskStatusKey[] = ['notStarted', 'paused', 'pausedAt']
export const FAILED_VOD_STATUSES: readonly TaskStatusKey[] = ['segmentFailed', 'segmentFailedAt', 'initFailed', 'rateLimited', 'linkInvalid', 'linkRefused', 'keyInvalid', 'certificateInvalid', 'mergeFailed', 'writeFailed']

/** Live statuses while a recording runs: Stop applies (live recordings can't be paused or resumed). */
export const ACTIVE_LIVE_STATUSES: readonly TaskStatusKey[] = ['initializing', 'liveRecording']

/** Start applies: a paused on-demand task (it carries on from the segments it has). */
export const canStart = (task: VideoTask): boolean => !task.isLiving && PAUSED_STATUSES.includes(task.status.key)

/** Stop applies: an on-demand task waiting or downloading (it pauses), or a live recording (it ends). */
export const canStop = (task: VideoTask): boolean => (task.isLiving ? ACTIVE_LIVE_STATUSES : ACTIVE_VOD_STATUSES).includes(task.status.key)

/** Edit applies: an on-demand task that is stopped (not started, paused or failed), so nothing writes to it. */
export const canEdit = (task: VideoTask): boolean => !task.isLiving && (PAUSED_STATUSES.includes(task.status.key) || FAILED_VOD_STATUSES.includes(task.status.key))

/** Retry applies: an on-demand task that failed (it carries on from the segments it has). */
export const canRetry = (task: VideoTask): boolean => !task.isLiving && FAILED_VOD_STATUSES.includes(task.status.key)

/**
 * Force Start applies: an on-demand task waiting in the queue, paused, not started or failed. It starts now, past
 * Settings → Simultaneous Downloads, without raising that limit (main/tasks/queue.ts, startNow).
 */
export const canForceStart = (task: VideoTask): boolean => !task.isLiving && (task.status.key === 'queued' || canStart(task) || canRetry(task))

/** Live recordings that Stop would end: Stop All asks first when there are any (they can't record on). */
export const isRecording = (task: VideoTask): boolean => task.isLiving && canStop(task)

/**
 * A task that finished with its video (on-demand or a stopped live recording): the only
 * kind "Clear Finished Tasks" removes. Anything waiting, running, paused, failed or
 * interrupted is not finished.
 */
export function isFinished(task: VideoTask): boolean {
	// A recording that ended where the stream changed format has its video too (D58).
	return task.status.key === 'done' || task.status.key === 'liveFormatChanged'
}

/**
 * What "Clear Finished Tasks" removes: finished with their video, and the ended ones nothing more can come of: a
 * recording that saved nothing, and a download done without ffmpeg (its segments stay in its folder). Failures stay,
 * to be retried or deleted (owner, 2026-12-16; D57).
 */
export function isClearable(task: VideoTask): boolean {
	return isFinished(task) || task.status.key === 'liveFailed' || task.status.key === 'doneNoFfmpeg'
}

/** An on-demand task whose segments may still be in its folder: deleting it asks whether to remove them. */
export function isUnfinishedVod(task: VideoTask): boolean {
	const key = task.status.key
	return !task.isLiving && (ACTIVE_VOD_STATUSES.includes(key) || PAUSED_STATUSES.includes(key) || FAILED_VOD_STATUSES.includes(key))
}

/** The link a task was added with (the master playlist's when it had one, D59): Copy Link and ⌘C. */
export const taskLink = (task: VideoTask): string => task.masterUrl || task.sourceUrl || task.url

/**
 * What double-click and Enter do to tasks: pause the on-demand downloads that run, or else start or retry the ones
 * that can. Live recordings are left out: one stopped can't record on, so a stray double-click would end it.
 */
export function startOrStop(tasks: readonly VideoTask[]): { action: BulkAction; ids: number[] }[] {
	const vod = tasks.filter((task) => !task.isLiving)
	const pick = (action: BulkAction, applies: (task: VideoTask) => boolean): { action: BulkAction; ids: number[] } => ({
		action,
		ids: vod.filter(applies).map((task) => task.id)
	})
	const running = pick('stop', canStop)
	if (running.ids.length) return [running]
	return [pick('start', canStart), pick('retry', canRetry)].filter((run) => run.ids.length)
}
