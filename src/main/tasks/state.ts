import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import type { TaskStatus, VideoTask } from '../../shared/types'
import { logger } from '../logger'
import { setAsideDamaged } from '../recovery'

const tasksFile = path.join(app.getPath('userData'), 'config_videos.json')

/** The task list in the order tasks were added: oldest first, newest at the end (as the window shows it). */
let tasks: VideoTask[] = []
/** The highest task id handed out so far: ids only ever increase, so they keep the order tasks were added in. */
let lastId = 0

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

/**
 * Reads the saved task list. A file that isn't a JSON list used to be replaced by an empty list at the next save
 * (D31): it's moved aside (config_videos.corrupt-<time>.json, the window says so) and the list starts empty.
 * Entries that aren't tasks are left out.
 */
export function loadTasks(): void {
	let saved: unknown
	try {
		saved = JSON.parse(fs.readFileSync(tasksFile, 'utf8').replace(/^\uFEFF/, ''))
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
		if (!(error instanceof SyntaxError)) throw error
	}
	if (!Array.isArray(saved)) {
		const copy = setAsideDamaged('tasks', tasksFile)
		logger.error(`the task list couldn't be read; kept as ${copy}`)
		return
	}
	// Lists saved before the order changed hold the newest first: sorting by id (creation time) puts every list in
	// the order its tasks were added.
	tasks = saved
		.filter((task): task is VideoTask => typeof task === 'object' && task !== null && !Array.isArray(task))
		.map((task) => ({ ...task, status: normalizeStatus(task.status) }))
		.sort((a, b) => a.id - b.id)
	lastId = Math.max(lastId, ...tasks.map((task) => task.id))
}

/**
 * A new task id: the time in milliseconds, but always above every id handed out or loaded before. A batch
 * used to add its row number to the time, so a second batch a few milliseconds later could reuse ids.
 */
export function nextTaskId(): number {
	lastId = Math.max(Date.now(), lastId + 1)
	return lastId
}

/** Writes the list through a temporary file, so a crash mid-write can't leave a damaged list. */
export function saveTasks(): void {
	const temp = `${tasksFile}.tmp`
	fs.writeFileSync(temp, JSON.stringify(tasks))
	fs.renameSync(temp, tasksFile)
}

export function getTasks(): VideoTask[] {
	return tasks
}

/** Adds a task at the end of the list and saves it. The object stays live: later edits are saved by saveTasks(). */
export function addTask(task: VideoTask): void {
	tasks.push(task)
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
