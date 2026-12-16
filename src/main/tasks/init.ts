import fs from 'node:fs'
import path from 'node:path'
import type { Segment } from 'm3u8-parser'
import type { CookieJar } from 'tough-cookie'
import { logger } from '../logger'
import { sleep } from '../util'
import type { KeyStore } from './keys'
import { SegmentJob, type SegmentResult } from './segment'

/**
 * fMP4 / CMAF streams (D26): segments are fragments that only play after their init section, given by EXT-X-MAP
 * (a URI, maybe a byte range, maybe encrypted with the key in effect where the tag appears). The init sections are
 * downloaded before the segments, as initN.mp4 in the task folder (kept for a resume), and the merge writes each one
 * ahead of the segments that use it. A plain MPEG-TS playlist has none, and nothing changes for it.
 */

/** EXT-X-MAP as m3u8-parser gives it: its types leave out the key in effect where the tag appears, which it sets. */
type SegmentMap = { uri: string; byterange?: { offset?: number; length: number }; key?: Segment['key'] }

export interface InitSections {
	/** Each distinct init section, in playlist order. */
	maps: SegmentMap[]
	/** For each segment, the index in `maps` of its init section, or -1 (none). */
	of: number[]
}

/** The file an init section is saved as; a separate audio track's have the prefix "a" (D28). */
export const initFileName = (n: number, prefix = ''): string => `${prefix}init${n + 1}.mp4`

/** The same init section: same URI and byte range. */
export const mapId = (map: SegmentMap): string => `${map.uri}|${map.byterange?.offset ?? ''}|${map.byterange?.length ?? ''}`

/** The init sections a playlist's segments need. */
export function initSections(segments: readonly Segment[]): InitSections {
	const maps: SegmentMap[] = []
	const ids: string[] = []
	const of = segments.map((segment) => {
		const map = segment.map as SegmentMap | undefined
		if (!map?.uri) return -1
		const id = mapId(map)
		let n = ids.indexOf(id)
		if (n < 0) {
			n = ids.push(id) - 1
			maps.push(map)
		}
		return n
	})
	return { maps, of }
}

export interface InitJobOptions {
	dir: string
	/** The media playlist's URL (after redirects): relative init URIs resolve against it. */
	url: string
	urlPrefix?: string
	headers: Record<string, string>
	myKeyIV?: string
	signal: AbortSignal
	jar?: CookieJar
	keys: KeyStore
	/** Media sequence number of the first segment that uses the section: its IV when the key gives none. */
	sequence: number
	/** File name prefix: "a" for a separate audio track. */
	prefix?: string
}

/**
 * Downloads init section `n` into the task folder (kept if it's there already), decrypting it when a key applies.
 * Up to three attempts, a second apart. Returns the last attempt's result, and the code of a refused certificate.
 */
export async function fetchInit(map: SegmentMap, n: number, options: InitJobOptions): Promise<{ result: SegmentResult; certificateCode: string }> {
	const segment = { uri: map.uri, duration: 0, ...(map.key ? { key: map.key } : {}) } as Segment
	const job = new SegmentJob({
		...options,
		idx: -1,
		segment,
		fileName: initFileName(n, options.prefix),
		...(map.byterange ? { range: { offset: map.byterange.offset ?? 0, length: map.byterange.length } } : {})
	})
	let result: SegmentResult = 'retry'
	for (let attempt = 1, throttles = 0; attempt <= 3; attempt++) {
		result = await job.run()
		// Asked to slow down (429): wait as asked, without counting it, up to ten times.
		if (result === 'throttled' && throttles++ < 10) {
			attempt--
			await sleep(job.retryAfterMs ?? 2000 * throttles, options.signal)
			if (options.signal.aborted) return { result: 'aborted', certificateCode: '' }
			continue
		}
		if (result !== 'retry') break
		logger.info(`init section ${n + 1}: attempt ${attempt} failed`)
		// Stoppable, like the requests (D44).
		await sleep(1000 * attempt, options.signal)
		if (options.signal.aborted) return { result: 'aborted', certificateCode: '' }
	}
	return { result, certificateCode: job.certificateCode }
}

/** The status a download or recording stops with when its init section can't be had. */
export function initRefusal(fetched: { result: SegmentResult; certificateCode: string }): { key: 'keyInvalid' } | { key: 'certificateInvalid'; params: { code: string } } | { key: 'initFailed' } {
	if (fetched.result === 'keyInvalid') return { key: 'keyInvalid' }
	if (fetched.result === 'certificateInvalid') return { key: 'certificateInvalid', params: { code: fetched.certificateCode } }
	return { key: 'initFailed' }
}

/** Where init section `n` is in a task folder. */
export const initPath = (dir: string, n: number, prefix = ''): string => path.join(dir, initFileName(n, prefix))

/**
 * Whether a track's init sections (initN.mp4 in its folder) differ in content. One ffmpeg input takes one: a second
 * that differs (an ad break from another encoder, a format change) is skipped by ffmpeg ("duplicated MOOV Atom"), and
 * the fragments after it come out broken (D58: 4 s of an 8 s video, decode errors), even at the same resolution.
 * Several URIs with the same bytes are fine.
 */
export function initsDiffer(dir: string, count: number, prefix = ''): boolean {
	const first = count > 1 ? fs.readFileSync(initPath(dir, 0, prefix)) : undefined
	for (let n = 1; first && n < count; n++) if (!fs.readFileSync(initPath(dir, n, prefix)).equals(first)) return true
	return false
}
