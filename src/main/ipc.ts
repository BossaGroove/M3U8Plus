import fs from 'node:fs'
import path from 'node:path'
import { app, dialog, ipcMain, shell, type IpcMainEvent, type OpenDialogOptions, type OpenDialogReturnValue } from 'electron'
import type { MainToRenderer, RendererToMain } from '../shared/ipc'
import type { DownloadInput } from '../shared/types'
import { resolveFfmpegPath } from './ffmpeg'
import { setProxy } from './http'
import { logDir, logger } from './logger'
import { settings } from './settings'
import { addDefaultOriginReferer, parseHeaders } from './tasks/headers'
import { startDownloadLive } from './tasks/live'
import { mergeTsFiles } from './tasks/merge'
import { loadPlaylist } from './tasks/playlist'
import { clearTasks, getTasks, removeTask, running } from './tasks/state'
import { startDownload } from './tasks/vod'
import { formatTime } from './util'
import { createPlayerWindow, getMainWindow, hideMainWindow } from './windows'

type Handler<C extends keyof RendererToMain> = (event: IpcMainEvent, ...args: RendererToMain[C]) => void | Promise<void>

/** Registers a typed handler; errors are logged instead of becoming unhandled rejections. */
function on<C extends keyof RendererToMain>(channel: C, handler: Handler<C>): void {
  ipcMain.on(channel, (event, ...args) => {
    Promise.resolve()
      .then(() => handler(event, ...(args as RendererToMain[C])))
      .catch((error: unknown) => logger.error(`[ipc ${channel}] ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`))
  })
}

function reply<C extends keyof MainToRenderer>(event: IpcMainEvent, channel: C, ...args: MainToRenderer[C]): void {
  event.sender.send(channel, ...args)
}

function run(promise: Promise<void>): void {
  promise.catch((error: unknown) => logger.error(error instanceof Error ? (error.stack ?? error.message) : String(error)))
}

function openDialog(options: OpenDialogOptions): Promise<OpenDialogReturnValue> {
  const window = getMainWindow()
  return window ? dialog.showOpenDialog(window, options) : dialog.showOpenDialog(options)
}

const isTsFile = (file: string): boolean => file.endsWith('.ts') || file.endsWith('.TS')

/** Opens a folder in Finder/Explorer, falling back to revealing its first file. */
function showDirInExplorer(dir: string): void {
  shell.openExternal(dir).catch((reason: unknown) => {
    logger.error(`openExternal Error:${dir} ${String(reason)}`)
    try {
      const files = fs.readdirSync(dir)
      shell.showItemInFolder(files.length ? path.join(dir, files[0]) : dir)
    } catch (error) {
      logger.error(error)
    }
  })
}

