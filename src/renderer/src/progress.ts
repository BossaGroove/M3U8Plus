import type { VideoTask } from '../../shared/types'
import { i18n, type Translate } from './i18n'

/**
 * Task progress as the rows show it (U6): a bar for downloading, merging and paused on-demand tasks, and
 * "47% · 3.2 MB/s · 1 min left" / "Recording 02:31 · 1.8 MB/s". The main process sends raw numbers in the
 * status (percent by video time, bytes per second, seconds left); everything readable is made here.
 */

const numberOf = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)

/** Percent done, from the status (older records only have segment counts). */
export function percentOf(task: VideoTask): number | undefined {
	const params = task.status.params ?? {}
	const percent = numberOf(params.percent)
	if (percent !== undefined) return percent
	const done = numberOf(params.done)
	const total = numberOf(params.total)
	return done !== undefined && total ? Math.floor((done * 100) / total) : undefined
}

/** The row's progress bar, or null: on-demand tasks that are downloading, merging (active) or paused part-way. */
export function progressBar(task: VideoTask): { percent: number; paused: boolean } | null {
	const key = task.status.key
	if (task.isLiving || (key !== 'downloading' && key !== 'merging' && key !== 'pausedAt')) return null
	const percent = percentOf(task)
	return percent === undefined ? null : { percent: Math.max(0, Math.min(100, percent)), paused: key === 'pausedAt' }
}

/** "820 KB/s", "3.2 MB/s" (in the language's number format), or '' while unknown. */
function speedText(t: Translate, bytesPerSecond: number | undefined): string {
	if (bytesPerSecond === undefined) return ''
	if (bytesPerSecond < 1_000_000) return t('task.progress.speedKB', { value: Math.round(bytesPerSecond / 1000) })
	const value = new Intl.NumberFormat(i18n.global.locale.value, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(bytesPerSecond / 1_000_000)
	return t('task.progress.speedMB', { value })
}

/** "12 s left", "3 min left", "1 h 5 min left", or '' while unknown. */
function timeLeftText(t: Translate, seconds: number | undefined): string {
	if (seconds === undefined) return ''
	let time: string
	if (seconds < 60) time = t('task.progress.seconds', { n: Math.max(1, Math.round(seconds)) })
	else {
		// Round to whole minutes first, so 1 h 59.5 min reads "2 h 0 min", never "1 h 60 min".
		const minutes = Math.ceil(seconds / 60)
		time = minutes < 60 ? t('task.progress.minutes', { n: minutes }) : t('task.progress.hoursMinutes', { h: Math.floor(minutes / 60), m: minutes % 60 })
	}
	return t('task.progress.left', { time })
}

/** "2:31", "1:02:31". */
function clock(seconds: number): string {
	const s = Math.max(0, Math.floor(seconds))
	const pad = (n: number): string => String(n).padStart(2, '0')
	return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`
}

/** A task's status as text. */
export function statusText(t: Translate, task: VideoTask): string {
	const { key, params = {} } = task.status
	const parts = (...texts: string[]): string => texts.filter(Boolean).join(t('task.progress.separator'))
	if (key === 'downloading') return parts(t('task.status.downloading', { percent: percentOf(task) ?? 0 }), speedText(t, numberOf(params.speed)), timeLeftText(t, numberOf(params.left)))
	if (key === 'pausedAt') return t('task.status.pausedAt', { percent: percentOf(task) ?? 0 })
	if (key === 'liveRecording') return parts(t('task.status.liveRecording', { time: clock(numberOf(params.seconds) ?? 0) }), speedText(t, numberOf(params.speed)))
	return t(`task.status.${key}`, params)
}
