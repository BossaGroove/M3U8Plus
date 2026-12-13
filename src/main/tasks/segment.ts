import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Segment } from 'm3u8-parser'
import { downloadToFile } from '../http'
import { logger } from '../logger'
import { joinUri, originOf, parentUriOf, segmentFileName } from '../util'
import { fileUrlToPath, isFileUrl } from './playlist'
import { running } from './state'

const MAX_RUNS = 10

export interface SegmentJobOptions {
  /** Task id, checked against `running`. */
  id: number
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
}

/**
 * Downloads (or copies) one segment into the task folder, decrypting it when the
 * playlist says it is encrypted. Calls onSuccess when the .ts file exists, or
 * onFail so the caller can retry; a job gives up after 10 runs.
 */
export class SegmentJob {
  retry = 0
  onSuccess?: () => void
  onFail?: () => void

  constructor(private readonly opts: SegmentJobOptions) {}

  async run(): Promise<void> {
    const { id, idx, dir, url, headers, myKeyIV, segment } = this.opts
    try {
      this.retry++
      if (this.retry > MAX_RUNS) {
        this.onFail?.()
        return
      }
      if (!running.get(id)) {
        logger.debug('globalCond[this.id] is not exsited.')
        return
      }

      // TODO(bug D26): segment.map (EXT-X-MAP init segment, fMP4/CMAF) is ignored.
      // TODO(bug D27): segment.byterange (EXT-X-BYTERANGE) is ignored; the whole resource is fetched.
      const parentUri = parentUriOf(url)
      const uriTs = this.resolveSegmentUri(parentUri)
      if (uriTs === undefined) {
        running.set(id, false)
        this.onFail?.()
        return
      }

      const fileName = segmentFileName(idx)
      const filePath = path.join(dir, fileName)
      const dlPath = path.join(dir, fileName + '.dl')
      logger.debug(`2 ${segment.uri} ${fileName}`)

      // Download to "<name>.dl" first and rename when complete.
      for (let attempt = 0; attempt < 3 && !fs.existsSync(filePath); attempt++) {
        if (isFileUrl(uriTs)) {
          fs.copyFileSync(fileUrlToPath(uriTs), dlPath)
        } else {
          await downloadToFile(uriTs, dlPath, headers).catch((error: unknown) => {
            logger.error(error)
            fs.rmSync(dlPath, { force: true })
          })
        }
        if (!fs.existsSync(dlPath)) continue
        // TODO(bug D12): an empty download is deleted here but the code below still uses it, so the segment is lost without a retry.
        if (fs.statSync(dlPath).size <= 0) fs.unlinkSync(dlPath)

        if (segment.key?.method != null) {
          // TODO(bug D3): one key file per task (no key rotation). TODO(bug D32): every job fetches it while missing.
          const aesPath = path.join(dir, 'aes.key')
          if (!myKeyIV && !fs.existsSync(aesPath)) {
            const fetched = await this.fetchKey(parentUri, aesPath)
            if (!fetched) {
              running.set(id, false)
              this.onFail?.()
              return
            }
          }
          if (myKeyIV || fs.existsSync(aesPath)) {
            try {
              const { key, iv } = this.keyAndIv(aesPath)
              logger.debug(`key:${key.toString('hex')} | iv:${iv.toString('hex')}`)
              const decipher = crypto.createDecipheriv(`${segment.key.method}-cbc`.toLowerCase(), key, iv)
              const input = fs.readFileSync(dlPath)
              fs.writeFileSync(filePath, Buffer.concat([decipher.update(input), decipher.final()]))
              fs.rmSync(dlPath, { force: true })
              this.onSuccess?.()
            } catch (error) {
              // TODO(bug D13): a failed decryption is neither reported nor retried, so the segment is silently missing.
              logger.error(error)
              fs.rmSync(dlPath, { force: true })
            }
            return
          }
        } else {
          fs.renameSync(dlPath, filePath)
          break
        }
      }

      if (fs.existsSync(filePath)) this.onSuccess?.()
      else this.onFail?.()
    } catch (error) {
      logger.error(error)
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
      await downloadToFile(keyUri, aesPath, headers).catch((error: unknown) => logger.error(error))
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
