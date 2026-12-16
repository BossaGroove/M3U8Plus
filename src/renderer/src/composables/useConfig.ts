import { ElMessage } from 'element-plus'
import { reactive, ref } from 'vue'
import { BASE_LOCALE } from '../../../shared/i18n'
import { normalizeProxy } from '../../../shared/proxy'
import {
	CONCURRENT_DOWNLOADS,
	CONNECTIONS_PER_DOWNLOAD,
	SEGMENT_RETRIES,
	SEGMENT_TIMEOUT,
	isConcurrentDownloads,
	isConnectionsPerDownload,
	isSegmentRetries,
	isSegmentTimeout,
	type ConfigDirReply
} from '../../../shared/types'
import { applyTheme } from '../theme'
import { api } from '../api'
import { setLocale, translate } from '../i18n'

export type TabName = 'download' | 'batch' | 'merge' | 'setting'

// Module-level state: shared by every component that calls useConfig().
const config = reactive<ConfigDirReply>({
	config_save_dir: '',
	config_ffmpeg: '',
	config_proxy: '',
	language: 'system',
	locale: BASE_LOCALE,
	systemLocale: BASE_LOCALE,
	theme: 'light',
	defaultQuality: 'highest',
	allowInvalidCertificates: false,
	startImmediately: true,
	maxConcurrentDownloads: CONCURRENT_DOWNLOADS.default,
	connectionsPerDownload: CONNECTIONS_PER_DOWNLOAD.default,
	segmentTimeout: SEGMENT_TIMEOUT.default,
	segmentRetries: SEGMENT_RETRIES.default
})
const activeTab = ref<TabName>('download')

// App menu → Settings… (Cmd+,) switches to the Settings tab.
api.on('show-settings', () => {
	activeTab.value = 'setting'
})

export function useConfig() {
	async function load(): Promise<void> {
		Object.assign(config, await api.invoke('config:get'))
	}

	/** True when a save folder is set; otherwise switches to the settings tab and says why. */
	function requireSaveDir(): boolean {
		if (config.config_save_dir) return true
		activeTab.value = 'setting'
		ElMessage({ type: 'error', message: translate('settings.saveDirRequired'), offset: 100, duration: 1000 })
		return false
	}

	async function chooseSaveDir(): Promise<void> {
		const updated = await api.invoke('dialog:choose-save-dir')
		if (updated) Object.assign(config, updated)
	}

	/** Saves the proxy ("host:port" gets http://); false, saving nothing, when it can't be an HTTP proxy (D34). */
	async function saveProxy(): Promise<boolean> {
		const proxy = normalizeProxy(config.config_proxy ?? '')
		if (proxy === null) return false
		config.config_proxy = proxy
		return (await api.invoke('config:set-proxy', proxy)) !== null
	}

	async function saveStartImmediately(): Promise<void> {
		config.startImmediately = await api.invoke('config:set-start-immediately', config.startImmediately === true)
	}

	async function saveAllowInvalidCertificates(): Promise<void> {
		config.allowInvalidCertificates = await api.invoke('config:set-allow-invalid-certificates', config.allowInvalidCertificates === true)
	}

	/** Saves the language choice; the main process applies it to every window. */
	async function saveLanguage(): Promise<void> {
		const reply = await api.invoke('config:set-language', config.language)
		config.locale = reply.locale
		setLocale(reply.locale)
	}

	/** Saves the theme; this page switches at once, the main process applies it everywhere else. */
	async function saveTheme(): Promise<void> {
		applyTheme(config.theme)
		config.theme = await api.invoke('config:set-theme', config.theme)
	}

	async function saveQuality(): Promise<void> {
		config.defaultQuality = await api.invoke('config:set-quality', config.defaultQuality)
	}

	/** Saves the number of simultaneous downloads; a cleared or invalid box goes back to the saved value. */
	async function saveMaxDownloads(): Promise<void> {
		const count: unknown = config.maxConcurrentDownloads
		if (isConcurrentDownloads(count)) config.maxConcurrentDownloads = await api.invoke('config:set-max-downloads', count)
		else config.maxConcurrentDownloads = (await api.invoke('config:get')).maxConcurrentDownloads
	}

	/** Saves the connections per download; a cleared or invalid box goes back to the saved value. */
	async function saveConnections(): Promise<void> {
		const count: unknown = config.connectionsPerDownload
		if (isConnectionsPerDownload(count)) config.connectionsPerDownload = await api.invoke('config:set-connections', count)
		else config.connectionsPerDownload = (await api.invoke('config:get')).connectionsPerDownload
	}

	/** Saves the segment timeout (seconds); a cleared or invalid box goes back to the saved value. */
	async function saveSegmentTimeout(): Promise<void> {
		const seconds: unknown = config.segmentTimeout
		if (isSegmentTimeout(seconds)) config.segmentTimeout = await api.invoke('config:set-segment-timeout', seconds)
		else config.segmentTimeout = (await api.invoke('config:get')).segmentTimeout
	}

	/** Saves the retries per segment; a cleared or invalid box goes back to the saved value. */
	async function saveSegmentRetries(): Promise<void> {
		const count: unknown = config.segmentRetries
		if (isSegmentRetries(count)) config.segmentRetries = await api.invoke('config:set-segment-retries', count)
		else config.segmentRetries = (await api.invoke('config:get')).segmentRetries
	}

	return { config, activeTab, load, requireSaveDir, chooseSaveDir, saveProxy, saveStartImmediately, saveAllowInvalidCertificates, saveLanguage, saveTheme, saveQuality, saveMaxDownloads, saveConnections, saveSegmentTimeout, saveSegmentRetries }
}
