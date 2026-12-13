import epDe from 'element-plus/es/locale/lang/de'
import epEn from 'element-plus/es/locale/lang/en'
import epJa from 'element-plus/es/locale/lang/ja'
import epZhCn from 'element-plus/es/locale/lang/zh-cn'
import epZhHk from 'element-plus/es/locale/lang/zh-hk'
import { computed, ref } from 'vue'
import { createI18n, useI18n } from 'vue-i18n'
import de from '../../locale/de.json'
import en from '../../locale/en.json'
import ja from '../../locale/ja.json'
import zhCN from '../../locale/zh-CN.json'
import zhHK from '../../locale/zh-HK.json'
import { BASE_LOCALE, isLocale, type Locale, type MessageLeaves } from '../../shared/i18n'
import type { MessageParams } from '../../shared/types'
import { api } from './api'

export type MessageSchema = typeof en
/** Every valid message key ("taskList.newTask", ...). */
export type MessageKey = MessageLeaves<MessageSchema>

/** Typing every catalog as the English shape makes a missing key a compile error. */
const messages: Record<Locale, MessageSchema> = { en, 'zh-HK': zhHK, 'zh-CN': zhCN, ja, de }

/** Element Plus's own texts (empty states, close buttons, ...) follow the app language. */
const elementLocales = { en: epEn, 'zh-HK': epZhHk, 'zh-CN': epZhCn, ja: epJa, de: epDe }

/** The main process opens each page with ?lang=<locale>, so the first paint is already translated. */
function initialLocale(): Locale {
  const lang = new URLSearchParams(location.search).get('lang')
  return isLocale(lang) ? lang : BASE_LOCALE
}

const current = ref<Locale>(initialLocale())

export const i18n = createI18n<[MessageSchema], Locale, false>({
  legacy: false,
  locale: current.value,
  fallbackLocale: BASE_LOCALE,
  messages
})

export const elementLocale = computed(() => elementLocales[current.value])

export function setLocale(locale: Locale): void {
  current.value = locale
  i18n.global.locale.value = locale
  // Also picks the right CJK glyph variants (Traditional / Simplified / Japanese).
  document.documentElement.lang = locale
}

/** A translate function whose keys are checked at compile time (vue-i18n's own t() accepts any string). */
export type Translate = {
  (key: MessageKey, params?: MessageParams): string
  /** Plural messages ("one | many"): `count` picks the form and fills {count}. */
  (key: MessageKey, count: number): string
}

function wrap(t: (key: string, arg: MessageParams | number) => string): Translate {
  return ((key: MessageKey, arg?: MessageParams | number) => t(key, arg ?? {})) as Translate
}

/** Use in components (inside setup). Reactive: re-renders when the language changes. */
export function useT(): Translate {
  const { t } = useI18n()
  return wrap(t as (key: string, arg: MessageParams | number) => string)
}

/** Use outside components (e.g. composables that run on demand). */
export const translate: Translate = wrap(i18n.global.t as (key: string, arg: MessageParams | number) => string)

document.documentElement.lang = current.value
// The language can be changed from Settings; every window follows.
api.on('locale-changed', setLocale)
