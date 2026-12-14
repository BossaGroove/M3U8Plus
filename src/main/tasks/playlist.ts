import fs from 'node:fs'
import path from 'node:path'
import { Parser, type Manifest } from 'm3u8-parser'
import type { CookieJar } from 'tough-cookie'
import { pickVariant, type Quality } from '../../shared/quality'
import type { PlaylistVariant } from '../../shared/types'
import { errorCode, errorStatus, fetchText } from '../http'
import { logger } from '../logger'

export const isFileUrl = (url: string): boolean => /^file:\/\/\//.test(url)
// TODO(bug D18): string stripping instead of fileURLToPath; relies on the UI's four-slash file:/// URLs on macOS.
export const fileUrlToPath = (url: string): string => url.replace(/^file:\/\/\//, '')

/** Guards against master playlists that (directly or indirectly) point at themselves. */
const MAX_VARIANT_HOPS = 5
/** Tries per playlist URL before giving up. */
const ATTEMPTS = 3

/** A playlist that couldn't be fetched: the HTTP status the server answered with, or the network error code. */
export class PlaylistError extends Error {
	constructor(
		readonly url: string,
		readonly status?: number,
		readonly code?: string
	) {
		super(`playlist failed (${status ? `HTTP ${status}` : (code ?? 'no response')}): ${url}`)
	}
}

export interface LoadOptions {
	/** Which variant of a master playlist to download (Settings → Default Quality). */
	quality: Quality
	/** Keeps the cookies servers set and sends them back (one jar per download). */
	jar?: CookieJar
	/**
	 * A variant chosen earlier (a resumed download): the master is fetched again for its cookies,
	 * then this variant is loaded whatever the quality setting says now, so all segments match.
	 */
	variantUrl?: string
}

export interface LoadedPlaylist {
	/** The media playlist that was parsed (after redirects); segment URIs resolve against it. */
	url: string
	manifest: Manifest
	/** The master playlist it was chosen from, if `src` was one. */
	masterUrl?: string
	/** A local master playlist's variants (absolute URIs) and the one the quality setting picks. */
	variants?: PlaylistVariant[]
	preferred?: string
}

/** A variant URI made absolute against its master playlist (keeps the app's file:/// form for local files). */
function resolveVariant(uri: string, masterUrl: string): string {
	if (/^[a-z][a-z\d+.-]*:/i.test(uri)) return uri
	if (isFileUrl(masterUrl)) return `file:///${path.join(path.dirname(fileUrlToPath(masterUrl)), uri)}`
	return new URL(uri, masterUrl).toString()
}

function parse(body: string): Manifest {
	const parser = new Parser()
	parser.push(body)
	parser.end()
	return parser.manifest
}

/** Fetches a playlist, retrying; throws a PlaylistError with the last status or error code. */
async function fetchPlaylist(url: string, headers: Record<string, string>, jar?: CookieJar): Promise<{ body: string; url: string }> {
	let last: unknown
	for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
		logger.info(`got ${url} index:${attempt}`)
		try {
			const result = await fetchText(url, headers, jar)
			if (result.body) return result
		} catch (error) {
			last = error
			logger.error(error)
		}
	}
	throw new PlaylistError(url, errorStatus(last), errorCode(last))
}

/**
 * Loads and parses a playlist from a URL or a file:/// path.
 *
 * A master playlist fetched over HTTP is followed to the variant the quality setting picks
 * (`pickVariant`), so `url` is the media playlist that was finally parsed. A local master playlist
 * is returned as is, with its variants, for the quality picker in the New Download dialog.
 * TODO(bug D28): separate audio renditions (EXT-X-MEDIA TYPE=AUDIO) are ignored.
 */
export async function loadPlaylist(src: string, headers: Record<string, string>, options: LoadOptions): Promise<LoadedPlaylist> {
	if (isFileUrl(src)) {
		const manifest = parse(fs.readFileSync(fileUrlToPath(src), 'utf8'))
		if (manifest.segments.length || !manifest.playlists?.length) return { url: src, manifest }
		const variants = manifest.playlists.map((playlist) => ({ uri: resolveVariant(playlist.uri, src), attributes: playlist.attributes as Record<string, unknown> }))
		return { url: src, manifest, variants, preferred: pickVariant(variants, options.quality)?.uri }
	}

	if (options.variantUrl && options.variantUrl !== src) {
		// The master again, for the cookies it sets; the variant itself is fixed.
		await fetchPlaylist(src, headers, options.jar).catch(() => undefined)
		const { body, url } = await fetchPlaylist(options.variantUrl, headers, options.jar)
		return { url, manifest: parse(body), masterUrl: src }
	}

	let { body, url } = await fetchPlaylist(src, headers, options.jar)
	let manifest = parse(body)
	let masterUrl: string | undefined
	for (let hops = 0; !manifest.segments.length && manifest.playlists?.length && hops < MAX_VARIANT_HOPS; hops++) {
		const variant = pickVariant(manifest.playlists as PlaylistVariant[], options.quality)
		if (!variant) break
		masterUrl ??= src
		const next = resolveVariant(variant.uri, url)
		logger.info(`variant ${variant.uri} (quality ${options.quality}) -> ${next}`)
		;({ body, url } = await fetchPlaylist(next, headers, options.jar))
		manifest = parse(body)
	}
	return { url, manifest, ...(masterUrl ? { masterUrl } : {}) }
}
