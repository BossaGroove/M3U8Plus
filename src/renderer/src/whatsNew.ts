/**
 * Settings → Software Update: What's New in <version>, from CHANGELOG.md (bundled at build time), and the release
 * notes an update offers (from GitHub, as HTML). Both are shown as text: the window never inserts HTML.
 */
import changelog from '../../../CHANGELOG.md?raw'

export interface Span {
	text: string
	bold?: boolean
	code?: boolean
}

export type Block = { kind: 'heading'; text: string } | { kind: 'item'; spans: Span[] } | { kind: 'text'; spans: Span[] }

/** **bold** and `code` in a line. */
function spans(line: string): Span[] {
	const out: Span[] = []
	const pattern = /\*\*(.+?)\*\*|`([^`]+)`/g
	let last = 0
	for (const match of line.matchAll(pattern)) {
		if (match.index > last) out.push({ text: line.slice(last, match.index) })
		out.push(match[1] !== undefined ? { text: match[1], bold: true } : { text: match[2] ?? '', code: true })
		last = match.index + match[0].length
	}
	if (last < line.length) out.push({ text: line.slice(last) })
	return out
}

/** The CHANGELOG entry for `version` ("## <version>" up to the next "## "), as blocks; [] if it has none. */
export function whatsNew(version: string, source = changelog): Block[] {
	const lines = source.split(/\r?\n/)
	const start = lines.findIndex((line) => new RegExp(`^## \\[?${version.replace(/\./g, '\\.')}\\]?(\\s|$)`).test(line))
	if (start < 0) return []
	const blocks: Block[] = []
	for (const line of lines.slice(start + 1)) {
		if (line.startsWith('## ')) break
		const text = line.trim()
		if (!text) continue
		if (text.startsWith('### ')) blocks.push({ kind: 'heading', text: text.slice(4) })
		else if (/^[-*] /.test(text)) blocks.push({ kind: 'item', spans: spans(text.slice(2)) })
		else {
			// A wrapped bullet continues the item above it.
			const previous = blocks.at(-1)
			if (previous && previous.kind !== 'heading' && /^\s/.test(line)) previous.spans.push({ text: ' ' }, ...spans(text))
			else blocks.push({ kind: 'text', spans: spans(text) })
		}
	}
	return blocks
}

/** Release notes as plain text: GitHub's HTML (lists become "• " lines) or text as it is. */
export function notesText(notes: string): string {
	if (!/<[a-z][\s\S]*>/i.test(notes)) return notes.trim()
	const doc = new DOMParser().parseFromString(notes, 'text/html')
	const lines: string[] = []
	const walk = (node: Node): void => {
		for (const child of Array.from(node.childNodes)) {
			if (child.nodeType === Node.TEXT_NODE) continue
			const element = child as HTMLElement
			const tag = element.tagName.toLowerCase()
			if (tag === 'li') lines.push(`• ${element.textContent?.trim() ?? ''}`)
			else if (/^(h[1-6]|p|pre|blockquote)$/.test(tag)) lines.push(element.textContent?.trim() ?? '')
			else walk(element)
		}
	}
	walk(doc.body)
	return (lines.length ? lines.filter(Boolean).join('\n') : (doc.body.textContent ?? '')).trim()
}
