#!/usr/bin/env node
// Checks src/locale/*.json against the base language (en.json):
//   - every locale has exactly the same keys
//   - each message uses the same {placeholders} as the English one
//   - "|" (vue-i18n plural separator) only where English has plural forms
//   - no "@" (vue-i18n linked-message syntax) anywhere
// Run: node scripts/check-locales.mjs   (part of `yarn typecheck`)

import fs from 'node:fs'
import path from 'node:path'

const dir = path.join(import.meta.dirname, '..', 'src', 'locale')
const BASE = 'en'

function flatten(obj, prefix = '', out = {}) {
  for (const [key, value] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${key}` : key
    if (value && typeof value === 'object') flatten(value, full, out)
    else out[full] = String(value)
  }
  return out
}

/** Unique placeholder names; plural forms ("a | b") may repeat them. */
const placeholders = (message) => [...new Set([...message.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort().join(',')

const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'))
const locales = Object.fromEntries(files.map((f) => [f.replace(/\.json$/, ''), flatten(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))]))
const base = locales[BASE]
if (!base) {
  console.error(`check-locales: missing ${BASE}.json`)
  process.exit(1)
}

const problems = []
for (const [locale, messages] of Object.entries(locales)) {
  for (const key of Object.keys(base)) if (!(key in messages)) problems.push(`${locale}: missing "${key}"`)
  for (const key of Object.keys(messages)) if (!(key in base)) problems.push(`${locale}: extra "${key}" (not in ${BASE}.json)`)
  for (const [key, message] of Object.entries(messages)) {
    if (!(key in base)) continue
    if (message.trim() === '') problems.push(`${locale}: "${key}" is empty`)
    if (message.includes('@')) problems.push(`${locale}: "${key}" contains "@" (vue-i18n linked-message syntax)`)
    if (message.includes('|') && !base[key].includes('|')) problems.push(`${locale}: "${key}" contains "|" (vue-i18n plural separator) but ${BASE} has no plural forms`)
    if (placeholders(message) !== placeholders(base[key])) {
      problems.push(`${locale}: "${key}" placeholders {${placeholders(message)}} differ from ${BASE} {${placeholders(base[key])}}`)
    }
  }
}

if (problems.length) {
  console.error(`check-locales: ${problems.length} problem(s)\n  ` + problems.join('\n  '))
  process.exit(1)
}
console.log(`check-locales: ${files.length} locales, ${Object.keys(base).length} messages each, OK`)
