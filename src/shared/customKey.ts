/**
 * New Download → Custom Key: an AES-128 key as 32 hex digits, or 64 (the key, then the IV). Blank space around it
 * and letter case don't matter. Empty = use the playlist's key.
 */
export function normalizeCustomKey(raw: string): string {
	return raw.trim().toLowerCase()
}

/** Whether a normalized custom key is empty or well-formed. */
export function isCustomKey(key: string): boolean {
	return key === '' || /^[0-9a-f]{32}([0-9a-f]{32})?$/.test(key)
}
