// Data shapes shared by the main process and the UI.
// Field names (snake_case, "muti", ...) are kept as-is for now because the
// legacy UI reads them directly; they can be renamed with the Vue rewrite.

/** A download task as stored in config_videos.json and shown in the task list. */
export interface VideoTask {
  id: number
  url: string
  url_prefix?: string
  dir: string
  segment_total: number
  segment_downloaded: number
  /** Creation time, "yyyy-mm-dd HH:MM:ss". */
  time: string
  status: string
  isLiving: boolean
  headers: Record<string, string>
  taskName: string
  myKeyIV: string
  taskIsDelTs?: boolean
  success?: boolean
  videopath: string
}

/** What starts a download: a new request, or an existing task being restarted. */
export interface DownloadInput {
  id?: number
  url: string
  url_prefix?: string
  headers: Record<string, string>
  taskName: string
  myKeyIV: string
  taskIsDelTs?: boolean
}

export interface TaskAddRequest {
  url: string
  /** Raw "Name: value" lines typed by the user. */
  headers: string
  myKeyIV: string
  taskName: string
  taskIsDelTs: boolean
  url_prefix: string
}

export interface TaskAddMultiRequest {
  /** One URL per line, optionally "url----task name". */
  m3u8_urls: string
  headers: string
  taskIsDelTs: boolean
  myKeyIV: string
  taskName: string
}

/** A variant stream offered by a master playlist. */
export interface PlaylistVariant {
  uri: string
  attributes: Record<string, unknown>
}

export interface TaskAddReply {
  /** -1 failed, 0 started, 1 master playlist: pick one of `playlists`. */
  code: number
  message: string
  playlists?: PlaylistVariant[]
}

export interface ConfigDirReply {
  config_save_dir: string
  config_ffmpeg: string
  config_proxy?: string
}

export interface SetConfigRequest {
  key: 'config_proxy'
  value: string
}

export interface MergeTsRequest {
  ts_files: string[]
  mergeType: 'speed' | 'transcoding'
  name: string
}

export interface MergeTsStatus {
  /** -2 ffmpeg error, -1 no ffmpeg, 0 in progress, 1 done. */
  code: number
  /** 0-100, or -1 when only `status` changed. */
  progress: number
  status: string
  dir?: string
  path?: string
}
