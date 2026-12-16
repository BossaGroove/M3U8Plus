import type { VideoTask } from '../../shared/types'
import { i18n, type Translate } from './i18n'

/**
 * Task progress as the list and the details panel show it. The main process sends raw numbers in the status
 * (percent by video time, bytes per second, seconds left) and on the task (bytes, seconds); everything readable
 * is made here, in the window's language.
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

/** How a row's progress bar looks: the task's state, as far as the bar shows it. */
export type BarState = 'active' | 'paused' | 'failed' | 'done'

/**
 * A row's Progress column: percent and bar state, or null for live recordings (no fixed length). Downloading
 * and paused tasks use the percent by video time; others the segments done so far.
 */
export function rowProgress(task: VideoTask): { percent: number; state: BarState } | null {
	if (task.isLiving) return null
	const key = task.status.key
	if (key === 'done' || key === 'doneNoFfmpeg' || key === 'merging' || key === 'mergeStarting') return { percent: 100, state: key === 'merging' || key === 'mergeStarting' ? 'active' : 'done' }
	const fromSegments = task.segment_total ? Math.floor((task.segment_downloaded * 100) / task.segment_total) : 0
	const percent = Math.max(0, Math.min(100, key === 'downloading' || key === 'pausedAt' ? (percentOf(task) ?? fromSegments) : fromSegments))
	const state: BarState = key === 'pausedAt' || key === 'paused' || key === 'queued' || key === 'notStarted' ? 'paused' : key === 'downloading' || key === 'initializing' ? 'active' : 'failed'
	return { percent, state }
}

/** "820 KB/s", "3.2 MB/s" (in the language's number format), or '' while unknown. */
function speedText(t: Translate, bytesPerSecond: number | undefined): string {
	if (bytesPerSecond === undefined) return ''
	if (bytesPerSecond < 1_000_000) return t('task.progress.speedKB', { value: Math.round(bytesPerSecond / 1000) })
	return t('task.progress.speedMB', { value: decimal(bytesPerSecond / 1_000_000) })
}

const decimal = (value: number): string => new Intl.NumberFormat(i18n.global.locale.value, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value)

/**
 * A variant's quality, "1920×1080 · 5.0 Mbps" (or just one of them), in the window's number format; '' when neither
 * is known. New Download's Quality list and the details panel say it the same way (U15).
 */
export function qualityText(t: Translate, quality: { width?: number; height?: number; bandwidth?: number }): string {
	const mbps = quality.bandwidth ? decimal(quality.bandwidth / 1_000_000) : ''
	if (quality.width && quality.height) {
		return mbps ? t('details.qualityValue', { width: quality.width, height: quality.height, mbps }) : t('details.resolution', { width: quality.width, height: quality.height })
	}
	return mbps ? t('details.bandwidth', { mbps }) : ''
}

/** "12 s", "3 min", "1 h 5 min". */
export function timeText(t: Translate, seconds: number): string {
	// Round first, so 59.5 s reads "1 min", never "60 s" (U16).
	const whole = Math.max(1, Math.round(seconds))
	if (whole < 60) return t('task.progress.seconds', { n: whole })
	// Round to whole minutes first, so 1 h 59.5 min reads "2 h 0 min", never "1 h 60 min".
	const minutes = Math.ceil(seconds / 60)
	return minutes < 60 ? t('task.progress.minutes', { n: minutes }) : t('task.progress.hoursMinutes', { h: Math.floor(minutes / 60), m: minutes % 60 })
}

/** "2:31", "1:02:31". */
export function clock(seconds: number): string {
	const s = Math.max(0, Math.floor(seconds))
	const pad = (n: number): string => String(n).padStart(2, '0')
	return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`
}

/** "820 KB", "3.2 MB", "1.4 GB". */
export function sizeText(t: Translate, bytes: number): string {
	if (bytes < 1_000_000) return t('task.progress.sizeKB', { value: Math.round(bytes / 1000) })
	if (bytes < 1_000_000_000) return t('task.progress.sizeMB', { value: decimal(bytes / 1_000_000) })
	return t('task.progress.sizeGB', { value: decimal(bytes / 1_000_000_000) })
}

/** The Status column: "Downloading", "Paused at 30%", "Recording 2:31", "Failed: …". */
export function statusText(t: Translate, task: VideoTask): string {
	const { key, params = {} } = task.status
	if (key === 'pausedAt') return t('task.status.pausedAt', { percent: percentOf(task) ?? 0 })
	if (key === 'liveRecording') return t('task.status.liveRecording', { time: clock(numberOf(params.seconds) ?? 0) })
	// Waiting because the server asked to slow down (HTTP 429).
	if (key === 'downloading' && numberOf(params.waiting)) return t('task.status.throttled', { seconds: numberOf(params.waiting) ?? 0 })
	return t(`task.status.${key}`, params)
}

/** The Speed column, while downloading or recording; '' otherwise. */
export function speedOf(t: Translate, task: VideoTask): string {
	const key = task.status.key
	return key === 'downloading' || key === 'liveRecording' ? speedText(t, numberOf(task.status.params?.speed)) : ''
}

/** The Time Left column, while downloading and known; '' otherwise. */
export function timeLeftOf(t: Translate, task: VideoTask): string {
	const left = task.status.key === 'downloading' ? numberOf(task.status.params?.left) : undefined
	return left === undefined ? '' : timeText(t, left)
}
