import fs from 'node:fs'
import type { RecoveredFile } from '../shared/types'

/**
 * Saved files the app couldn't read at launch (bug D31): each was moved aside as <name>.corrupt-<time>.json and
 * the app went on with defaults. The main window asks for this list once (app:recovered-files) and tells the user.
 */
const recovered: RecoveredFile[] = []

/** Moves a damaged file aside (kept for the user, never overwritten) and notes it; returns the copy's path. */
export function setAsideDamaged(kind: RecoveredFile['kind'], file: string): string {
	const time = new Date().toISOString().replace(/\.\d+Z$/, '').replace(/:/g, '-')
	let copy = file.replace(/\.json$/, `.corrupt-${time}.json`)
	for (let n = 2; fs.existsSync(copy); n++) copy = file.replace(/\.json$/, `.corrupt-${time}-${n}.json`)
	fs.renameSync(file, copy)
	recovered.push({ kind, copy })
	return copy
}

/** The files set aside since launch; each is reported once. */
export function takeRecoveredFiles(): RecoveredFile[] {
	return recovered.splice(0)
}
