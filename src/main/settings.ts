import path from 'node:path'
import { app } from 'electron'
import Store, { type Options } from 'electron-store'
import { isLanguageSetting, type LanguageSetting } from '../shared/i18n'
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
import { normalizeProxy } from '../shared/proxy'
import { isQuality, type Quality } from '../shared/quality'
import { setAsideDamaged } from './recovery'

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
	/** New downloads start right away; off: they're only added to the list (Not started) until Start. */
	startImmediately: boolean
	/** How many on-demand downloads run at the same time; the rest wait in the queue. */
	maxConcurrentDownloads: number
	/** How many segments each on-demand download fetches at the same time. */
	connectionsPerDownload: number
	/** Seconds without any data after which a request is abandoned and the segment retried. */
	segmentTimeout: number
	/** How many times a failing segment is retried before the download stops as failed. */
	segmentRetries: number
	/** Software Update: check at launch and once a day. */
	updateAutoCheck: boolean
	/** Software Update: download a found update in the background and install it when the app quits. */
	updateAutoInstall: boolean
	/** Software Update: offer beta versions (GitHub pre-releases) too. */
	updateBeta: boolean
	/** When the last update check finished ("yyyy-mm-dd HH:MM:ss"), '' if never. */
	updateLastChecked: string
	/** The version Skip This Version was chosen for, '' for none. */
	updateSkipped: string
}

const options: Options<Settings> = {
	defaults: {
		SaveVideoDir: '',
		config_proxy: '',
		language: 'system',
		theme: 'light',
		defaultQuality: 'highest',
		allowInvalidCertificates: false,
		startImmediately: true,
		maxConcurrentDownloads: CONCURRENT_DOWNLOADS.default,
		connectionsPerDownload: CONNECTIONS_PER_DOWNLOAD.default,
		segmentTimeout: SEGMENT_TIMEOUT.default,
		segmentRetries: SEGMENT_RETRIES.default,
		updateAutoCheck: true,
		updateAutoInstall: false,
		updateBeta: false,
		updateLastChecked: '',
		updateSkipped: ''
	}
}

/**
 * The store, from <userData>/config.json. A file that isn't valid JSON used to stop the app before any window
 * opened (D31): it's moved aside (config.corrupt-<time>.json, the window says so) and the defaults are used.
 */
function openSettings(): Store<Settings> {
	try {
		return new Store<Settings>(options)
	} catch (error) {
		if (!(error instanceof SyntaxError)) throw error
		setAsideDamaged('settings', path.join(app.getPath('userData'), 'config.json'))
		return new Store<Settings>(options)
	}
}

export const settings = openSettings()

/** The saved theme, or light if config.json holds something else. */
export function getTheme(): Theme {
	const value = settings.get('theme')
	return isTheme(value) ? value : 'light'
}

/**
 * The save folder: the one chosen in Settings, else the system's Downloads folder. Without a choice, task folders
 * used to go to <app path>/download, inside the app bundle when packaged (D22).
 */
/**
 * The save folder: the chosen one, else the Downloads folder. Read with a check, like the other settings: a
 * hand-edited config.json with something else there broke every add and the folder picker (D63).
 */
export function getSaveDir(): string {
	const saved: unknown = settings.get('SaveVideoDir')
	return typeof saved === 'string' && path.isAbsolute(saved) ? saved : app.getPath('downloads')
}

/** The Language setting, or "system" if config.json holds something else (D63: it became the main process's locale). */
export function getLanguage(): LanguageSetting {
	const saved: unknown = settings.get('language')
	return isLanguageSetting(saved) ? saved : 'system'
}

/** The proxy as saved, for the Settings field ('' if config.json holds something that isn't text). */
export function getProxyText(): string {
	const saved: unknown = settings.get('config_proxy')
	return typeof saved === 'string' ? saved : ''
}

/** Whether new downloads start right away (on unless switched off). */
export const getStartImmediately = (): boolean => settings.get('startImmediately') !== false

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

/**
 * The HTTP proxy to use, '' for none: the saved value read as the window reads it ("host:port" is http://), so a
 * value saved by 1.0.0 or edited by hand can't break the launch (D34); one that can't be a proxy is not used.
 */
export function getProxy(): string {
	const saved: unknown = settings.get('config_proxy')
	return (typeof saved === 'string' && normalizeProxy(saved)) || ''
}
