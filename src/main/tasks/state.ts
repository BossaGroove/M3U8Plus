import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import type { TaskStatus, VideoTask } from '../../shared/types'
import { logger } from '../logger'

const tasksFile = path.join(app.getPath('userData'), 'config_videos.json')

let tasks: VideoTask[] = []

/**
 * Whether each task (by id) should keep running. Download loops check this and
 * stop when it turns false; "StartOrStop" and clearing the list flip it.
 */
export const running = new Map<number, boolean>()

/** Exact status texts written by earlier versions (Chinese only), mapped to status keys. */
const LEGACY_STATUS: Record<string, TaskStatus['key']> = {
  '初始化...': 'initializing',
  '已完成，合并中...': 'mergeStarting',
  '已完成': 'done',
  '已完成，未发现本地FFMPEG，不进行合成。': 'doneNoFfmpeg',
  '多次尝试，下载片段失败': 'segmentFailed',
  '下载失败，请检查链接有效性': 'linkInvalid',
  '合并出错，请尝试手动合并': 'mergeFailed',
  '已完成，下载失败': 'liveFailed'
}

/** Converts a status saved as text by an earlier version into a translatable status. */
function migrateStatus(status: unknown): TaskStatus {
  if (typeof status === 'object' && status !== null && 'key' in status) return status as TaskStatus
  const text = String(status ?? '')
  if (text in LEGACY_STATUS) return { key: LEGACY_STATUS[text] }
  let m = /^下载中\.\.\.(\d+)\/(\d+)$/.exec(text)
  if (m) return { key: 'downloading', params: { done: Number(m[1]), total: Number(m[2]) } }
  m = /^合并中\[(\d+)%\]$/.exec(text)
  if (m) return { key: 'merging', params: { percent: Number(m[1]) } }
  m = /^直播中\.\.\. \[(\d+)\]$/.exec(text)
  if (m) return { key: 'liveRecording', params: { count: Number(m[1]) } }
  return { key: 'legacyText', params: { text } }
}

export function loadTasks(): void {
  if (!fs.existsSync(tasksFile)) return
  try {
    tasks = (JSON.parse(fs.readFileSync(tasksFile, 'utf8')) as VideoTask[]).map((task) => ({
      ...task,
      status: migrateStatus(task.status)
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

export function clearTasks(): void {
  for (const task of tasks) running.set(task.id, false)
  tasks = []
  saveTasks()
}
