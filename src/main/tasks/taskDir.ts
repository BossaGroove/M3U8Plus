import fs from 'node:fs'
import path from 'node:path'
import { nameKey } from '../../shared/fileName'
import { isFinished } from '../../shared/tasks'
import type { Problem } from '../../shared/types'
import { getSaveDir } from '../settings'
import { formatDateTime } from '../util'
import { getTasks } from './state'

/**
 * Folder a task downloads into: <save folder>/<file name> (the Downloads folder when none was chosen). A finished
 * on-demand video goes next to it as <save folder>/<file name>.mp4.
 */
export function taskDir(fileName: string): string {
	return path.join(getSaveDir(), fileName)
}

/** The file name a task's video takes: its folder's name (older records: the name with characters stripped). */
export function videoName(dir: string): string {
	return path.basename(dir)
}

/**
 * Why a new task can't take this (checked) file name: its video or its folder already exists
 * in the save folder (or `parent`: Edit renames inside the task's own), or an unfinished task uses that folder. Two
 * tasks never share a folder (bug D25) and a finished video is never overwritten (bug D15).
 */
export function nameClash(fileName: string, parent?: string): Problem | null {
	const dir = parent === undefined ? taskDir(fileName) : path.join(parent, fileName)
	const video = `${fileName}.mp4`
	if (fs.existsSync(path.join(path.dirname(dir), video))) return { key: 'fileExists', params: { name: video } }
	const key = nameKey(dir)
	if (fs.existsSync(dir) || getTasks().some((task) => !isFinished(task) && nameKey(task.dir) === key)) return { key: 'folderExists', params: { name: fileName } }
	return null
}

/** The last default name given out: a batch added within one second goes on from it instead of testing (2), (3)… again. */
let lastDefault = { base: '', n: 0 }

/**
 * The file name of a task added without one (U19): the local date and time it was added, "2026-12-16 143005"
 * (a colon can't be in a macOS file name; owner's format), then "… (2)", "… (3)" while
 * that name is taken (nameClash) or `reserved` (nameKey of the folders of names typed for other entries of the
 * same batch, which are added later).
 */
export function defaultFileName(at: number, reserved: ReadonlySet<string> = new Set()): string {
	const base = formatDateTime(new Date(at)).replaceAll(':', '')
	let n = lastDefault.base === base ? lastDefault.n : 0
	for (;;) {
		n++
		const name = n === 1 ? base : `${base} (${n})`
		if (reserved.has(nameKey(taskDir(name))) || nameClash(name)) continue
		lastDefault = { base, n }
		return name
	}
}
