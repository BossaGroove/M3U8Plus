import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { Segment } from 'm3u8-parser'
import type { CookieJar } from 'tough-cookie'
import { downloadToFile, errorCode, isCertificateError, isRateLimited, retryAfterMs } from '../http'
import { logger } from '../logger'
import { joinUri, originOf, parentUriOf, segmentFileName } from '../util'
import { KeyFormatError, type KeyStore } from './keys'
import { fileUrlFromPath, isFileUrl, pathFromFileUrl, resolveFileUri } from '../../shared/fileUrl'

export interface SegmentJobOptions {
	/** Position in the playlist (0-based): names the file. */
	idx: number
	/** Media sequence number (EXT-X-MEDIA-SEQUENCE + position): the IV when the key gives none. */
	sequence: number
	/** Task folder the segment is saved into. */
	dir: string
	/** Playlist URL (http(s) or file:///) that relative URIs resolve against. */
	url: string
	/** For local playlists whose segments are online: base URL to prepend. */
	urlPrefix?: string
	headers: Record<string, string>
	/** User-supplied hex key (32 chars) optionally followed by IV (to 64 chars). */
	myKeyIV?: string
	segment: Segment
	/** Aborted when the task is paused or deleted: requests stop at once. */
	signal: AbortSignal
	/** The download's cookies (set by its playlists), sent with segment requests. */
	jar?: CookieJar
	/** The download's keys, fetched once per key URI. */
	keys: KeyStore
	/** Called with each chunk's size as it arrives (download speed). */
	onBytes?: (bytes: number) => void
	/** The file to save as, instead of NNNNNN.ts (an fMP4 init section: initN.mp4). */
	fileName?: string
	/** Only these bytes of the resource (EXT-X-MAP BYTERANGE). Segments take theirs from EXT-X-BYTERANGE. */
	range?: { offset: number; length: number }
}

/**
 * done: NNNNNN.ts is complete. retry: this attempt failed, try again later (the
 * caller decides how often, from "Retries per Segment"). fatal: can never
 * succeed (a local file is missing). keyInvalid: the key can't be an AES-128 key,
 * so no segment can be decrypted. certificateInvalid: the server's HTTPS certificate
 * was refused (`certificateCode`). throttled: the server asks to slow down (HTTP 429; `retryAfterMs` if it said
 * how long); not a failed attempt. aborted: the task was paused or deleted.
 */
export type SegmentResult = 'done' | 'retry' | 'throttled' | 'fatal' | 'keyInvalid' | 'certificateInvalid' | 'aborted'

/**
 * Downloads (or copies) one segment into the task folder, decrypting it when the
 * playlist says it is encrypted. Each run() is one attempt.
 *
 * A file named NNNNNN.ts is always complete: downloads go to a temporary file
 * that is renamed only after the whole body arrived, and decrypted output is
 * written to a temporary file and renamed too. So an existing NNNNNN.ts is
 * reused (resume), and an interrupted segment simply has no NNNNNN.ts yet.
 */
export class SegmentJob {
	/** Attempts made so far (runs that got past the abort check). */
	attempts = 0
	/** Why the certificate was refused, after a certificateInvalid result. */
	certificateCode = ''
	/** How long the server asked to wait, after a throttled result (Retry-After), if it said. */
	retryAfterMs: number | undefined

	constructor(private readonly opts: SegmentJobOptions) {}

