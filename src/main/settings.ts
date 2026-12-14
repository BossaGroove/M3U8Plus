import Store from 'electron-store'
import type { LanguageSetting } from '../shared/i18n'
import { CONCURRENT_DOWNLOADS, isConcurrentDownloads } from '../shared/types'

export interface Settings {
  /** Folder downloads and merged videos are saved to. */
  SaveVideoDir: string
  /** HTTP proxy URL, e.g. http://127.0.0.1:7890. Empty for none. */
  config_proxy: string
  /** UI language: a locale, or "system" to follow the OS. */
  language: LanguageSetting
  /** How many on-demand downloads run at the same time; the rest wait in the queue. */
  maxConcurrentDownloads: number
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
    maxConcurrentDownloads: CONCURRENT_DOWNLOADS.default
  }
})

/** The saved limit, or the default if config.json holds something out of range. */
export function getMaxConcurrentDownloads(): number {
  const value = settings.get('maxConcurrentDownloads')
  return isConcurrentDownloads(value) ? value : CONCURRENT_DOWNLOADS.default
}
