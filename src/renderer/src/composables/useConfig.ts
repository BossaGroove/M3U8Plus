import { ElMessage } from 'element-plus'
import { reactive, ref } from 'vue'
import type { ConfigDirReply } from '../../../shared/types'
import { api } from '../api'

export type TabName = 'download' | 'batch' | 'merge' | 'setting'

// Module-level state: shared by every component that calls useConfig().
const config = reactive<ConfigDirReply>({ config_save_dir: '', config_ffmpeg: '', config_proxy: '' })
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
    ElMessage({ type: 'error', message: '请先设置存储路径，再开始下载视频', offset: 100, duration: 1000 })
    return false
  }

  async function chooseSaveDir(): Promise<void> {
    const updated = await api.invoke('dialog:choose-save-dir')
    if (updated) Object.assign(config, updated)
  }

  async function saveProxy(): Promise<void> {
    await api.invoke('config:set-proxy', config.config_proxy ?? '')
  }

  return { config, version, activeTab, load, requireSaveDir, chooseSaveDir, saveProxy }
}
