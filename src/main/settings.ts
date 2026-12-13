import Store from 'electron-store'
import type { LanguageSetting } from '../shared/i18n'

export interface Settings {
  /** Folder downloads and merged videos are saved to. */
  SaveVideoDir: string
  /** HTTP proxy URL, e.g. http://127.0.0.1:7890. Empty for none. */
  config_proxy: string
  /** UI language: a locale, or "system" to follow the OS. */
  language: LanguageSetting
}

/** Persisted in <userData>/config.json. */
export const settings = new Store<Settings>({
  defaults: {
    SaveVideoDir: '',
    config_proxy: '',
    language: 'system'
  }
})
