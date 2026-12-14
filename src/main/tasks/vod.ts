import fs from 'node:fs'
import path from 'node:path'
import PQueue from 'p-queue'
import type { DownloadInput, VideoTask } from '../../shared/types'
import { FfmpegProcess, resolveFfmpegPath } from '../ffmpeg'
import { logger } from '../logger'
import { getConnectionsPerDownload, settings } from '../settings'
import { formatDateTime, sanitizeTaskName, segmentFileName } from '../util'
import { sendToRenderer } from '../windows'
import { loadPlaylist } from './playlist'
import { enqueue } from './queue'
import { SegmentJob } from './segment'
import { addTask, getTasks, running, saveTasks } from './state'
import { taskDir } from './taskDir'

/** Segment queues of the downloads running now, so a new "connections per download" value reaches them at once. */
const segmentQueues = new Set<PQueue>()

/** Applies the current "connections per download" setting to running downloads (fewer: in-flight segments finish). */
export function applyConnectionsPerDownload(): void {
  const connections = getConnectionsPerDownload()
  for (const queue of segmentQueues) queue.concurrency = connections
}

/**
 * Adds an on-demand (VOD) download to the task list and the download queue
 * (see queue.ts). Returns true if it started right away, false if it waits.
 *
 * `iidx` offsets the id so tasks created in the same millisecond (batch add) stay unique.
 */
export function queueDownload(input: DownloadInput, iidx?: number): boolean {
  const id = input.id || (iidx != null ? Date.now() + iidx : Date.now())
  const taskName = input.taskName || `${id}`
  const dir = taskDir(sanitizeTaskName(taskName))
  logger.info(dir)
  fs.mkdirSync(dir, { recursive: true })

  const video: VideoTask = {
    id,
    url: input.url,
    url_prefix: input.url_prefix,
    dir,
    segment_total: 0,
    segment_downloaded: 0,
    time: formatDateTime(),
    status: { key: 'queued' },
    isLiving: false,
    headers: input.headers,
    taskName,
    myKeyIV: input.myKeyIV,
    taskIsDelTs: input.taskIsDelTs,
    success: true,
    videopath: ''
  }
  // TODO(bug D4): restarting a stopped task (input.id set) adds a second record with the same id.
  addTask(video)
  if (!input.id) sendToRenderer('task-notify-create', video)
  return requeue(video)
}

/** Puts an existing VOD task (back) in the download queue: one stopped while waiting, or one still waiting at the last quit. */
export function requeue(video: VideoTask): boolean {
  running.set(video.id, true)
  if (video.status.key !== 'queued') {
    video.status = { key: 'queued' }
    sendToRenderer('task-notify-update', video)
    saveTasks()
  }
  return enqueue(video, () => download(video))
}

/** Re-queues the VOD tasks that were still waiting when the app last quit, oldest first. */
export function restoreQueue(): void {
  const waiting = getTasks().filter((task) => !task.isLiving && task.status.key === 'queued')
  for (const task of waiting.reverse()) requeue(task)
}

/**
 * Downloads every segment of the task's playlist into the task folder, then
 * concatenates them into an MP4 with ffmpeg. Runs when the queue gives the task
 * a slot; the slot is freed when this returns.
 */
