import fs from 'node:fs'
import { Parser, type Manifest } from 'm3u8-parser'
import type { CookieJar } from 'tough-cookie'
import { isFileUrl, pathFromFileUrl, resolveFileUri } from '../../shared/fileUrl'
import { matchVariant, pickVariant, type Quality } from '../../shared/quality'
import type { PlaylistVariant, TaskStatus, VideoTask } from '../../shared/types'
import { errorCode, errorStatus, fetchText } from '../http'
import { sleep } from '../util'
import { logger } from '../logger'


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

/** DRM key systems by KEYFORMAT. */
const DRM_SYSTEMS: [RegExp, string][] = [
	[/^com\.apple\.streamingkeydelivery$/i, 'FairPlay'],
	[/^urn:uuid:edef8ba9-79d6-4ace-a3c8-27dcd51d21ed$/i, 'Widevine'],
	[/^(com\.microsoft\.playready|urn:uuid:9a04f079-9840-4286-ab92-e65be0885f95)$/i, 'PlayReady']
]

/**
 * A playlist encrypted in a way the app can't (or won't) decrypt: DRM (FairPlay, Widevine, PlayReady) or a
 * method other than AES-128 (SAMPLE-AES, …). `status` is what a task shows.
 */
export class EncryptionError extends Error {
	constructor(readonly status: TaskStatus) {
		super(`unsupported encryption: ${JSON.stringify(status)}`)
	}
}

/** An attribute of a tag's attribute list (quoted or not). */
function attribute(list: string, name: string): string | undefined {
	const match = list.match(new RegExp(`(?:^|,)${name}=(?:"([^"]*)"|([^,]*))`, 'i'))
	return match ? (match[1] ?? match[2]) : undefined
}

/**
 * Why the playlist's encryption can't be handled, from its raw key tags (m3u8-parser drops DRM keys from the
 * segments, so the parsed playlist looked unencrypted and the still-encrypted data was saved: D3).
 */
