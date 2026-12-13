import { originOf } from '../util'

/** Parses "Name: value" lines typed by the user into a header object. */
export function parseHeaders(text: string | undefined): Record<string, string> {
  const headers: Record<string, string> = {}
  if (!text) return headers
  for (const line of text.match(/(.*?): ?(.*?)(\n|\r|$)/g) ?? []) {
    const match = line.match(/(.*?): ?(.*?)(\n|\r|$)/i)
    if (match) headers[match[1]] = match[2]
  }
  return headers
}

/** Sets Origin and Referer to the URL's host when the user didn't provide them. Mutates `headers`. */
export function addDefaultOriginReferer(url: string, headers: Record<string, string>): void {
  const origin = originOf(url)
  if (!origin) return
  if (headers['Origin'] == null && headers['origin'] == null) headers['Origin'] = origin
  if (headers['Referer'] == null && headers['referer'] == null) headers['Referer'] = origin
}
