import fs from 'node:fs'
import type { CookieJar } from 'tough-cookie'
import { fetchBuffer } from '../http'
import { isFileUrl, pathFromFileUrl } from '../../shared/fileUrl'

/** Key data that can't be an AES-128 key: the download can never succeed with it. */
export class KeyFormatError extends Error {
	constructor(readonly bytes: number) {
		super(`not an AES-128 key: ${bytes} bytes`)
	}
}

/** An AES-128 key from a key file: 16 bytes as they are, or 32 hex digits as text (blank space around allowed). */
export function parseKey(data: Buffer): Buffer {
	if (data.length === 16) return data
	const text = data.toString('latin1').trim()
	if (/^[0-9a-f]{32}$/i.test(text)) return Buffer.from(text, 'hex')
	throw new KeyFormatError(data.length)
}

/** The bytes of a data: URI (base64 or percent-encoded). */
function dataUri(uri: string): Buffer {
	const comma = uri.indexOf(',')
	const meta = uri.slice(5, comma)
	const payload = uri.slice(comma + 1)
	return /;base64$/i.test(meta) ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'latin1')
}

/**
 * The AES keys of one download run, by key URI. Each key is fetched once however many segments need it (it
 * used to be fetched by every segment job that found none, D32), and a playlist that switches keys gets each
 * segment's own key (one aes.key per task decrypted later segments with the first key, D3). Keys stay in memory;
 * a failed fetch isn't kept, so the segment's retry fetches it again.
 */
export class KeyStore {
	private readonly keys = new Map<string, Promise<Buffer>>()

	constructor(
		private readonly headers: Record<string, string>,
		private readonly jar?: CookieJar
	) {}

	/** The key at `uri` (http(s), file:/// or data:); rejects with KeyFormatError if it can't be an AES-128 key. */
	get(uri: string, signal?: AbortSignal): Promise<Buffer> {
		let key = this.keys.get(uri)
		if (!key) {
			key = this.load(uri, signal).then(parseKey)
			key.catch(() => this.keys.delete(uri))
			this.keys.set(uri, key)
		}
		return key
	}

	private async load(uri: string, signal?: AbortSignal): Promise<Buffer> {
		if (/^data:/i.test(uri)) return dataUri(uri)
		if (isFileUrl(uri)) return fs.readFileSync(pathFromFileUrl(uri))
		return fetchBuffer(uri, this.headers, this.jar, signal)
	}
}
