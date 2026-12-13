export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const pad2 = (n: number): string => String(n).padStart(2, '0')

/** "yyyy-mm-dd HH:MM:ss" in local time. */
export function formatDateTime(date = new Date()): string {
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ` +
    `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
  )
}

/** Seconds to "HH:MM:SS". */
export function formatTime(duration: number): string {
  const sec = Math.floor(duration % 60)
  const min = Math.floor((duration / 60) % 60)
  // TODO(bug D19): hours wrap at 60 (kept from the original implementation).
  const hour = Math.floor((duration / 3600) % 60)
  return `${pad2(hour)}:${pad2(min)}:${pad2(sec)}`
}

/**
 * Strips characters that are not allowed (or not wanted) in folder and file names,
 * including curly quotes (U+201C, U+201D), the full-width comma (U+FF0C) and the
 * ideographic full stop (U+3002).
 * TODO(bug D16): this also removes spaces and dots; an all-stripped name becomes empty.
 */
export function sanitizeTaskName(name: string): string {
  return name.replace(/["\u201c\u201d\uff0c.\u3002|/\\ *:;?<>]/g, '')
}

/** "https://host:port" part of an http(s) URL, or undefined. */
export function originOf(url: string): string | undefined {
  return url.match(/^https?:\/\/[^/]*/)?.[0]
}

/** Joins a base URL/prefix and a relative path with exactly one slash between them. */
export function joinUri(base: string, relative: string): string {
  return base + (base.endsWith('/') || relative.startsWith('/') ? '' : '/') + relative
}

/** Folder part of a URL, ending with "/" (query string and file name removed). */
export function parentUriOf(url: string): string {
  return url.replace(/([^/]*\?.*$)|([^/]*$)/g, '')
}

/** File name of the n-th (0-based) segment: 000001.ts, 000002.ts, ... */
export function segmentFileName(index: number): string {
  return `${String(index + 1).padStart(6, '0')}.ts`
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
