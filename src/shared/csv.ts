/**
 * A strict CSV reader (RFC 4180): fields separated by the delimiter, a field containing the
 * delimiter, a double quote or a line break is wrapped in double quotes, and a double quote
 * inside is written twice. Instead of guessing, it reports the line of every record it can't
 * read. Blank space around a field (outside its quotes) is ignored, and blank rows are skipped.
 */

export type CsvErrorKey = 'unclosedQuote' | 'textAfterQuote' | 'quoteInField'

export interface CsvRow {
	/** Line the record starts on, counted from 1. */
	line: number
	fields: string[]
}

export interface CsvError {
	line: number
	key: CsvErrorKey
}

export function parseCsv(text: string, delimiter: ',' | ';' | '\t' = ','): { rows: CsvRow[]; errors: CsvError[] } {
	const rows: CsvRow[] = []
	const errors: CsvError[] = []
	const n = text.length
	let i = 0
	let line = 1
	const atLineEnd = (): boolean => i >= n || text[i] === '\n' || text[i] === '\r'
	// Blank space around fields is ignored; a tab only when it isn't the delimiter.
	const skipBlanks = (): void => {
		while (i < n && (text[i] === ' ' || (text[i] === '\t' && delimiter !== '\t'))) i++
	}

	while (i < n) {
		const start = line
		const fields: string[] = []
		let error: CsvErrorKey | null = null
		for (;;) {
			skipBlanks()
			let field = ''
			if (text[i] === '"') {
				i++
				for (;;) {
					if (i >= n) {
						error = 'unclosedQuote'
						break
					}
					if (text[i] === '"') {
						if (text[i + 1] === '"') {
							field += '"'
							i += 2
							continue
						}
						i++
						break
					}
					if (text[i] === '\n') line++
					field += text[i++]
				}
				if (!error) {
					skipBlanks()
					if (!atLineEnd() && text[i] !== delimiter) error = 'textAfterQuote'
				}
			} else {
				while (!atLineEnd() && text[i] !== delimiter) {
					if (text[i] === '"') error = 'quoteInField'
					field += text[i++]
				}
				field = field.trim()
			}
			if (error) break
			fields.push(field)
			if (text[i] !== delimiter) break
			i++
		}
		if (error) {
			errors.push({ line: start, key: error })
			while (!atLineEnd()) i++
		} else if (fields.some((field) => field !== '')) {
			rows.push({ line: start, fields })
		}
		if (text[i] === '\r') i++
		if (text[i] === '\n') i++
		line++
	}
	return { rows, errors }
}

/** One CSV field, quoted only when it has to be (or when blank space at its ends would be lost). */
export function toCsvField(value: string): string {
	return /[",;\r\n]|^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}
