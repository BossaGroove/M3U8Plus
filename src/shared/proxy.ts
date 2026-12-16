/**
 * Settings → HTTP Proxy as typed: '' for none, else an http(s) proxy URL. "host:port" without a scheme means
 * http://, as curl reads it (D34: hpagent threw on it, so the proxy was silently not used and the next launch broke).
 * Returns the URL to save and use, or null when the text can't be an HTTP proxy (another scheme, a path, no host).
 * The window checks with it for an instant message, the main process again before saving.
 */
export function normalizeProxy(input: string): string | null {
	const text = input.trim()
	if (!text) return ''
	const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `http://${text}`
	let url: URL
	try {
		url = new URL(withScheme)
	} catch {
		return null
	}
	if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname) return null
	if (url.pathname !== '/' || url.search || url.hash) return null
	return withScheme.replace(/\/$/, '')
}
