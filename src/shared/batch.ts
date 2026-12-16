import { parseCsv, toCsvField, type CsvError } from './csv'
import { fileNameProblem, nameKey, normalizeFileName } from './fileName'
import type { Problem, ProblemKey, SourceEntry } from './types'

/**
 * Batch download sources: one video per line, "url" or "url,file name", in standard CSV
 * (quote a field that contains a comma or a double quote; write a double quote inside as "").
 * The Sources box and imported CSV files are parsed here; the window checks the entries
 * before sending them, and the main process checks them again (and against the disk).
 */

/** Problems that come from CSV syntax: the message shows how to quote. */
export const CSV_PROBLEMS: readonly ProblemKey[] = ['unclosedQuote', 'textAfterQuote', 'quoteInField', 'tooManyFields', 'nameLooksLikeUrl']

/** Imported files larger than this are refused. */
export const CSV_FILE_MAX_MB = 5

/** At most this many lines in one batch (the window checks, and the main process again). */
export const BATCH_MAX_ENTRIES = 10_000

const URL_HEADER = 'url'
const FILE_NAME_HEADERS = ['filename', 'file name', 'file_name']

const toProblem = (error: CsvError): Problem => ({ line: error.line, key: error.key })
const byLine = (a: Problem, b: Problem): number => (a.line ?? 0) - (b.line ?? 0)

/** Parses the Sources box. A first line "url" or "url,filename" is a header and is skipped. */
export function parseSources(text: string): { entries: SourceEntry[]; problems: Problem[] } {
	const { rows, errors } = parseCsv(text)
	const problems = errors.map(toProblem)
	const entries: SourceEntry[] = []
	rows.forEach((row, index) => {
		const names = row.fields.map((field) => field.toLowerCase())
		const isHeader = names[0] === URL_HEADER && (names.length === 1 || (names.length === 2 && FILE_NAME_HEADERS.includes(names[1])))
		if (index === 0 && isHeader && !errors.some((error) => error.line < row.line)) return
		if (row.fields.length > 2) problems.push({ line: row.line, key: 'tooManyFields' })
		else entries.push({ line: row.line, url: row.fields[0], fileName: row.fields[1] ?? '' })
	})
	return { entries, problems: problems.sort(byLine) }
}

/**
 * Reads an imported CSV file: a header row with a "url" column and an optional "filename"
 * column, in any order (other columns are ignored), separated by commas, or by semicolons as
 * Excel writes them in many European locales. A UTF-8 byte order mark is ignored, and so is
 * Excel's "sep=;" first line, which says the separator (D65).
 */
export function parseCsvFile(text: string): { entries: SourceEntry[]; problems: Problem[] } {
	let content = text.replace(/^\uFEFF/, '')
	let firstLine = content.slice(0, content.search(/\r|\n|$/))
	const hint = /^sep=([,;\t])$/i.exec(firstLine)
	if (hint) {
		// Blanked rather than removed, so line numbers still match the file.
		content = content.slice(firstLine.length)
		const rest = content.replace(/^\r?\n/, '')
		firstLine = rest.slice(0, rest.search(/\r|\n|$/))
	}
	// A lone "url" column is never split: links can hold commas (…/video_,480,720,.mp4.csmil/…), and a one-column
	// file says nothing about its separator (D65: a semicolon export was read with commas, cutting such links).
	const delimiter = hint ? (hint[1] as ',' | ';' | '\t') : /[,;]/.test(firstLine) ? (firstLine.includes(';') && !firstLine.includes(',') ? ';' : ',') : '\t'
	const { rows, errors } = parseCsv(content, delimiter)
	if (errors.length) return { entries: [], problems: errors.map(toProblem) }
	const [header, ...data] = rows
	const names = header?.fields.map((field) => field.toLowerCase()) ?? []
	const urlColumn = names.indexOf(URL_HEADER)
	if (urlColumn < 0) return { entries: [], problems: [{ line: header?.line ?? 1, key: 'noUrlColumn' }] }
	const nameColumn = names.findIndex((name) => FILE_NAME_HEADERS.includes(name))
	const entries: SourceEntry[] = []
	const problems: Problem[] = []
	for (const row of data) {
		// A row of empty cells (Excel writes ",,") is nothing; a row without a link, or with more cells than the header
		// (a separator inside an unquoted value), is a problem: they used to vanish, or lose part of a link (D65).
		if (row.fields.every((field) => field.trim() === '')) continue
		const url = row.fields[urlColumn] ?? ''
		if (row.fields.length > names.length) problems.push({ line: row.line, key: 'tooManyFields' })
		else if (!url.trim()) problems.push({ line: row.line, key: 'missingUrl' })
		else entries.push({ line: row.line, url, fileName: nameColumn < 0 ? '' : (row.fields[nameColumn] ?? '') })
	}
	if (problems.length) return { entries: [], problems }
	if (entries.length === 0) return { entries: [], problems: [{ key: 'noRows' }] }
	return { entries, problems: [] }
}

/** An entry as a line of the Sources box. */
export function toSourcesLine(entry: Pick<SourceEntry, 'url' | 'fileName'>): string {
	return entry.fileName ? `${toCsvField(entry.url)},${toCsvField(entry.fileName)}` : toCsvField(entry.url)
}

/** Why a source URL can't be used: http(s) URLs (no blank space), or a file:/// path. Also checks a pasted URL. */
export function urlProblem(url: string): ProblemKey | null {
	if (!url) return 'missingUrl'
	if (/^https?:\/\//i.test(url)) {
		if (/\s/.test(url)) return 'invalidUrl'
		try {
			new URL(url)
		} catch {
			return 'invalidUrl'
		}
		return null
	}
	return /^file:\/\/\//i.test(url) ? null : 'invalidUrl'
}

/**
 * Checks entries: URL, file name rules, and file names used twice (compared the way the file
 * system does). Returns them with URL and file name normalized. One problem per line.
 */
export function checkEntries(entries: readonly SourceEntry[], windows: boolean): { entries: SourceEntry[]; problems: Problem[] } {
	const checked = entries.map((entry) => ({ line: entry.line, url: entry.url.trim(), fileName: normalizeFileName(entry.fileName) }))
	const problems: Problem[] = []
	const seen = new Map<string, number>()
	for (const { line, url, fileName } of checked) {
		const urlKey = urlProblem(url)
		if (urlKey) {
			problems.push({ line, key: urlKey })
			continue
		}
		if (!fileName) continue
		// "https://host/a,b.m3u8" without quotes reads as URL "https://host/a" and file name "b.m3u8".
		if (/\.m3u8?$/i.test(fileName)) {
			problems.push({ line, key: 'nameLooksLikeUrl', params: { name: fileName } })
			continue
		}
		const nameProblem = fileNameProblem(fileName, windows)
		if (nameProblem) {
			problems.push({ line, ...nameProblem })
			continue
		}
		const first = seen.get(nameKey(fileName))
		if (first == null) seen.set(nameKey(fileName), line)
		else problems.push({ line, key: 'duplicateName', params: { name: fileName, other: first } })
	}
	return { entries: checked, problems: problems.sort(byLine) }
}
