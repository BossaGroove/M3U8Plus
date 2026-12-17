import fs from 'node:fs'
import { clipboard, shell, type MenuItemConstructorOptions } from 'electron'
import { canEdit, canForceStart, canRetry, canStart, canStop, isFinished, startOrStop, taskLink } from '../shared/tasks'
import type { BulkAction, VideoTask } from '../shared/types'
import { t } from './i18n'
import { logger } from './logger'
import { testBackground } from './testMode'

/** What the task menu's items do; ipc.ts wires them up (start / stop / retry, the window's dialogs). */
export interface TaskMenuActions {
	act(action: BulkAction): void
	openFolder(dir: string): void
	edit(id: number): void
	delete(ids: number[]): void
}

/**
 * The right-click menu of the download list, for the tasks right-clicked (the selection, in list order). Like
 * Finder's, it shows only what applies (Apple: hide unavailable items in a context menu).
 * One task: Start / Stop / Retry, Force Start; then Play and Show in Finder (finished, video still there), Edit… (stopped or
 * failed), Open Download Folder (unfinished, once its folder exists), Copy Link; then Delete….
 * Several: Start / Stop / Retry / Force Start with how many each applies to, then Delete N Downloads….
 * Items show the list's shortcuts as a Mac app's menus do: ↩ where Enter does the same, ⌘E, ⌘C, ⌘⌫ (Delete on
 * Windows). The list handles the keys (TaskList.vue); here they are only shown, never registered.
 */
export function taskMenuTemplate(tasks: VideoTask[], actions: TaskMenuActions): MenuItemConstructorOptions[] {
	const separator: MenuItemConstructorOptions = { type: 'separator' }
	const shortcut = (accelerator: string): MenuItemConstructorOptions => ({ accelerator, registerAccelerator: false })
	const enter = startOrStop(tasks)
	const groups: MenuItemConstructorOptions[][] = []
	const several = tasks.length > 1
	const bulk: [BulkAction, (task: VideoTask) => boolean][] = [
		['start', canStart],
		['stop', canStop],
		['retry', canRetry],
		// Past Settings → Simultaneous Downloads, without raising it (queue.ts, startNow).
		['force', canForceStart]
	]
	const runs: MenuItemConstructorOptions[] = []
	for (const [action, applies] of bulk) {
		const count = tasks.filter(applies).length
		if (!count) continue
		const label = several ? t(`native.taskMenu.${action}Count`, { count }) : t(`native.taskMenu.${action}`)
		// ↩ only where Enter does exactly this (it leaves live recordings alone).
		const byEnter = enter.find((run) => run.action === action)?.ids.length === count
		runs.push({ id: action, label, ...(byEnter ? shortcut('Return') : {}), click: () => actions.act(action) })
	}
	groups.push(runs)

	if (!several) {
		const task = tasks[0]
		const items: MenuItemConstructorOptions[] = []
		const video = isFinished(task) && task.videopath && fs.existsSync(task.videopath) ? task.videopath : ''
		if (video) {
			items.push({ id: 'play', label: t('native.taskMenu.play'), click: () => playVideo(video) })
			items.push({ id: 'reveal', label: t(process.platform === 'win32' ? 'native.taskMenu.showInExplorer' : 'native.taskMenu.showInFinder'), click: () => revealFile(video) })
		}
		if (canEdit(task)) items.push({ id: 'edit', label: t('native.taskMenu.edit'), ...shortcut('CommandOrControl+E'), click: () => actions.edit(task.id) })
		if (!isFinished(task) && task.dir && fs.existsSync(task.dir)) items.push({ id: 'open-folder', label: t('native.taskMenu.openFolder'), click: () => actions.openFolder(task.dir) })
		items.push({ id: 'copy-link', label: t('native.taskMenu.copyLink'), ...shortcut('CommandOrControl+C'), click: () => copyText(taskLink(task)) })
		groups.push(items)
	}

	const ids = tasks.map((task) => task.id)
	groups.push([
		{
			id: 'delete',
			label: several ? t('native.taskMenu.deleteCount', { count: tasks.length }) : t('native.taskMenu.delete'),
			...shortcut(process.platform === 'win32' ? 'Delete' : 'Command+Backspace'),
			click: () => actions.delete(ids)
		}
	])
	return groups.filter((group) => group.length).flatMap((group, index) => (index ? [separator, ...group] : group))
}

/**
 * Test instances (M3U8PLUS_TEST_BACKGROUND) never open a player, a Finder window or the clipboard: they record
 * what they would have done here, for the tests to read.
 */
const testActions: { kind: 'play' | 'reveal' | 'copy'; target: string }[] = []
;(globalThis as { __m3u8plusTestActions?: typeof testActions }).__m3u8plusTestActions = testActions

function record(kind: 'play' | 'reveal' | 'copy', target: string): boolean {
	if (!testBackground) return false
	testActions.push({ kind, target })
	logger.info(`test mode, not done: ${kind} ${kind === 'copy' ? '(link)' : target}`)
	return true
}

/** Plays a video with the system's default player (QuickTime, IINA, VLC…), not the built-in one. */
export function playVideo(file: string): void {
	if (record('play', file)) return
	void shell.openPath(file).then((error) => {
		if (error) logger.error(`play ${file}: ${error}`)
	})
}

/** Opens the video's folder in Finder / Explorer with the video selected. */
export function revealFile(file: string): void {
	if (record('reveal', file)) return
	shell.showItemInFolder(file)
}

/** Puts text on the clipboard: Copy Link and ⌘C in the list. */
export function copyText(text: string): void {
	if (record('copy', text)) return
	clipboard.writeText(text)
}