export function registerIpcHandlers(): void {
  on('hide-windows', () => hideMainWindow())

  on('get-version', (event) => reply(event, 'get-version-reply', app.getVersion()))

  on('get-all-videos', (event) => reply(event, 'get-all-videos-reply', getTasks()))

  on('open-log-dir', () => showDirInExplorer(logDir))

  on('task-clear', () => clearTasks())

  on('task-add', async (event, request) => {
    logger.info(JSON.stringify(request))
    const headers = parseHeaders(request.headers)
    addDefaultOriginReferer(request.url, headers)

    const { url, manifest } = await loadPlaylist(request.url, headers)
    const input: DownloadInput = {
      url,
      headers,
      myKeyIV: request.myKeyIV,
      taskName: request.taskName,
      taskIsDelTs: request.taskIsDelTs,
      url_prefix: request.url_prefix
    }

    const count = manifest.segments.length
    if (count > 0) {
      if (manifest.endList) {
        const duration = manifest.segments.reduce((sum, segment) => sum + segment.duration, 0)
        reply(event, 'task-add-reply', {
          code: 0,
          message: `点播资源解析成功，有 ${count} 个片段，时长：${formatTime(duration)}，即将开始缓存...`
        })
        run(startDownload(input))
      } else {
        reply(event, 'task-add-reply', { code: 0, message: '直播资源解析成功，即将开始缓存...' })
        run(startDownloadLive(input))
      }
      return
    }
    if (manifest.playlists?.length) {
      reply(event, 'task-add-reply', { code: 1, message: '', playlists: manifest.playlists })
      return
    }
    reply(event, 'task-add-reply', { code: -1, message: '解析资源失败！' })
  })

  on('task-add-muti', (event, request) => {
    logger.info(JSON.stringify(request))
    // TODO(bug): one header object is shared by every URL, so all of them get the first URL's Origin/Referer.
    const headers = parseHeaders(request.headers)
    let iidx = 0
    for (const line of request.m3u8_urls.split(/\r|\n/g)) {
      if (line === '') continue
      const input: DownloadInput = { url: '', headers, myKeyIV: '', taskName: '', taskIsDelTs: request.taskIsDelTs, url_prefix: '' }
      if (/-{4}/.test(line)) {
        const [url, name] = line.split('----')
        if (url) {
          input.url = url
          if (name) input.taskName = name
        }
      } else {
        input.url = line
      }
      if (!input.url) continue
      addDefaultOriginReferer(input.url, headers)
      run(startDownload(input, iidx))
      iidx++
    }
    reply(event, 'task-add-reply', { code: 0, message: '批量添加成功，正在下载...' })
  })

  on('delvideo', (event, id) => {
    const task = getTasks().find((t) => t.id === Number(id))
    if (!task) return
    // TODO(bug): deleting a task does not stop its download.
    removeTask(task)
    reply(event, 'delvideo-reply', task)
  })

  on('opendir', (_event, dir) => showDirInExplorer(dir))

  on('playvideo', (_event, videoPath) => createPlayerWindow(videoPath))

  on('StartOrStop', (_event, arg) => {
    logger.info(arg)
    const id = Number.parseInt(arg)
    if (!running.has(id)) {
      // TODO(bug): tasks interrupted by quitting the app can't be resumed (nothing is running after a restart).
      logger.info('不存在此任务')
      return
    }
    const resume = !running.get(id)
    running.set(id, resume)
    if (!resume) return
    for (const task of [...getTasks()]) {
      if (task.id !== id) continue
      run(task.isLiving ? startDownloadLive(task) : startDownload(task))
    }
  })

  on('get-config-dir', (event) =>
    reply(event, 'get-config-dir-reply', {
      config_save_dir: settings.get('SaveVideoDir'),
      config_ffmpeg: resolveFfmpegPath(),
      config_proxy: settings.get('config_proxy')
    })
  )

  on('set-config', (_event, { key, value }) => {
    if (key !== 'config_proxy') {
      logger.error(`set-config: unknown key ${String(key)}`)
      return
    }
    settings.set(key, value)
    setProxy(value)
  })

  on('open-config-dir', async (event) => {
    const saveDir = settings.get('SaveVideoDir')
    logger.debug(`初始目录 ${saveDir}`)
    const result = await openDialog({
      title: '请选择文件夹',
      defaultPath: saveDir || '',
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length !== 1) return
    logger.debug(`选择目录 ${result.filePaths[0]}`)
    settings.set('SaveVideoDir', result.filePaths[0])
    reply(event, 'get-config-dir-reply', { config_save_dir: result.filePaths[0], config_ffmpeg: resolveFfmpegPath() })
  })

  on('open-select-m3u8', async (event) => {
    const result = await openDialog({ title: '请选择一个M3U8文件', properties: ['openFile'] })
    if (!result.canceled && result.filePaths.length === 1) {
      reply(event, 'open-select-m3u8-reply', `file:///${result.filePaths[0]}`)
    }
  })

  on('open-select-ts-dir', async (event, droppedDir) => {
    const listDir = (dir: string): string[] => {
      try {
        return fs.readdirSync(dir).map((file) => path.join(dir, file))
      } catch {
        return []
      }
    }

    if (droppedDir) {
      // A folder was dropped on the input: merge the .ts files inside it.
      // (Previously read an undefined variable here, and returned bare file names.)
      const tsFiles = listDir(droppedDir).filter(isTsFile)
      if (tsFiles.length) reply(event, 'open-select-ts-select-reply', tsFiles)
      return
    }

    const result = await openDialog({
      title: '请选择欲合并的TS文件',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '视频片段', extensions: ['ts'] },
        { name: '所有文件', extensions: ['*'] }
      ]
    })
    if (result.canceled || !result.filePaths.length) return

    if (result.filePaths.length === 1) {
      reply(event, 'open-select-ts-dir-reply', result.filePaths[0])
      const files = listDir(result.filePaths[0])
      if (files.length) {
        const tsFiles = files.filter(isTsFile)
        reply(event, 'open-select-ts-select-reply', tsFiles.length ? tsFiles : files)
        return
      }
    }
    const tsFiles = result.filePaths.filter(isTsFile)
    reply(event, 'open-select-ts-select-reply', tsFiles.length ? tsFiles : result.filePaths)
  })

  on('start-merge-ts', async (_event, task) => {
    if (!task) return
    await mergeTsFiles(task)
  })
}
