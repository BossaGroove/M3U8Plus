/**
 * Local playlists are addressed by file URLs. They used to be built as "file:///" + the raw path (four slashes on
 * macOS, nothing encoded) and read back by stripping exactly "file:///", so a proper URL (pathToFileURL, a browser,
 * a link) broke on any space, "#", "%" or non-ASCII character in the path (bug D18). These helpers make proper
 * URLs and read both kinds, since tasks saved before still hold the old form. Pure string code: the window uses
 * them too.
 */

export const isFileUrl = (url: string): boolean => /^file:\/\//i.test(url)

/**
 * A proper file URL for a local path: "/Users/a b/x.m3u8" → "file:///Users/a%20b/x.m3u8";
 * "C:\\a\\x.m3u8" → "file:///C:/a/x.m3u8".
 */
export function fileUrlFromPath(localPath: string): string {
	let p = localPath.replace(/\\/g, '/')
	if (!p.startsWith('/')) p = `/${p}`
	return 'file://' + p.split('/').map((part) => encodeURIComponent(part).replace(/%3A/gi, ':')).join('/')
}

/**
 * The local path of a file URL. A proper URL is percent-decoded; the old form (file:/// + the raw path:
 * "file:////Users/a b/x" on macOS, "file:///C:\\a\\x" on Windows) is taken as it is, as before.
 */
export function pathFromFileUrl(url: string): string {
	// "file://localhost/x" names the same file as "file:///x".
	const rest = url.replace(/^file:\/\/(localhost(?=\/))?/i, '')
	if (rest.startsWith('//') || rest.includes('\\')) return url.replace(/^file:\/\/\//i, '')
	const withoutQuery = rest.replace(/[?#].*$/, '')
	let decoded: string
	try {
		decoded = decodeURIComponent(withoutQuery)
	} catch {
		return rest
	}
	return /^\/[a-z]:/i.test(decoded) ? decoded.slice(1) : decoded
}

/**
 * A URI from a local playlist (a segment, key or variant, relative or absolute) as a proper file URL, resolved
 * against the playlist's file URL with the URL rules ("../x.ts", "a%20b.ts", "seg.ts?v=1" all work).
 */
export function resolveFileUri(uri: string, playlistUrl: string): string {
	return new URL(uri, fileUrlFromPath(pathFromFileUrl(playlistUrl))).href
}
