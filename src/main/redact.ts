/**
 * Keeps secrets out of the log files (bug D21). Logs are shared when reporting problems, and they used to hold
 * header values (cookies, tokens), custom and stream keys, and signed URLs. Everything written to the log passes
 * through redactText (see logger.ts); request headers are logged by name only (headerNames). Pure string code.
 */

/**
 * A URL as it may be logged: scheme, host and path stay; query values, user names and passwords, fragments, path
 * parts that look like tokens ("hdnts=exp=…~hmac=…") and data: contents are replaced by "…".
 * "https://u:p@cdn.example/v/index.m3u8?token=abc&exp=1" → "https://…@cdn.example/v/index.m3u8?token=…&exp=…".
 */
export function redactUrl(url: string): string {
	if (/^data:/i.test(url)) return 'data:…'
	let parsed: URL
	try {
		parsed = new URL(url)
	} catch {
		return url
	}
	if (parsed.protocol === 'file:') return url
	const user = parsed.username || parsed.password ? '…@' : ''
	const pathname = parsed.pathname
		.split('/')
		.map((part) => (part.includes('=') ? '…' : part))
		.join('/')
	const names = [...parsed.searchParams.keys()]
	const query = parsed.search ? '?' + (names.length ? names.map((name) => `${name}=…`).join('&') : '…') : ''
	return `${parsed.protocol}//${user}${parsed.host}${pathname}${query}${parsed.hash ? '#…' : ''}`
}

/** Text with every http(s) and data: URL in it redacted (log lines, error messages). */
export function redactText(text: string): string {
	return text.replace(/\b(?:https?:\/\/|data:)[^\s"'<>`]+/gi, (url) => {
		// Leave punctuation that ends a sentence or closes a bracket outside the URL.
		const tail = url.match(/[.,;:!?)\]}]+$/)?.[0] ?? ''
		return redactUrl(tail ? url.slice(0, -tail.length) : url) + tail
	})
}

/** The names of request headers, for the log: "Cookie, Authorization", or "none". */
export function headerNames(headers: Record<string, string>): string {
	const names = Object.keys(headers)
	return names.length ? names.join(', ') : 'none'
}

/** "Name: value" header lines (as typed in the dialog) → their names. */
function headerLineNames(lines: unknown): string {
	if (typeof lines !== 'string') return 'none'
	const names = lines
		.split(/\r?\n/)
		.map((line) => line.split(':')[0].trim())
		.filter(Boolean)
	return names.length ? names.join(', ') : 'none'
}

/**
 * A log line written by a build before the fix, cleaned: add requests logged as JSON (with header values and the
 * custom key) become a summary, key lines lose the key, and URLs are redacted. Other lines stay as they were.
 */
export function cleanOldLogLine(line: string): string {
	const json = line.match(/^(.*? info: )(\{.*\})\s*$/)
	if (json) {
		try {
			const request = JSON.parse(json[2]) as Record<string, unknown>
			if ('headers' in request && typeof request.url === 'string') {
				return redactText(`${json[1]}add ${request.url} | headers: ${headerLineNames(request.headers)} | custom key: ${request.myKeyIV ? 'yes' : 'no'}`)
			}
			if ('headers' in request && Array.isArray(request.entries)) {
				return `${json[1]}add batch: ${request.entries.length} entries | headers: ${headerLineNames(request.headers)}`
			}
		} catch {
			// Not JSON after all: redact it like any line.
		}
	}
	return redactText(line.replace(/key:[0-9a-f]+ \| iv:[0-9a-f]*/gi, 'key:… | iv:…'))
}
