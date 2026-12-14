import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Segment } from 'm3u8-parser'
import { downloadToFile } from '../http'
import { logger } from '../logger'
import { joinUri, originOf, parentUriOf, segmentFileName } from '../util'
import { fileUrlToPath, isFileUrl } from './playlist'

/** How many times a segment job may run (each run makes up to 3 download attempts) before the task fails. */
export const MAX_RUNS = 10

export interface SegmentJobOptions {
  /** Position in the playlist (0-based): names the file and is the fallback IV. */
  idx: number
  /** Task folder the segment is saved into. */
  dir: string
  /** Playlist URL (http(s) or file:///) that relative URIs resolve against. */
  url: string
  /** For local playlists whose segments are online: base URL to prepend. */
  urlPrefix?: string
  headers: Record<string, string>
  /** User-supplied hex key (32 chars) optionally followed by IV (to 64 chars). */
  myKeyIV?: string
  segment: Segment
  /** Aborted when the task is paused or deleted: requests stop at once. */
  signal: AbortSignal
}

/**
 * done: NNNNNN.ts is complete. retry: run again later. fatal: can never succeed
 * (a local file is missing). aborted: the task was paused or deleted.
 */
export type SegmentResult = 'done' | 'retry' | 'fatal' | 'aborted'

/**
 * Downloads (or copies) one segment into the task folder, decrypting it when the
 * playlist says it is encrypted.
 *
 * A file named NNNNNN.ts is always complete: downloads go to a temporary file
 * that is renamed only after the whole body arrived, and decrypted output is
 * written to a temporary file and renamed too. So an existing NNNNNN.ts is
 * reused (resume), and an interrupted segment simply has no NNNNNN.ts yet.
 */
export class SegmentJob {
  runs = 0

  constructor(private readonly opts: SegmentJobOptions) {}

  async run(): Promise<SegmentResult> {
    const { idx, dir, url, headers, myKeyIV, segment, signal } = this.opts
    this.runs++
    if (signal.aborted) return 'aborted'
    const fileName = segmentFileName(idx)
    const filePath = path.join(dir, fileName)
    const dlPath = path.join(dir, fileName + '.dl')
    try {
      // Downloaded or copied in an earlier run (or before a pause): reuse it.
      if (fs.existsSync(filePath)) return 'done'

      // TODO(bug D26): segment.map (EXT-X-MAP init segment, fMP4/CMAF) is ignored.
      // TODO(bug D27): segment.byterange (EXT-X-BYTERANGE) is ignored; the whole resource is fetched.
      const parentUri = parentUriOf(url)
      const uriTs = this.resolveSegmentUri(parentUri)
      if (uriTs === undefined) return 'fatal'
      logger.debug(`2 ${segment.uri} ${fileName}`)

      for (let attempt = 0; attempt < 3; attempt++) {
        if (signal.aborted) return 'aborted'
        // Download (or copy) to "<name>.dl"; it only appears once complete.
        fs.rmSync(dlPath, { force: true })
        try {
          if (isFileUrl(uriTs)) {
            const temp = `${dlPath}.copy`
            fs.copyFileSync(fileUrlToPath(uriTs), temp)
            fs.renameSync(temp, dlPath)
          } else {
            await downloadToFile(uriTs, dlPath, headers, signal)
          }
        } catch (error) {
          if (signal.aborted) return 'aborted'
          logger.error(error)
          continue
        }
        // An empty download is a failed attempt, never a segment (was D12).
        if (fs.statSync(dlPath).size <= 0) {
          fs.rmSync(dlPath, { force: true })
          continue
        }

        if (segment.key?.method == null) {
          fs.renameSync(dlPath, filePath)
          return 'done'
        }

        // TODO(bug D3): one key file per task (no key rotation). TODO(bug D32): every job fetches it while missing.
        const aesPath = path.join(dir, 'aes.key')
        if (!myKeyIV && !fs.existsSync(aesPath)) {
          const fetched = await this.fetchKey(parentUri, aesPath)
          if (signal.aborted) return 'aborted'
          if (!fetched) return 'fatal'
        }
        if (!myKeyIV && !fs.existsSync(aesPath)) continue // the key download failed: try again

        try {
          const { key, iv } = this.keyAndIv(aesPath)
          logger.debug(`key:${key.toString('hex')} | iv:${iv.toString('hex')}`)
          const decipher = crypto.createDecipheriv(`${segment.key.method}-cbc`.toLowerCase(), key, iv)
          const plain = Buffer.concat([decipher.update(fs.readFileSync(dlPath)), decipher.final()])
          const temp = `${filePath}.dec`
          fs.writeFileSync(temp, plain)
          fs.renameSync(temp, filePath)
          fs.rmSync(dlPath, { force: true })
          return 'done'
        } catch (error) {
          // A truncated or damaged download fails to decrypt (bad padding): discard it and
          // download again later (was D13: silently missing). A wrong key fails every time.
          logger.error(error)
          fs.rmSync(dlPath, { force: true })
          fs.rmSync(`${filePath}.dec`, { force: true })
          return 'retry'
        }
      }
      return 'retry'
    } catch (error) {
      if (signal.aborted) return 'aborted'
      logger.error(error)
      return 'retry'
    }
  }