async function download(video: VideoTask): Promise<void> {
  const { id, dir, headers, url_prefix: urlPrefix, myKeyIV } = video
  const safeName = sanitizeTaskName(video.taskName)
  fs.mkdirSync(dir, { recursive: true })
  video.status = { key: 'initializing' }
  sendToRenderer('task-notify-update', video)

  let loaded: Awaited<ReturnType<typeof loadPlaylist>>
  try {
    loaded = await loadPlaylist(video.url, headers)
  } catch (error) {
    video.status = { key: 'linkInvalid' }
    sendToRenderer('task-notify-end', video)
    saveTasks()
    throw error
  }
  const { url, manifest } = loaded
  const segments = manifest.segments
  const countSeg = segments.length
  let countDownloaded = 0
  video.url = url
  video.segment_total = countSeg
  saveTasks()

  const queue = new PQueue({ concurrency: getConnectionsPerDownload() })
  segments.forEach((segment, idx) => {
    const job = new SegmentJob({ id, idx, dir, url, urlPrefix, headers, myKeyIV, segment })
    job.onSuccess = () => {
      countDownloaded++
      video.segment_downloaded = countDownloaded
      video.status = { key: 'downloading', params: { done: countDownloaded, total: countSeg } }
      if (video.success) sendToRenderer('task-notify-update', video)
    }
    job.onFail = () => {
      if (job.retry < 10) {
        void queue.add(() => job.run())
        return
      }
      running.set(id, false)
      video.success = false
      logger.info(`URL:${video.url} | ${segment.uri} download failed`)
      video.status = { key: 'segmentFailed' }
      sendToRenderer('task-notify-end', video)
      saveTasks()
    }
    void queue.add(() => job.run())
  })
  segmentQueues.add(queue)
  try {
    await queue.onIdle()
  } finally {
    segmentQueues.delete(queue)
  }

  // TODO(bug D8): stopping a task also lands here and merges whatever was downloaded so far.
  if (!video.success) return

  logger.info('download success')
  video.status = { key: 'mergeStarting' }
  sendToRenderer('task-notify-end', video)

  const fileSegments = segments.map((_, idx) => path.join(dir, segmentFileName(idx))).filter((file) => fs.existsSync(file))
  if (!fileSegments.length) {
    video.status = { key: 'linkInvalid' }
    sendToRenderer('task-notify-end', video)
    logger.error(`[${url}] download failed: no segment could be downloaded`)
    return
  }

  const outPath = path.join(dir, safeName + '.mp4')
  // TODO(bug D15): an existing file with the same name is overwritten.
  const finalPath = path.join(settings.get('SaveVideoDir'), safeName + '.mp4')
  const ffmpegPath = resolveFfmpegPath()
  if (!fs.existsSync(ffmpegPath)) {
    video.videopath = outPath
    video.status = { key: 'doneNoFfmpeg' }
    sendToRenderer('task-notify-end', video)
    return
  }

  const ffmpeg = new FfmpegProcess(ffmpegPath, ['-c:v', 'copy', '-c:a', 'copy', '-f', 'mp4', outPath], (progress) =>
    logger.info(JSON.stringify(progress))
  )
  ffmpeg.done.then(
    () => {
      logger.info(`${outPath} merge finished.`)
      video.videopath = ''
      if (fs.existsSync(outPath)) {
        fs.renameSync(outPath, finalPath)
        video.videopath = finalPath
      }
      video.status = { key: 'done' }
      sendToRenderer('task-notify-end', video)
      if (video.taskIsDelTs) {
        fs.rmSync(path.join(dir, 'index.txt'), { force: true })
        for (const file of fileSegments) fs.rmSync(file, { force: true })
        // TODO(bug D7): fails when aes.key is still in the folder, and the final status is then not saved.
        fs.rmdirSync(dir)
      }
      saveTasks()
    },
    (error: unknown) => {
      logger.error(error)
      video.videopath = ''
      video.status = { key: 'mergeFailed' }
      sendToRenderer('task-notify-end', video)
      saveTasks()
    }
  ).catch((error: unknown) => logger.error(error))

  for (let i = 0; i < fileSegments.length; i++) {
    const percent = Math.floor(((i + 1) * 100) / fileSegments.length)
    video.status = { key: 'merging', params: { percent } }
    sendToRenderer('task-notify-end', video)
    if (fs.existsSync(fileSegments[i])) await ffmpeg.writeFile(fileSegments[i])
  }
  ffmpeg.end()
  // Keep the queue slot until ffmpeg has finished writing the MP4 (the outcome is handled above).
  await ffmpeg.done.catch(() => undefined)
}
