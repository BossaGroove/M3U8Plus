// Languages the app ships. English is the base language and the fallback for any
// missing message. Messages live in src/locale/<locale>.json.

import de from '../locale/de.json'
import en from '../locale/en.json'
import ja from '../locale/ja.json'
import zhCN from '../locale/zh-CN.json'
import zhHK from '../locale/zh-HK.json'

export const LOCALES = ['en', 'zh-HK', 'zh-CN', 'ja', 'de'] as const
export type Locale = (typeof LOCALES)[number]

/** What the user picked in Settings: a locale, or follow the system language. */
export type LanguageSetting = 'system' | Locale

export const BASE_LOCALE: Locale = 'en'

/**
 * Each language's own name (meta.name in its locale file), shown in the language
 * picker regardless of the UI language.
 */
export const LOCALE_NAMES: Record<Locale, string> = {
	en: en.meta.name,
	'zh-HK': zhHK.meta.name,
	'zh-CN': zhCN.meta.name,
	ja: ja.meta.name,
	de: de.meta.name
}

/** Dotted paths of all string leaves of a message catalog, e.g. "native.dialog.chooseM3u8". */
export type MessageLeaves<T, Prefix extends string = ''> = {
	[K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : MessageLeaves<T[K], `${Prefix}${K}.`>
}[keyof T & string]

export function isLocale(value: unknown): value is Locale {
	return typeof value === 'string' && (LOCALES as readonly string[]).includes(value)
}

export function isLanguageSetting(value: unknown): value is LanguageSetting {
	return value === 'system' || isLocale(value)
}

/**
 * Picks the first supported language from the system's preferred languages
 * (BCP 47 tags such as "zh-Hant-HK", "ja-JP", "en-GB"). Chinese goes by its script:
 * Traditional (Hant) in any region is zh-HK, Simplified (Hans) is zh-CN, so
 * "zh-Hans-HK" (Simplified, region Hong Kong) is zh-CN; only a tag without a script
 * goes by its region (TW, HK, MO: zh-HK). Cantonese ("yue-Hant-HK") is Chinese too
 * (D64: the region won over the script, and Cantonese got English). Falls back to English.
 */
export function detectLocale(preferred: readonly string[]): Locale {
	for (const tag of preferred) {
		const parts = tag.toLowerCase().split(/[-_]/)
		const [language] = parts
		if (language === 'zh' || language === 'yue') {
			if (parts.includes('hant')) return 'zh-HK'
			if (parts.includes('hans')) return 'zh-CN'
			return language === 'yue' || parts.some((part) => part === 'tw' || part === 'hk' || part === 'mo') ? 'zh-HK' : 'zh-CN'
		}
		if (language === 'ja') return 'ja'
		if (language === 'de') return 'de'
		if (language === 'en') return 'en'
	}
	return BASE_LOCALE
}
