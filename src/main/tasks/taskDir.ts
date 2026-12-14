import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { nameKey } from '../../shared/fileName'
import { isFinished } from '../../shared/tasks'
import type { Problem } from '../../shared/types'
import { settings } from '../settings'
import { getTasks } from './state'

/**
 * Folder a task downloads into: <save folder>/<file name>. A finished on-demand video
 * goes next to it as <save folder>/<file name>.mp4.
 * The UI refuses to start a task without a save folder; the fallback below is
 * kept from the original app.
 */
export function taskDir(fileName: string): string {
	const saveDir = settings.get('SaveVideoDir')
	if (saveDir) return path.join(saveDir, fileName)
	// TODO(bug D22): this fallback is inside the app (bundle) when packaged.
	return path.join(app.getAppPath().replace(/resources\\app\.asar$/g, ''), 'download', fileName)
}

/** The file name a task's video takes: its folder's name (older records: the name with characters stripped). */
export function videoName(dir: string): string {
	return path.basename(dir)
}

/**
 * Why a new task can't take this (checked) file name: its video or its folder already exists
 * in the save folder, or an unfinished task uses that folder. Two tasks never share a folder
 * (bug D25) and a finished video is never overwritten (bug D15).
 */
export function nameClash(fileName: string): Problem | null {
	const dir = taskDir(fileName)
	const video = `${fileName}.mp4`
	if (fs.existsSync(path.join(path.dirname(dir), video))) return { key: 'fileExists', params: { name: video } }
	const key = nameKey(dir)
	if (fs.existsSync(dir) || getTasks().some((task) => !isFinished(task) && nameKey(task.dir) === key)) return { key: 'folderExists', params: { name: fileName } }
	return null
}
