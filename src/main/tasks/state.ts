import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import type { VideoTask } from '../../shared/types'
import { logger } from '../logger'

const tasksFile = path.join(app.getPath('userData'), 'config_videos.json')

let tasks: VideoTask[] = []

/**
 * Whether each task (by id) should keep running. Download loops check this and
 * stop when it turns false; "StartOrStop" and clearing the list flip it.
 */
export const running = new Map<number, boolean>()

export function loadTasks(): void {
  if (!fs.existsSync(tasksFile)) return
  try {
    tasks = JSON.parse(fs.readFileSync(tasksFile, 'utf8')) as VideoTask[]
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

export function clearTasks(): void {
  for (const task of tasks) running.set(task.id, false)
  tasks = []
  saveTasks()
}
