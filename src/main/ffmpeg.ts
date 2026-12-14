import { spawn, type ChildProcessByStdio } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { app } from 'electron'

const ffmpegExe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'

/**
 * Path of the ffmpeg binary for this platform and CPU. In development it is the copy
 * downloaded by scripts/fetch-ffmpeg.mjs into vendor/ffmpeg/<platform>-<arch>/; a
 * packaged app carries its own architecture's copy in its Resources folder (copied
 * by the "extraResources" entries in package.json).
 */
export function resolveFfmpegPath(): string {
  if (app.isPackaged) return path.join(process.resourcesPath, ffmpegExe)
  return path.join(app.getAppPath(), 'vendor', 'ffmpeg', `${process.platform}-${process.arch}`, ffmpegExe)
}

/** Same fields fluent-ffmpeg used to report. */
export interface FfmpegProgress {
  frames: number
  currentFps: number
  currentKbps: number
  targetSize: number
  timemark: string
}

function parseProgress(line: string): FfmpegProgress | undefined {
  const time = line.match(/time=\s*(\S+)/)
  if (!time) return undefined
  const num = (re: RegExp): number => Number(line.match(re)?.[1] ?? 0)
  return {
    frames: num(/frame=\s*(\d+)/),
    currentFps: num(/fps=\s*([\d.]+)/),
    currentKbps: num(/bitrate=\s*([\d.]+)kbits/),
    targetSize: num(/size=\s*(\d+)/),
    timemark: time[1]
  }
}

/**
 * One ffmpeg run that reads its input from stdin (`-i pipe:0`). Feed it with
 * write()/writeFile(), then end(); `done` settles when ffmpeg exits.
 */
export class FfmpegProcess {
  readonly done: Promise<void>
  private readonly child: ChildProcessByStdio<Writable, null, Readable>
  private exited = false

  constructor(ffmpegPath: string, outputArgs: string[], onProgress?: (progress: FfmpegProgress) => void) {
    this.child = spawn(ffmpegPath, ['-hide_banner', '-y', '-i', 'pipe:0', ...outputArgs], {
      stdio: ['pipe', 'ignore', 'pipe'],
      windowsHide: true
    })
    // Writing after ffmpeg died raises EPIPE on stdin; the exit code reports the failure.
    this.child.stdin.on('error', () => undefined)

    let stderrTail = ''
    this.child.stderr.setEncoding('utf8')
    this.child.stderr.on('data', (chunk: string) => {
      stderrTail = (stderrTail + chunk).slice(-4000)
      if (!onProgress) return
      for (const line of chunk.split(/[\r\n]+/)) {
        const progress = parseProgress(line)
        if (progress) onProgress(progress)
      }
    })

    this.done = new Promise<void>((resolve, reject) => {
      this.child.on('error', (error) => {
        this.exited = true
        reject(error)
      })
      this.child.on('close', (code, signal) => {
        this.exited = true
        if (code === 0) resolve()
        else reject(new Error(`ffmpeg exited with ${code ?? signal}: ${stderrTail.trim().split(/\r?\n/).slice(-3).join(' | ')}`))
      })
    })
    // Callers attach their own handlers; this only prevents an "unhandled rejection" warning.
    this.done.catch(() => undefined)
  }

  /** Writes a chunk, waiting while ffmpeg's input buffer is full. No-op once ffmpeg has exited. */
  async write(chunk: Buffer): Promise<void> {
    const stdin = this.child.stdin
    if (this.exited || stdin.destroyed || stdin.writableEnded) return
    if (stdin.write(chunk)) return
    await new Promise<void>((resolve) => {
      const finish = (): void => {
        stdin.off('drain', finish)
        stdin.off('error', finish)
        this.child.off('close', finish)
        resolve()
      }
      stdin.once('drain', finish)
      stdin.once('error', finish)
      this.child.once('close', finish)
    })
  }

  async writeFile(file: string): Promise<void> {
    await this.write(await fs.promises.readFile(file))
  }

  /** Signals end of input; ffmpeg then finishes the output file. */
  end(): void {
    if (!this.child.stdin.writableEnded) this.child.stdin.end()
  }

  /** Stops ffmpeg without finishing the output (`done` rejects); used when a merge is paused. */
  kill(): void {
    if (!this.exited) this.child.kill('SIGKILL')
  }
}
