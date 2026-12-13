import fs from 'node:fs'
import path from 'node:path'
import { app, dialog, ipcMain, shell, type IpcMainInvokeEvent, type OpenDialogOptions, type OpenDialogReturnValue } from 'electron'
import type { InvokeArgs, InvokeChannel, InvokeResult } from '../shared/ipc'
import type { ConfigDirReply, DownloadInput, MergeTsRequest, TaskAddMultiRequest, TaskAddRequest } from '../shared/types'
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

type Handler<C extends InvokeChannel> = (
  event: IpcMainInvokeEvent,
  ...args: InvokeArgs<C>
) => InvokeResult<C> | Promise<InvokeResult<C>>

const describe = (error: unknown): string => (error instanceof Error ? (error.stack ?? error.message) : String(error))

/** Registers a typed request handler. Failures are logged and passed back to the caller as a rejection. */
function handle<C extends InvokeChannel>(channel: C, handler: Handler<C>): void {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      return await handler(event, ...(args as InvokeArgs<C>))
    } catch (error) {
      logger.error(`[ipc ${channel}] ${describe(error)}`)
      throw error
    }
  })
}

/** Runs a background job; its failure is logged rather than left unhandled. */
function run(promise: Promise<void>): void {
  promise.catch((error: unknown) => logger.error(describe(error)))
}

function assertString(value: unknown, name: string): asserts value is string {
  if (typeof value !== 'string') throw new TypeError(`${name} must be a string`)
}

function assertObject<T extends object>(value: unknown, name: string): asserts value is T {
  if (typeof value !== 'object' || value === null) throw new TypeError(`${name} must be an object`)
}

function openDialog(options: OpenDialogOptions): Promise<OpenDialogReturnValue> {
  const window = getMainWindow()
  return window ? dialog.showOpenDialog(window, options) : dialog.showOpenDialog(options)
}

const isTsFile = (file: string): boolean => file.endsWith('.ts') || file.endsWith('.TS')

function listDir(dir: string): string[] {
  try {
    return fs.readdirSync(dir).map((file) => path.join(dir, file))
  } catch {
    return []
  }
}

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

function currentConfig(): ConfigDirReply {
  return {
    config_save_dir: settings.get('SaveVideoDir'),
    config_ffmpeg: resolveFfmpegPath(),
    config_proxy: settings.get('config_proxy')
  }
}

export function registerIpcHandlers(): void {
  handle('app:get-version', () => app.getVersion())

  handle('window:hide', () => hideMainWindow())

  handle('tasks:list', () => getTasks())

  handle('tasks:add', async (_event, request) => {
    assertObject<TaskAddRequest>(request, 'request')
    assertString(request.url, 'url')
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
        run(startDownload(input))
        return { code: 0, message: `点播资源解析成功，有 ${count} 个片段，时长：${formatTime(duration)}，即将开始缓存...` }
      }
      run(startDownloadLive(input))
      return { code: 0, message: '直播资源解析成功，即将开始缓存...' }
    }
    if (manifest.playlists?.length) return { code: 1, message: '', playlists: manifest.playlists }
    return { code: -1, message: '解析资源失败！' }
  })

  handle('tasks:add-batch', (_event, request) => {
    assertObject<TaskAddMultiRequest>(request, 'request')
    assertString(request.m3u8_urls, 'm3u8_urls')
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
    return { code: 0, message: '批量添加成功，正在下载...' }
  })

  handle('tasks:delete', (_event, id) => {
    const task = getTasks().find((t) => t.id === Number(id))
    if (!task) return null
    // TODO(bug): deleting a task does not stop its download.
    removeTask(task)
    return task
  })

  handle('tasks:toggle', (_event, rawId) => {
    const id = Number(rawId)
    logger.info(String(id))
    if (!running.has(id)) {
      // TODO(bug): tasks interrupted by quitting the app can't be resumed (nothing is running after a restart).
      logger.info('不存在此任务')
      return null
    }
    const resume = !running.get(id)
    running.set(id, resume)
    if (resume) {
      for (const task of [...getTasks()]) {
        if (task.id === id) run(task.isLiving ? startDownloadLive(task) : startDownload(task))
      }
    }
    return resume
  })

  handle('tasks:clear', () => clearTasks())

  handle('config:get', () => currentConfig())

  handle('config:set-proxy', (_event, proxy) => {
    assertString(proxy, 'proxy')
    settings.set('config_proxy', proxy)
    setProxy(proxy)
  })

  handle('dialog:choose-save-dir', async () => {
    const saveDir = settings.get('SaveVideoDir')
    logger.debug(`初始目录 ${saveDir}`)
    const result = await openDialog({
      title: '请选择文件夹',
      defaultPath: saveDir || '',
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length !== 1) return null
    logger.debug(`选择目录 ${result.filePaths[0]}`)
    settings.set('SaveVideoDir', result.filePaths[0])
    return currentConfig()
  })

  handle('dialog:choose-m3u8', async () => {
    const result = await openDialog({ title: '请选择一个M3U8文件', properties: ['openFile'] })
    return !result.canceled && result.filePaths.length === 1 ? `file:///${result.filePaths[0]}` : null
  })

  handle('dialog:choose-ts', async () => {
    const result = await openDialog({
      title: '请选择欲合并的TS文件',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '视频片段', extensions: ['ts'] },
        { name: '所有文件', extensions: ['*'] }
      ]
    })
    if (result.canceled || !result.filePaths.length) return null
    if (result.filePaths.length === 1) {
      // A single selected folder (possible on some platforms) means "the files inside it".
      const files = listDir(result.filePaths[0])
      if (files.length) {
        const tsFiles = files.filter(isTsFile)
        return tsFiles.length ? tsFiles : files
      }
    }
    const tsFiles = result.filePaths.filter(isTsFile)
    return tsFiles.length ? tsFiles : result.filePaths
  })

  handle('fs:list-ts', (_event, dir) => {
    assertString(dir, 'dir')
    return listDir(dir).filter(isTsFile)
  })

  handle('merge:start', (_event, request) => {
    assertObject<MergeTsRequest>(request, 'request')
    if (!Array.isArray(request.ts_files)) throw new TypeError('ts_files must be an array')
    run(mergeTsFiles(request))
  })

  handle('shell:open-dir', (_event, dir) => {
    assertString(dir, 'dir')
    showDirInExplorer(dir)
  })

  handle('shell:open-log-dir', () => showDirInExplorer(logDir))

  handle('player:open', (_event, videoPath) => {
    assertString(videoPath, 'videoPath')
    createPlayerWindow(videoPath)
  })
}
