import fs from 'node:fs'
import { pipeline } from 'node:stream/promises'
import got, { HTTPError, RequestError, type Agents, type OptionsInit, type Response } from 'got'
import { HttpProxyAgent, HttpsProxyAgent } from 'hpagent'
import type { CookieJar } from 'tough-cookie'
import { logger } from './logger'

/**
 * "Segment Timeout": a request fails when no data arrives for this long, while
 * connecting, waiting for the response, or during the body. There is no limit
 * on the total time, so a slow segment that keeps receiving data is never cut
 * off. (It used to be 10 minutes of silence plus a 10-minute total limit: D20.)
 */
let timeoutMs = 30_000

export function setRequestTimeout(seconds: number): void {
	timeoutMs = seconds * 1000
}

let agents: Agents | undefined

/**
 * HTTPS certificates are checked (upstream turned the check off for every request, so downloads could be read or
 * changed in transit: D17). Settings → Allow Invalid Certificates turns it off, for hosts with broken certificates.
 */
let allowInvalidCertificates = false

export function setAllowInvalidCertificates(allow: boolean): void {
	allowInvalidCertificates = allow
}

/** Whether a failed request was refused because of the server's certificate. */
export function isCertificateError(error: unknown): boolean {
	return isCertificateCode(errorCode(error))
}

/** Whether a network error code is a certificate problem (self-signed, expired, wrong host, unknown issuer…). */
export function isCertificateCode(code: string | undefined): boolean {
	return code != null && /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER|HOSTNAME_MISMATCH|INVALID_CA/.test(code)
}

/** Routes all downloads through an HTTP proxy, or directly when `proxy` is empty. */
export function setProxy(proxy: string | undefined): void {
	if (!proxy) {
		agents = undefined
		return
	}
	const options = {
		keepAlive: true,
		keepAliveMsecs: 1000,
		maxSockets: 256,
		maxFreeSockets: 256,
		scheduling: 'lifo' as const,
		proxy
	}
	try {
		agents = { http: new HttpProxyAgent(options), https: new HttpsProxyAgent(options) }
	} catch (error) {
		// Never fatal (D34: a throw here at launch skipped restoring tasks and the updater). The value isn't logged:
		// it may hold a password.
		logger.error(`the HTTP proxy can't be used (${error instanceof Error ? error.message : String(error)}); downloading directly`)
		agents = undefined
	}
}

/**
 * Sent unless the user's headers set a User-Agent: the Chrome this app is built on, as Chrome
 * reports itself (frozen OS version, minor versions zeroed). Some servers refuse unknown clients,
 * and got's own ("got (https://github.com/sindresorhus/got)") is one of them.
 */
export const BROWSER_USER_AGENT = `Mozilla/5.0 (${
	process.platform === 'win32' ? 'Windows NT 10.0; Win64; x64' : 'Macintosh; Intel Mac OS X 10_15_7'
}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${(process.versions.chrome ?? '0').split('.')[0]}.0.0.0 Safari/537.36`

/**
 * `jar` keeps the cookies servers set (a master playlist often sets a session cookie) and sends
 * them back on the following requests of the same download, as a browser would.
 */
function requestOptions(headers: Record<string, string>, jar?: CookieJar): OptionsInit {
	const hasUserAgent = Object.keys(headers).some((name) => name.toLowerCase() === 'user-agent')
	return {
		headers: hasUserAgent ? headers : { 'user-agent': BROWSER_USER_AGENT, ...headers },
		timeout: { connect: timeoutMs, response: timeoutMs, socket: timeoutMs },
		...(agents ? { agent: agents } : {}),
		...(jar ? { cookieJar: jar } : {}),
		https: { rejectUnauthorized: !allowInvalidCertificates }
	}
}

/**
 * got's own retries (network errors, 408/429/5xx) for playlists and keys: two, waiting at most 10 s for a
 * Retry-After. Without the cap got waited out any Retry-After ("600": ten minutes per try), with Stop and Delete
 * unable to end it (D44); a longer one fails the request, and the caller's own retries take over.
 */
const RETRY = { limit: 2, maxRetryAfter: 10_000 }