export function encryptionProblem(body: string): EncryptionError | null {
	for (const line of body.split(/\r?\n/)) {
		const tag = line.match(/^#EXT-X-(?:SESSION-)?KEY:(.*)$/)
		if (!tag) continue
		const method = attribute(tag[1], 'METHOD')?.toUpperCase()
		if (!method || method === 'NONE') continue
		const keyFormat = attribute(tag[1], 'KEYFORMAT')
		const drm = keyFormat && keyFormat.toLowerCase() !== 'identity' ? (DRM_SYSTEMS.find(([pattern]) => pattern.test(keyFormat))?.[1] ?? keyFormat) : /^skd:/i.test(attribute(tag[1], 'URI') ?? '') ? 'FairPlay' : undefined
		if (drm) return new EncryptionError({ key: 'drmProtected', params: { system: drm } })
		if (method !== 'AES-128') return new EncryptionError({ key: 'encryptionUnsupported', params: { method } })
	}
	return null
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
	/** Prefer the variant with this resolution (an edited download keeps its quality); else `quality` picks. */
	match?: VideoTask['quality']
	/** Ends the requests (Stop, Delete) at once (D44: they ran to their end, retries and Retry-After included). */
	signal?: AbortSignal
	/**
	 * Edit: a master playlist must offer exactly `match` (the quality the download started with), else VariantMismatch;
	 * none is picked instead, and a local master is matched too rather than offered for picking (D43).
	 */
	requireMatch?: boolean
}

/**
 * Edit: the new master playlist doesn't offer the download's quality, or the download has none to match (it came from
 * one quality's playlist). Another quality's segments would mix with the ones on disk (D43).
 */
export class VariantMismatch extends Error {
	constructor(readonly quality?: VideoTask['quality']) {
		super('the master playlist has no variant matching the download')
	}
}

/** The variant Edit must take: the one matching `match`, or VariantMismatch. */
function requiredVariant<T extends { attributes: Record<string, unknown> }>(variants: readonly T[], match: VideoTask['quality'] | undefined): T {
	const variant = match ? matchVariant(variants, match) : undefined
	if (!variant) throw new VariantMismatch(match)
	return variant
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
	/** The variant a master playlist fetched over HTTP was followed to. */
	variant?: PlaylistVariant
	/** That variant's audio, when it's in a playlist of its own (EXT-X-MEDIA TYPE=AUDIO with a URI; D28). */
	audioUrl?: string
}

/** An EXT-X-MEDIA rendition as m3u8-parser gives it. */
interface Rendition {
	default?: boolean
	autoselect?: boolean
	uri?: string
}

/**
 * The audio track a variant should be downloaded with, when the master keeps its audio in a playlist of its own:
 * the group's DEFAULT track, else one marked AUTOSELECT, else the first. Undefined when the audio is in the video
 * (no group, or a track without a URI).
 */
function audioOf(master: Manifest, variant: PlaylistVariant): string | undefined {
	const group = variant.attributes.AUDIO
	if (typeof group !== 'string') return undefined
	const tracks = Object.values((master.mediaGroups?.AUDIO as Record<string, Record<string, Rendition>> | undefined)?.[group] ?? {})
	const track = tracks.find((t) => t.default) ?? tracks.find((t) => t.autoselect) ?? tracks[0]
	return track?.uri
}

/** A media playlist (no variants to follow): an audio track's (D28). */
export async function loadMediaPlaylist(src: string, headers: Record<string, string>, jar?: CookieJar, signal?: AbortSignal): Promise<{ url: string; manifest: Manifest }> {
	if (isFileUrl(src)) return { url: src, manifest: parsePlaylist(fs.readFileSync(pathFromFileUrl(src), 'utf8')) }
	const { body, url } = await fetchPlaylist(src, headers, jar, signal)
	return { url, manifest: parsePlaylist(body) }
}

/**
 * A playlist that won't change, downloaded as on-demand: ended (#EXT-X-ENDLIST) or declared VOD (a VOD playlist
 * without ENDLIST used to be recorded as live, D33). Anything else is recorded live.
 */
export const isVodPlaylist = (manifest: Manifest): boolean => manifest.endList === true || manifest.playlistType === 'VOD'

/** What the details panel shows of a chosen variant: its resolution and bandwidth, as far as the master lists them. */
export function variantQuality(variant: PlaylistVariant): NonNullable<VideoTask['quality']> {
	const { RESOLUTION: resolution, BANDWIDTH: bandwidth } = variant.attributes as { RESOLUTION?: { width?: number; height?: number }; BANDWIDTH?: number }
	return { ...(resolution?.width ? { width: resolution.width, height: resolution.height } : {}), ...(typeof bandwidth === 'number' ? { bandwidth } : {}) }
}

/** A variant URI made absolute against its master playlist (a proper file URL for local files). */
function resolveVariant(uri: string, masterUrl: string): string {
	if (/^[a-z][a-z\d+.-]*:/i.test(uri)) return uri
	if (isFileUrl(masterUrl)) return resolveFileUri(uri, masterUrl)
	return new URL(uri, masterUrl).toString()
}

/**
 * Parses a playlist after refusing encryption the app can't handle. A short IV (IV=0x1: HLS allows fewer than 32
 * hex digits) is padded first; m3u8-parser threw on it, failing the whole playlist.
 */
export function parsePlaylist(body: string): Manifest {
	const problem = encryptionProblem(body)
	if (problem) throw problem
	const parser = new Parser()
	parser.push(body.replace(/(IV=0x)([0-9a-f]{1,31})(?=[,\s]|$)/gim, (_match, prefix: string, hex: string) => prefix + hex.padStart(32, '0')))
	parser.end()
	return parser.manifest
}

/**
 * Fetches a playlist, retrying (1 s, then 2 s apart); throws a PlaylistError with the last status or error code.
 * `signal` ends it at once, rethrowing the abort.
 */
async function fetchPlaylist(url: string, headers: Record<string, string>, jar?: CookieJar, signal?: AbortSignal): Promise<{ body: string; url: string }> {
	let last: unknown
	for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
		if (attempt > 0) await sleep(1000 * attempt, signal)
		signal?.throwIfAborted()
		logger.info(`got ${url} index:${attempt}`)
		try {
			const result = await fetchText(url, headers, jar, signal)
			if (result.body) return result
		} catch (error) {
			if (signal?.aborted) throw error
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
 * When the chosen variant's audio is in a playlist of its own, `audioUrl` is that playlist (D28).
 */
export async function loadPlaylist(src: string, headers: Record<string, string>, options: LoadOptions): Promise<LoadedPlaylist> {
	if (isFileUrl(src)) {
		const manifest = parsePlaylist(fs.readFileSync(pathFromFileUrl(src), 'utf8'))
		if (manifest.segments.length || !manifest.playlists?.length) return { url: src, manifest }
		const variants = manifest.playlists.map((playlist) => ({ uri: resolveVariant(playlist.uri, src), attributes: playlist.attributes as Record<string, unknown> }))
		if (options.requireMatch) {
			const variant = requiredVariant(variants, options.match)
			const loaded = await loadPlaylist(variant.uri, headers, { ...options, requireMatch: false })
			return { ...loaded, masterUrl: src, variant: variant as PlaylistVariant }
		}
		return { url: src, manifest, variants, preferred: ((options.match && matchVariant(variants, options.match)) ?? pickVariant(variants, options.quality))?.uri }
	}

	if (options.variantUrl && options.variantUrl !== src) {
		// The master again, for the cookies it sets and for a fresh link to the same variant: the stored one may carry
		// a token that has expired (D59). The same variant is the one at the same path; anything else keeps the stored
		// link, so every segment still matches.
		const master = await fetchPlaylist(src, headers, options.jar, options.signal).catch(() => options.signal?.throwIfAborted())
		let variantUrl = options.variantUrl
		let audioUrl: string | undefined
		if (master) {
			const masterManifest = (() => {
				try {
					return parsePlaylist(master.body)
				} catch {
					return undefined
				}
			})()
			const pathOf = (uri: string): string => uri.split(/[?#]/)[0]
			const same = (masterManifest?.playlists as PlaylistVariant[] | undefined)?.find((variant) => pathOf(resolveVariant(variant.uri, master.url)) === pathOf(options.variantUrl ?? ''))
			if (masterManifest && same) {
				variantUrl = resolveVariant(same.uri, master.url)
				const audio = audioOf(masterManifest, same)
				audioUrl = audio ? resolveVariant(audio, master.url) : undefined
			}
		}
		const { body, url } = await fetchPlaylist(variantUrl, headers, options.jar, options.signal)
		return { url, manifest: parsePlaylist(body), masterUrl: src, ...(audioUrl ? { audioUrl } : {}) }
	}

	let { body, url } = await fetchPlaylist(src, headers, options.jar, options.signal)
	let manifest = parsePlaylist(body)
	let masterUrl: string | undefined
	let chosen: PlaylistVariant | undefined
	let audioUrl: string | undefined
	for (let hops = 0; !manifest.segments.length && manifest.playlists?.length && hops < MAX_VARIANT_HOPS; hops++) {
		const variants = manifest.playlists as PlaylistVariant[]
		const variant = options.requireMatch ? requiredVariant(variants, options.match) : ((options.match && matchVariant(variants, options.match)) ?? pickVariant(variants, options.quality))
		if (!variant) break
		chosen = variant
		masterUrl ??= src
		const audio = audioOf(manifest, variant)
		audioUrl = audio ? resolveVariant(audio, url) : undefined
		const next = resolveVariant(variant.uri, url)
		logger.info(`variant ${variant.uri} (quality ${options.quality}) -> ${next}`)
		;({ body, url } = await fetchPlaylist(next, headers, options.jar, options.signal))
		manifest = parsePlaylist(body)
	}
	return { url, manifest, ...(masterUrl ? { masterUrl } : {}), ...(chosen ? { variant: chosen } : {}), ...(audioUrl ? { audioUrl } : {}) }
}
