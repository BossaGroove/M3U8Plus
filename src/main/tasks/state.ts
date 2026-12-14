import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import type { TaskStatus, VideoTask } from '../../shared/types'
import { logger } from '../logger'

const tasksFile = path.join(app.getPath('userData'), 'config_videos.json')

let tasks: VideoTask[] = []

/** Whether each live recording (by id) should keep running. The loop stops when it turns false (Stop, Delete). */
export const running = new Map<number, boolean>()

/**
 * Statuses are stored as { key, params }. Development builds before i18n stored plain
 * text instead; such a record is shown as-is (no released version ever wrote text).
 */
function normalizeStatus(status: unknown): TaskStatus {
	if (typeof status === 'object' && status !== null && 'key' in status) return status as TaskStatus
	return { key: 'legacyText', params: { text: String(status ?? '') } }
}

export function loadTasks(): void {
	if (!fs.existsSync(tasksFile)) return
	try {
		tasks = (JSON.parse(fs.readFileSync(tasksFile, 'utf8')) as VideoTask[]).map((task) => ({
			...task,
			status: normalizeStatus(task.status)
		}))
	} catch (error) {
		logger.error(error)
	}
}

export function saveTasks(): void {
	fs.writeFileSync(tasksFile, JSON.stringify(tasks))
}

export function getTasks(): VideoTask[] {
	return tasks
}

/** Adds a task to the top of the list and saves it. The object stays live: later edits are saved by saveTasks(). */
export function addTask(task: VideoTask): void {
	tasks.unshift(task)
	saveTasks()
}

export function removeTask(task: VideoTask): void {
	const index = tasks.indexOf(task)
	if (index < 0) return
	tasks.splice(index, 1)
	saveTasks()
}

/** Removes the tasks that match and saves the list; returns the removed ones. */
export function removeTasks(match: (task: VideoTask) => boolean): VideoTask[] {
	const removed = tasks.filter(match)
	if (removed.length === 0) return removed
	tasks = tasks.filter((task) => !removed.includes(task))
	for (const task of removed) running.delete(task.id)
	saveTasks()
	return removed
}