	async run(): Promise<SegmentResult> {
		const { idx, dir, url, headers, segment, signal } = this.opts
		if (signal.aborted) return 'aborted'
		this.attempts++
		const fileName = this.opts.fileName ?? segmentFileName(idx)
		const filePath = path.join(dir, fileName)
		const dlPath = path.join(dir, fileName + '.dl')
		try {
			// Downloaded or copied in an earlier run (or before a pause): reuse it.
			if (fs.existsSync(filePath)) return 'done'

			// fMP4 init sections (EXT-X-MAP) are separate jobs, see init.ts.
			const parentUri = parentUriOf(url)
			const uriTs = this.resolveSegmentUri(parentUri)
			if (uriTs === undefined) return 'fatal'
			logger.debug(`2 ${segment.uri} ${fileName}`)

			// Download (or copy) to "<name>.dl"; it only appears once complete.
			fs.rmSync(dlPath, { force: true })
			// A segment that is part of a bigger file (EXT-X-BYTERANGE; m3u8-parser fills in an offset left out, the
			// byte after the previous range) fetches only that part (D27: it fetched the whole file every time).
			const byterange = segment.byterange as { offset?: number; length: number } | undefined
			const range = this.opts.range ?? (byterange ? { offset: byterange.offset ?? 0, length: byterange.length } : undefined)
			try {
				if (isFileUrl(uriTs)) {
					// A local file: only its range, read in the background (D45: the whole file was copied for every
					// segment, blocking the app, then read into memory, which fails over 2 GiB).
					const temp = `${dlPath}.copy`
					const source = pathFromFileUrl(uriTs)
					if (range) await copyRange(source, temp, range)
					else await fs.promises.copyFile(source, temp)
					await fs.promises.rename(temp, dlPath)
				} else {
					const ranged = range ? { ...headers, Range: `bytes=${range.offset}-${range.offset + range.length - 1}` } : headers
					await downloadToFile(uriTs, dlPath, ranged, signal, this.opts.jar, this.opts.onBytes)
				}
				// A whole file where only a range was wanted (a server that ignores Range): keep the range, streamed rather
				// than read into memory (D45).
				const size = (await fs.promises.stat(dlPath)).size
				if (range && size >= range.offset + range.length && size !== range.length) {
					const temp = `${dlPath}.copy`
					await copyRange(dlPath, temp, range)
					await fs.promises.rename(temp, dlPath)
				}
			} catch (error) {
				if (signal.aborted) return 'aborted'
				logger.error(error)
				if (isRateLimited(error)) {
					// Asked to slow down: not one of the attempts Retries per Segment counts.
					this.attempts--
					this.retryAfterMs = retryAfterMs(error)
					return 'throttled'
				}
				return this.certificateRefused(error) ?? 'retry'
			}
			// An empty download is a failed attempt, never a segment (was D12).
			if (fs.statSync(dlPath).size <= 0) {
				fs.rmSync(dlPath, { force: true })
				return 'retry'
			}

			if (segment.key?.method == null) {
				fs.renameSync(dlPath, filePath)
				return 'done'
			}

			// Each segment's own key (a playlist can switch keys), fetched once per key URI by the download's KeyStore.
			// Only AES-128 gets here: loadPlaylist refuses other methods and DRM before anything downloads.
			let key: Buffer
			try {
				key = await this.key(parentUri)
			} catch (error) {
				fs.rmSync(dlPath, { force: true })
				if (signal.aborted) return 'aborted'
				logger.error(error)
				if (error instanceof KeyFormatError) return 'keyInvalid'
				return error instanceof MissingKeyFile ? 'fatal' : (this.certificateRefused(error) ?? 'retry')
			}

			try {
				const iv = this.iv()
				const decipher = crypto.createDecipheriv('aes-128-cbc', key, iv)
				const plain = Buffer.concat([decipher.update(fs.readFileSync(dlPath)), decipher.final()])
				const temp = `${filePath}.dec`
				fs.writeFileSync(temp, plain)
				fs.renameSync(temp, filePath)
				fs.rmSync(dlPath, { force: true })
				return 'done'
			} catch (error) {
				// A truncated or damaged download fails to decrypt (bad padding): discard it and
				// download again (was D13: silently missing). A wrong key fails every time.
				logger.error(error)
				fs.rmSync(dlPath, { force: true })
				fs.rmSync(`${filePath}.dec`, { force: true })
				return 'retry'
			}
		} catch (error) {
			if (signal.aborted) return 'aborted'
			logger.error(error)
			return 'retry'
		}
	}

	/** Absolute http(s) or file:/// URI of the segment, or undefined when a local file is missing. */
	private resolveSegmentUri(parentUri: string): string | undefined {
		const { url, urlPrefix, segment } = this.opts
		const uri = segment.uri
		if (/^http/.test(uri)) return uri
		// "//cdn.example.com/seg.ts" keeps the playlist's scheme, not its host (D54: it became https://host//cdn…).
		if (/^http/.test(url) && uri.startsWith('//')) return new URL(uri, url).href
		if (/^http/.test(url) && uri.startsWith('/')) {
			const origin = originOf(url)
			return origin ? origin + uri : joinUri(parentUri, uri)
		}
		if (/^http/.test(url)) return joinUri(parentUri, uri)
		if (isFileUrl(url) && !urlPrefix) {
			const local = pathFromFileUrl(resolveFileUri(uri, url))
			return fs.existsSync(local) ? fileUrlFromPath(local) : undefined
		}
		if (isFileUrl(url) && urlPrefix) return joinUri(urlPrefix, uri)
		return ''
	}

