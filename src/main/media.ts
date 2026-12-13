import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { protocol } from 'electron'
import { MEDIA_SCHEME } from '../shared/ipc'

/**
 * Serves local video files to the sandboxed player page through a custom scheme
 * (m3u8plus-media://video/<encoded absolute path>). Only files the main process
 * explicitly opened in the player are served; anything else gets 403.
 */
const allowedFiles = new Set<string>()

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.ts': 'video/mp2t'
}

/** Must run before the app is ready. */
export function registerMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }
  ])
}

/** Allows a file to be played and returns the URL the player should load. */
export function mediaUrlFor(file: string): string {
  const absolute = path.resolve(file)
  allowedFiles.add(absolute)
  return `${MEDIA_SCHEME}://video/${encodeURIComponent(absolute)}`
}

/** Must run after the app is ready. Supports Range requests so the player can seek. */
export function handleMediaScheme(): void {
  protocol.handle(MEDIA_SCHEME, async (request) => {
    const file = decodeURIComponent(new URL(request.url).pathname.slice(1))
    if (!allowedFiles.has(file)) return new Response('Forbidden', { status: 403 })

    let size: number
    try {
      size = (await fs.promises.stat(file)).size
    } catch {
      return new Response('Not found', { status: 404 })
    }
    const headers: Record<string, string> = {
      'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Accept-Ranges': 'bytes'
    }

    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '')
    if (!range || (range[1] === '' && range[2] === '')) {
      headers['Content-Length'] = String(size)
      return new Response(Readable.toWeb(fs.createReadStream(file)) as ReadableStream, { status: 200, headers })
    }

    // "bytes=start-end", "bytes=start-" or "bytes=-suffixLength"
    let start = range[1] === '' ? Math.max(0, size - Number(range[2])) : Number(range[1])
    let end = range[1] !== '' && range[2] !== '' ? Number(range[2]) : size - 1
    end = Math.min(end, size - 1)
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
    }
    start = Math.max(0, start)
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`
    headers['Content-Length'] = String(end - start + 1)
    return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })) as ReadableStream, { status: 206, headers })
  })
}
