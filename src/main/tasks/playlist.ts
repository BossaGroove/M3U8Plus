import fs from 'node:fs'
import { Parser, type Manifest } from 'm3u8-parser'
import { getText } from '../http'
import { logger } from '../logger'

export const isFileUrl = (url: string): boolean => /^file:\/\/\//.test(url)
// TODO(bug D18): string stripping instead of fileURLToPath; relies on the UI's four-slash file:/// URLs on macOS.
export const fileUrlToPath = (url: string): string => url.replace(/^file:\/\/\//, '')

/** Guards against master playlists that (directly or indirectly) point at themselves. */
const MAX_VARIANT_HOPS = 5

/**
 * Loads and parses a playlist from a URL or a file:/// path.
 *
 * A master playlist (variants, no segments) fetched over HTTP is followed to its
 * first variant automatically, so `url` is the playlist that was finally parsed.
 * TODO(bug D9): this always picks the first variant and the quality picker is never shown for HTTP sources.
 * TODO(bug D28): separate audio renditions (EXT-X-MEDIA TYPE=AUDIO) are ignored.
 */
export async function loadPlaylist(src: string, headers: Record<string, string>): Promise<{ url: string; manifest: Manifest }> {
  let url = src
  let parser = new Parser()

  if (isFileUrl(url)) {
    parser.push(fs.readFileSync(fileUrlToPath(url), 'utf8'))
    parser.end()
    return { url, manifest: parser.manifest }
  }

  let hops = 0
  for (let attempt = 0; attempt < 3; attempt++) {
    logger.info(`got ${url} index:${attempt}`)
    let body: string | undefined
    try {
      body = await getText(url, headers)
    } catch (error) {
      logger.error(error)
    }
    if (!body) continue

    parser.push(body)
    parser.end()
    const { segments, playlists } = parser.manifest
    if (!segments.length && playlists?.length && hops < MAX_VARIANT_HOPS) {
      const variant = playlists[0].uri
      url = new URL(variant, url).toString()
      logger.info(`redirect ${variant} to ${url} index:${attempt}`)
      parser = new Parser()
      hops++
      attempt = 0 // as before: the variant gets the remaining two attempts
      continue
    }
    break
  }
  return { url, manifest: parser.manifest }
}
