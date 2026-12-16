/**
 * Local playlists are addressed by file URLs. They used to be built as "file:///" + the raw path (four slashes on
 * macOS, nothing encoded) and read back by stripping exactly "file:///", so a proper URL (pathToFileURL, a browser,
 * a link) broke on any space, "#", "%" or non-ASCII character in the path (bug D18). These helpers make proper
 * URLs and read both kinds, since tasks saved before still hold the old form. Pure string code: the window uses
 * them too.
 */

export const isFileUrl = (url: string): boolean => /^file:\/\//i.test(url)

const encodePath = (parts: readonly string[]): string => parts.map((part) => encodeURIComponent(part).replace(/%3A/gi, ':')).join('/')

/**
 * A proper file URL for a local path: "/Users/a b/x.m3u8" → "file:///Users/a%20b/x.m3u8";
 * "C:\\a\\x.m3u8" → "file:///C:/a/x.m3u8"; "\\\\server\\share\\x.m3u8" (UNC) → "file://server/share/x.m3u8".
 * Backslashes separate folders only in Windows paths (a drive letter or UNC): on macOS a backslash is part of a name
 * (D67: "/a\\b/x" became "/a/b/x", and a UNC path became an unreadable "file:////server/…").
 */
export function fileUrlFromPath(localPath: string): string {
	const unc = /^\\\\([^\\/]+)[\\/](.*)$/.exec(localPath)
	if (unc) return `file://${unc[1]}/${encodePath(unc[2].split(/[\\/]/))}`
	if (/^[a-z]:[\\/]/i.test(localPath)) return `file:///${encodePath(localPath.split(/[\\/]/))}`
	const p = localPath.startsWith('/') ? localPath : `/${localPath}`
	return 'file://' + encodePath(p.split('/'))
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
	// "file://server/share/x" names a file on another computer: the UNC path "\\\\server\\share\\x" (D67).
	if (!decoded.startsWith('/')) return `\\\\${decoded.replace(/\//g, '\\')}`
	return /^\/[a-z]:/i.test(decoded) ? decoded.slice(1) : decoded
}

/**
 * A URI from a local playlist (a segment, key or variant, relative or absolute) as a proper file URL, resolved
 * against the playlist's file URL with the URL rules ("../x.ts", "a%20b.ts", "seg.ts?v=1" all work).
 */
export function resolveFileUri(uri: string, playlistUrl: string): string {
	return new URL(uri, fileUrlFromPath(pathFromFileUrl(playlistUrl))).href
}
