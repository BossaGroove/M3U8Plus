/** Waits `ms`, or less if `signal` aborts first (it never rejects). */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise((resolve) => {
		if (signal?.aborted) return resolve()
		const done = (): void => {
			clearTimeout(timer)
			signal?.removeEventListener('abort', done)
			resolve()
		}
		const timer = setTimeout(done, ms)
		signal?.addEventListener('abort', done, { once: true })
	})
}

const pad2 = (n: number): string => String(n).padStart(2, '0')

/** "yyyy-mm-dd HH:MM:ss" in local time. */
export function formatDateTime(date = new Date()): string {
	return (
		`${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ` +
		`${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
	)
}

/** Seconds to "HH:MM:SS" (hours keep counting past 99; they used to wrap at 60, D19). */
export function formatTime(duration: number): string {
	const sec = Math.floor(duration % 60)
	const min = Math.floor((duration / 60) % 60)
	const hour = Math.floor(duration / 3600)
	return `${pad2(hour)}:${pad2(min)}:${pad2(sec)}`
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

/** A file-system error's code ("EACCES", "ENOSPC"…) for a status, or "?" for anything else. */
export function fileErrorCode(error: unknown): string {
	const code = (error as { code?: unknown } | null)?.code
	return typeof code === 'string' && /^E[A-Z]+$/.test(code) ? code : '?'
}
