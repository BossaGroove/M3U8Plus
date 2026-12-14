import Store from 'electron-store'
import type { LanguageSetting } from '../shared/i18n'
import {
	CONCURRENT_DOWNLOADS,
	CONNECTIONS_PER_DOWNLOAD,
	SEGMENT_RETRIES,
	SEGMENT_TIMEOUT,
	isConcurrentDownloads,
	isConnectionsPerDownload,
	isSegmentRetries,
	isSegmentTimeout,
	isTheme,
	type Theme
} from '../shared/types'
import { isQuality, type Quality } from '../shared/quality'

export interface Settings {
	/** Folder downloads and merged videos are saved to. */
	SaveVideoDir: string
	/** HTTP proxy URL, e.g. http://127.0.0.1:7890. Empty for none. */
	config_proxy: string
	/** UI language: a locale, or "system" to follow the OS. */
	language: LanguageSetting
	/** Light or dark theme (no "follow the system" option). */
	theme: Theme
	/** Which variant of a master playlist to download (see shared/quality.ts). */
	defaultQuality: Quality
	/** Download from HTTPS servers with an invalid certificate (off: certificates are checked, D17). */
	allowInvalidCertificates: boolean
	/** How many on-demand downloads run at the same time; the rest wait in the queue. */
	maxConcurrentDownloads: number
	/** How many segments each on-demand download fetches at the same time. */
	connectionsPerDownload: number
	/** Seconds without any data after which a request is abandoned and the segment retried. */
	segmentTimeout: number
	/** How many times a failing segment is retried before the download stops as failed. */
	segmentRetries: number
}

/**
 * Persisted in <userData>/config.json.
 * TODO(bug D31): an invalid config.json makes this throw at startup (clearInvalidConfig is off).
 */
export const settings = new Store<Settings>({
	defaults: {
		SaveVideoDir: '',
		config_proxy: '',
		language: 'system',
		theme: 'light',
		defaultQuality: 'highest',
		allowInvalidCertificates: false,
		maxConcurrentDownloads: CONCURRENT_DOWNLOADS.default,
		connectionsPerDownload: CONNECTIONS_PER_DOWNLOAD.default,
		segmentTimeout: SEGMENT_TIMEOUT.default,
		segmentRetries: SEGMENT_RETRIES.default
	}
})

/** The saved theme, or light if config.json holds something else. */
export function getTheme(): Theme {
	const value = settings.get('theme')
	return isTheme(value) ? value : 'light'
}

/** The saved Default Quality, or "highest" if config.json holds something else. */
export function getDefaultQuality(): Quality {
	const value = settings.get('defaultQuality')
	return isQuality(value) ? value : 'highest'
}

/** The saved limit, or the default if config.json holds something out of range. */
export function getMaxConcurrentDownloads(): number {
	const value = settings.get('maxConcurrentDownloads')
	return isConcurrentDownloads(value) ? value : CONCURRENT_DOWNLOADS.default
}

/** The saved connections per download, or the default if config.json holds something out of range. */
export function getConnectionsPerDownload(): number {
	const value = settings.get('connectionsPerDownload')
	return isConnectionsPerDownload(value) ? value : CONNECTIONS_PER_DOWNLOAD.default
}

/** The saved segment timeout in seconds, or the default if config.json holds something out of range. */
export function getSegmentTimeout(): number {
	const value = settings.get('segmentTimeout')
	return isSegmentTimeout(value) ? value : SEGMENT_TIMEOUT.default
}

/** The saved retries per segment, or the default if config.json holds something out of range. */
export function getSegmentRetries(): number {
	const value = settings.get('segmentRetries')
	return isSegmentRetries(value) ? value : SEGMENT_RETRIES.default
}
