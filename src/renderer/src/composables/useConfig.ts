import { ElMessage } from 'element-plus'
import { reactive, ref } from 'vue'
import { BASE_LOCALE } from '../../../shared/i18n'
import { CONCURRENT_DOWNLOADS, CONNECTIONS_PER_DOWNLOAD, isConcurrentDownloads, isConnectionsPerDownload, type ConfigDirReply } from '../../../shared/types'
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
  maxConcurrentDownloads: CONCURRENT_DOWNLOADS.default,
  connectionsPerDownload: CONNECTIONS_PER_DOWNLOAD.default
})
const version = ref('')
const activeTab = ref<TabName>('download')

export function useConfig() {
  async function load(): Promise<void> {
    const [cfg, ver] = await Promise.all([api.invoke('config:get'), api.invoke('app:get-version')])
    Object.assign(config, cfg)
    version.value = ver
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

  async function saveProxy(): Promise<void> {
    await api.invoke('config:set-proxy', config.config_proxy ?? '')
  }

  /** Saves the language choice; the main process applies it to every window. */
  async function saveLanguage(): Promise<void> {
    const reply = await api.invoke('config:set-language', config.language)
    config.locale = reply.locale
    setLocale(reply.locale)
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

  return { config, version, activeTab, load, requireSaveDir, chooseSaveDir, saveProxy, saveLanguage, saveMaxDownloads, saveConnections }
}
