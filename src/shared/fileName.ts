import type { Problem } from './types'

/**
 * File names the user types (New Download, batch lines). The name is used as is for the
 * task's folder and its video (`<name>.mp4`), so a name the system can't store is rejected,
 * never altered (upstream silently stripped spaces, dots and punctuation: bug D16).
 */

/** Longest name in UTF-8 bytes: file systems allow 255, and ".mp4" is added. */
export const FILE_NAME_MAX_BYTES = 250

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/
/** macOS (and Linux) can't store "/"; Finder doesn't allow ":" (the old path separator). */
const MAC_BAD = /[/:]/
const WINDOWS_BAD = /[\\/:*?"<>|]/
// Every name Windows reserves, with or without an extension: COM0 / LPT0, the superscript digits and the console names
// too (D67).
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3]|conin\$|conout\$)(\..*)?$/i

/** Trims the name and drops a typed ".mp4" (it is added anyway). */
export function normalizeFileName(raw: string): string {
	return raw.trim().replace(/\.mp4$/i, '').trim()
}

/** Why the (normalized, non-empty) name can't be used, or null. `windows` adds Windows' rules. */
export function fileNameProblem(name: string, windows: boolean): Problem | null {
	if (CONTROL.test(name)) return { key: 'controlChar' }
	const bad = name.match(windows ? WINDOWS_BAD : MAC_BAD)
	if (bad) return { key: 'badChar', params: { char: bad[0] } }
	if (name.startsWith('.')) return { key: 'leadingDot' }
	if (windows && /[. ]$/.test(name)) return { key: 'trailingDot' }
	if (windows && WINDOWS_RESERVED.test(name)) return { key: 'reservedName', params: { name } }
	if (new TextEncoder().encode(name).length > FILE_NAME_MAX_BYTES) return { key: 'tooLong' }
	return null
}

/** Compares names the way the file system does: APFS and NTFS ignore case and Unicode normalization. */
export function nameKey(name: string): string {
	return name.normalize('NFC').toLowerCase()
}
