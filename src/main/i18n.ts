import { app } from 'electron'
import de from '../locale/de.json'
import en from '../locale/en.json'
import ja from '../locale/ja.json'
import zhCN from '../locale/zh-CN.json'
import zhHK from '../locale/zh-HK.json'
import { BASE_LOCALE, detectLocale, type LanguageSetting, type Locale, type MessageLeaves } from '../shared/i18n'
import type { MessageParams } from '../shared/types'

// Translations for text the main process shows itself (tray menu, native dialogs,
// right-click menu). The UI has its own vue-i18n instance over the same files.

type Messages = typeof en

/** Typing every catalog as the English shape makes a missing key a compile error. */
const catalogs: Record<Locale, Messages> = { en, 'zh-HK': zhHK, 'zh-CN': zhCN, ja, de }

export type MessageKey = MessageLeaves<Messages>

let current: Locale = BASE_LOCALE

/** The supported language closest to the OS's preferred languages. */
export function systemLocale(): Locale {
  return detectLocale(app.getPreferredSystemLanguages())
}

/** Resolves a Settings choice to a locale and makes it current. "system" follows the OS languages. */
export function applyLanguage(setting: LanguageSetting): Locale {
  current = setting === 'system' ? systemLocale() : setting
  return current
}

export function currentLocale(): Locale {
  return current
}

function lookup(messages: Messages, key: string): string | undefined {
  let node: unknown = messages
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined
    node = (node as Record<string, unknown>)[part]
  }
  return typeof node === 'string' ? node : undefined
}

/**
 * Translates `key` into the current language (falling back to English), replacing
 * {name} placeholders that appear in `params`. Placeholders without a value are left
 * as-is, because some libraries fill them in themselves (e.g. "{selection}").
 */
export function t(key: MessageKey, params?: MessageParams): string {
  const message = lookup(catalogs[current], key) ?? lookup(catalogs[BASE_LOCALE], key) ?? key
  if (!params) return message
  return message.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match))
}
