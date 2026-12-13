import type {
  ConfigDirReply,
  MergeTsRequest,
  MergeTsStatus,
  SetConfigRequest,
  TaskAddMultiRequest,
  TaskAddReply,
  TaskAddRequest,
  VideoTask
} from './types'

/** Messages the UI sends to the main process, with their arguments. */
export interface RendererToMain {
  'hide-windows': []
  'get-version': []
  'get-all-videos': []
  'open-log-dir': []
  'task-clear': []
  'task-add': [request: TaskAddRequest]
  'task-add-muti': [request: TaskAddMultiRequest]
  /** The legacy UI sends ids as strings (read from DOM attributes). */
  delvideo: [id: string]
  opendir: [dir: string]
  playvideo: [videoPath: string]
  StartOrStop: [id: string]
  'get-config-dir': []
  'set-config': [request: SetConfigRequest]
  'open-config-dir': []
  'open-select-m3u8': []
  /** With a folder path (dropped folder), lists its .ts files; without, opens a file dialog. */
  'open-select-ts-dir': [dir?: string]
  'start-merge-ts': [request: MergeTsRequest]
}

/** Messages the main process sends to the UI, with their arguments. */
export interface MainToRenderer {
  'get-version-reply': [version: string]
  'get-all-videos-reply': [tasks: VideoTask[]]
  'task-add-reply': [reply: TaskAddReply]
  'task-notify-create': [task: VideoTask]
  'task-notify-update': [task: VideoTask]
  'task-notify-end': [task: VideoTask]
  'delvideo-reply': [task: VideoTask]
  'get-config-dir-reply': [reply: ConfigDirReply]
  'open-select-m3u8-reply': [fileUrl: string]
  'open-select-ts-dir-reply': [path: string]
  'open-select-ts-select-reply': [files: string[]]
  'start-merge-ts-status': [status: MergeTsStatus]
}
