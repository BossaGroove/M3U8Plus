import fs from 'node:fs'
import { pipeline } from 'node:stream/promises'
import got, { type Agents, type OptionsInit } from 'got'
import { HttpProxyAgent, HttpsProxyAgent } from 'hpagent'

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
  agents = { http: new HttpProxyAgent(options), https: new HttpsProxyAgent(options) }
}

function requestOptions(headers: Record<string, string>): OptionsInit {
  return {
    headers,
    timeout: { connect: timeoutMs, response: timeoutMs, socket: timeoutMs },
    ...(agents ? { agent: agents } : {}),
    // TODO(security D17): certificate checks are off, as in the original app.
    https: { rejectUnauthorized: false }
  }
}

export function getText(url: string, headers: Record<string, string>): Promise<string> {
  return got(url, requestOptions(headers)).text()
}

/**
 * Downloads a URL to `dest`. The file only appears once complete (it is streamed to a
 * temporary file and renamed), so concurrent readers never see a partial file; this
 * matters for aes.key, which several segment jobs may fetch and read at the same time.
 * On failure nothing is left behind and the error is rethrown.
 */
export async function downloadToFile(url: string, dest: string, headers: Record<string, string>, signal?: AbortSignal): Promise<void> {
  const temp = `${dest}.${process.pid}.${Math.random().toString(36).slice(2)}.part`
  try {
    const stream = got.stream(url, { ...requestOptions(headers), ...(signal ? { signal } : {}) })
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