	/** certificateInvalid (noting the code) when `error` is a refused certificate: retrying can't help. */
	private certificateRefused(error: unknown): 'certificateInvalid' | undefined {
		if (!isCertificateError(error)) return undefined
		this.certificateCode = errorCode(error) ?? ''
		return 'certificateInvalid'
	}

	/** The segment's key: the user's custom key, or the playlist's (from the KeyStore). */
	private async key(parentUri: string): Promise<Buffer> {
		const { myKeyIV, keys, signal } = this.opts
		if (myKeyIV) return Buffer.from(myKeyIV.substring(0, 32), 'hex')
		return keys.get(this.resolveKeyUri(parentUri), signal)
	}

	/** Absolute http(s), file:/// or data: URI of the segment's key; throws MissingKeyFile when a local key is missing. */
	private resolveKeyUri(parentUri: string): string {
		const { url, urlPrefix, segment } = this.opts
		let keyUri = segment.key?.uri ?? ''
		if (/^data:/i.test(keyUri)) return keyUri

		if (/^http/.test(url) && keyUri.startsWith('//')) {
			// A protocol-relative key URI, as for segments (D54).
			keyUri = new URL(keyUri, url).href
		} else if (/^http/.test(url) && !/^http/.test(keyUri) && !keyUri.startsWith('/')) {
			keyUri = parentUri + keyUri
		} else if (/^http/.test(url) && keyUri.startsWith('/')) {
			const origin = originOf(url)
			keyUri = origin ? origin + keyUri : parentUri + keyUri
		} else if (isFileUrl(url) && !urlPrefix && !/^http/.test(keyUri)) {
			let local = pathFromFileUrl(resolveFileUri(keyUri, url))
			if (!fs.existsSync(local)) {
				// Try the bare file name next to the playlist, without folders or a query string.
				const name = keyUri.match(/([^\\/?]+)(\?|$)/i)?.[1]
				if (name) local = path.join(path.dirname(pathFromFileUrl(url)), name)
				if (!fs.existsSync(local)) throw new MissingKeyFile(local)
			}
			keyUri = fileUrlFromPath(local)
		} else if (isFileUrl(url) && urlPrefix && !/^http/.test(keyUri)) {
			keyUri = joinUri(urlPrefix, keyUri)
		}
		if (isFileUrl(keyUri) && !fs.existsSync(pathFromFileUrl(keyUri))) throw new MissingKeyFile(pathFromFileUrl(keyUri))
		return keyUri
	}

	/**
	 * The segment's IV: the user's (after their key), the playlist's, or else the media sequence number as a
	 * 128-bit big-endian integer, as HLS says (the position in the playlist used to be used instead: D2). The
	 * playlist's IV belongs to its key tag, so it also goes with a custom key typed without one (D42: the sequence
	 * number was used then, and the first 16 bytes of every segment came out wrong, as in D1).
	 */
	private iv(): Buffer {
		const { sequence, myKeyIV, segment } = this.opts
		if (myKeyIV && myKeyIV.length >= 64) return Buffer.from(myKeyIV.substring(myKeyIV.length - 32), 'hex')
		if (segment.key?.iv != null) return ivFromWords(segment.key.iv)
		return Buffer.from(sequence.toString(16).padStart(32, '0'), 'hex')
	}
}

/** A local playlist's key file isn't there: no attempt can succeed. */
class MissingKeyFile extends Error {
	constructor(file: string) {
		super(`key file not found: ${file}`)
	}
}

/**
 * The 16 IV bytes from m3u8-parser's four 32-bit words, most significant first, as written in the
 * playlist. (`Buffer.from(words.buffer)` would use the CPU's byte order, reversing each word on
 * every Mac and PC, so the first 16 bytes of each segment decrypted wrongly: bug D1.)
 */
function ivFromWords(words: Uint32Array): Buffer {
	const iv = Buffer.alloc(16)
	words.forEach((word, i) => iv.writeUInt32BE(word, i * 4))
	return iv
}

/** Copies bytes offset … offset + length − 1 of `source` to `dest`, streamed (any file size, nothing held in memory). */
async function copyRange(source: string, dest: string, range: { offset: number; length: number }): Promise<void> {
	await pipeline(fs.createReadStream(source, { start: range.offset, end: range.offset + range.length - 1 }), fs.createWriteStream(dest))
}