  /** Absolute http(s) or file:/// URI of the segment, or undefined when a local file is missing. */
  private resolveSegmentUri(parentUri: string): string | undefined {
    const { url, urlPrefix, segment } = this.opts
    const uri = segment.uri
    if (/^http/.test(uri)) return uri
    if (/^http/.test(url) && uri.startsWith('/')) {
      const origin = originOf(url)
      return origin ? origin + uri : joinUri(parentUri, uri)
    }
    if (/^http/.test(url)) return joinUri(parentUri, uri)
    if (isFileUrl(url) && !urlPrefix) {
      const fileDir = url.replace('file:///', '').replace(/[^\\/]+$/, '')
      const local = path.join(fileDir, uri)
      return fs.existsSync(local) ? 'file:///' + local : undefined
    }
    if (isFileUrl(url) && urlPrefix) return joinUri(urlPrefix, uri)
    return ''
  }

  /** Downloads or copies the key file to `aesPath`. Returns false when a local key file is missing. */
  private async fetchKey(parentUri: string, aesPath: string): Promise<boolean> {
    const { url, urlPrefix, headers, segment } = this.opts
    let keyUri = segment.key?.uri ?? ''

    if (/^http/.test(url) && !/^http/.test(keyUri) && !keyUri.startsWith('/')) {
      keyUri = parentUri + keyUri
    } else if (/^http/.test(url) && keyUri.startsWith('/')) {
      const origin = originOf(url)
      keyUri = origin ? origin + keyUri : parentUri + keyUri
    } else if (isFileUrl(url) && !urlPrefix && !/^http/.test(keyUri)) {
      const fileDir = url.replace('file:///', '').replace(/[^\\/]+$/, '')
      let local = path.join(fileDir, keyUri)
      if (!fs.existsSync(local)) {
        // Try the bare file name, without folders or a query string.
        const name = keyUri.match(/([^\\/?]+)(\?|$)/i)?.[1]
        if (name) local = path.join(fileDir, name)
        if (!fs.existsSync(local)) return false
      }
      keyUri = 'file:///' + local
    } else if (isFileUrl(url) && urlPrefix && !/^http/.test(keyUri)) {
      keyUri = joinUri(urlPrefix, keyUri)
    }

    if (/^http/.test(keyUri)) {
      await downloadToFile(keyUri, aesPath, headers, this.opts.signal).catch((error: unknown) => {
        if (!this.opts.signal.aborted) logger.error(error)
      })
    } else if (isFileUrl(keyUri)) {
      const local = keyUri.replace('file:///', '')
      if (!fs.existsSync(local)) return false
      fs.copyFileSync(local, aesPath)
    }
    return true
  }

  private keyAndIv(aesPath: string): { key: Buffer; iv: Buffer } {
    const { idx, myKeyIV, segment } = this.opts
    // TODO(bug D2): HLS says the default IV is the media sequence number, not the position in the playlist.
    const indexIv = (): Buffer => Buffer.from(idx.toString(16).padStart(32, '0'), 'hex')
    if (myKeyIV) {
      const key = Buffer.from(myKeyIV.substring(0, 32), 'hex')
      const iv = myKeyIV.length >= 64 ? Buffer.from(myKeyIV.substring(myKeyIV.length - 32), 'hex') : indexIv()
      return { key, iv }
    }
    let key = fs.readFileSync(aesPath)
    // A 32-byte key file holds the key as hex text.
    if (key.length === 32) key = Buffer.from(fs.readFileSync(aesPath, 'utf8'), 'hex')
    // TODO(bug D1): Buffer.from(Uint32Array.buffer) uses the CPU's byte order, so each 4-byte word of the IV is reversed.
    const iv = segment.key?.iv != null ? Buffer.from(segment.key.iv.buffer) : indexIv()
    return { key, iv }
  }
}