/**
 * A text resource and the URL it finally came from (after redirects), which relative URIs resolve against. `signal`
 * ends the request (Stop, Delete).
 */
export async function fetchText(url: string, headers: Record<string, string>, jar?: CookieJar, signal?: AbortSignal): Promise<{ body: string; url: string }> {
	// The default response type is text; the wide options type hides that from the compiler.
	const response = (await got(url, { ...requestOptions(headers, jar), retry: RETRY, ...(signal ? { signal } : {}) })) as Response<string>
	return { body: response.body, url: response.url }
}

/** A small binary resource (a key file), whole. */
export async function fetchBuffer(url: string, headers: Record<string, string>, jar?: CookieJar, signal?: AbortSignal): Promise<Buffer> {
	const response = (await got(url, { ...requestOptions(headers, jar), responseType: 'buffer', retry: RETRY, ...(signal ? { signal } : {}) })) as Response<Uint8Array>
	// got 16 hands back a Uint8Array, whose toString() ignores the encoding: make it a real Buffer.
	return Buffer.from(response.body)
}

/** HTTP status of a failed request (e.g. 403), or undefined when it never got a response. */
export function errorStatus(error: unknown): number | undefined {
	return error instanceof HTTPError ? error.response.statusCode : undefined
}

/**
 * The server asks this client to slow down: HTTP 429 (Too Many Requests), or 503 with a Retry-After. Not a broken
 * segment: the download waits and uses fewer connections (see vod.ts).
 */
export function isRateLimited(error: unknown): boolean {
	const status = errorStatus(error)
	return status === 429 || (status === 503 && retryAfterMs(error) !== undefined)
}

/** The response's Retry-After (seconds, or an HTTP date) in ms, kept between 1 s and 2 min; undefined if none. */
export function retryAfterMs(error: unknown): number | undefined {
	if (!(error instanceof HTTPError)) return undefined
	const value = error.response.headers['retry-after']
	if (typeof value !== 'string' || !value.trim()) return undefined
	const ms = /^\d+$/.test(value.trim()) ? Number(value) * 1000 : Date.parse(value) - Date.now()
	return Number.isFinite(ms) ? Math.min(120_000, Math.max(1000, ms)) : undefined
}

/** Network error code of a failed request (e.g. ENOTFOUND, ETIMEDOUT), or undefined. */
export function errorCode(error: unknown): string | undefined {
	return error instanceof RequestError && !(error instanceof HTTPError) ? error.code : undefined
}

/**
 * Downloads a URL to `dest`. The file only appears once complete (it is streamed to a
 * temporary file and renamed), so concurrent readers never see a partial file; this
 * matters for aes.key, which several segment jobs may fetch and read at the same time.
 * On failure nothing is left behind and the error is rethrown.
 */
export async function downloadToFile(
	url: string,
	dest: string,
	headers: Record<string, string>,
	signal?: AbortSignal,
	jar?: CookieJar,
	/** Called with each chunk's size as it arrives (download speed). */
	onBytes?: (bytes: number) => void
): Promise<void> {
	const temp = `${dest}.${process.pid}.${Math.random().toString(36).slice(2)}.part`
	try {
		const stream = got.stream(url, { ...requestOptions(headers, jar), ...(signal ? { signal } : {}) })
		if (onBytes) {
			let seen = 0
			stream.on('downloadProgress', ({ transferred }: { transferred: number }) => {
				if (transferred > seen) onBytes(transferred - seen)
				seen = transferred
			})
		}
		// got already rejects a body shorter than Content-Length or a dropped connection;
		// the size check below is a second guard, so a partial file is never renamed into place.
		let expected: number | undefined
		stream.once('response', (response: { headers: Record<string, string | string[] | undefined> }) => {
			const length = Number(response.headers['content-length'])
			if (!response.headers['content-encoding'] && Number.isInteger(length) && length >= 0) expected = length
		})
		await pipeline(stream, fs.createWriteStream(temp))
		const size = fs.statSync(temp).size
		if (expected !== undefined && size !== expected) throw new Error(`incomplete download: ${size} of ${expected} bytes from ${url}`)
		fs.renameSync(temp, dest)
	} catch (error) {
		fs.rmSync(temp, { force: true })
		throw error
	}
}
