import fs from 'node:fs'
import path from 'node:path'
import PQueue from 'p-queue'
import type { DownloadInput, VideoTask } from '../../shared/types'
import { FfmpegProcess, resolveFfmpegPath } from '../ffmpeg'
import { logger } from '../logger'
import { settings } from '../settings'
import { formatDateTime, sanitizeTaskName, segmentFileName } from '../util'
import { sendToRenderer } from '../windows'
import { loadPlaylist } from './playlist'
import { SegmentJob } from './segment'
import { addTask, running, saveTasks } from './state'
import { taskDir } from './taskDir'

const CONCURRENCY = 10

/**
 * Downloads every segment of an on-demand (VOD) playlist into the task folder,
 * then concatenates them into an MP4 with ffmpeg.
 *
 * `iidx` offsets the id so tasks created in the same millisecond (batch add) stay unique.
 */
export async function startDownload(input: DownloadInput, iidx?: number): Promise<void> {
  const id = input.id || (iidx != null ? Date.now() + iidx : Date.now())
  const { headers, url_prefix: urlPrefix, myKeyIV, taskIsDelTs } = input
  const taskName = input.taskName || `${id}`
  const safeName = sanitizeTaskName(taskName)
  const dir = taskDir(safeName)
  logger.info(dir)
  fs.mkdirSync(dir, { recursive: true })

  const { url, manifest } = await loadPlaylist(input.url, headers)
  const segments = manifest.segments
  const countSeg = segments.length
  let countDownloaded = 0

  const video: VideoTask = {
    id,
    url,
    url_prefix: urlPrefix,
    dir,
    segment_total: countSeg,
    segment_downloaded: countDownloaded,
    time: formatDateTime(),
    status: { key: 'initializing' },
    isLiving: false,
    headers,
    taskName,
    myKeyIV,
    taskIsDelTs,
    success: true,
    videopath: ''
  }
  // TODO(bug D4): restarting a stopped task (input.id set) adds a second record with the same id.
  addTask(video)
  if (!input.id) sendToRenderer('task-notify-create', video)

  running.set(id, true)
  const queue = new PQueue({ concurrency: CONCURRENCY })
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
  await queue.onIdle()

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
}
