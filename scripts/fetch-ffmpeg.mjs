#!/usr/bin/env node
// Downloads the ffmpeg binaries the app uses and bundles: one per platform/arch,
// from the ffmpeg-static project's GitHub release. Every file is checked against
// the SHA-256 digest GitHub publishes for that release asset.
//
// Files land in vendor/ffmpeg/<platform>-<arch>/ (gitignored):
//   ffmpeg[.exe]     the binary
//   ffmpeg.LICENSE   its license (GPL builds: ship this with the app)
//   ffmpeg.README    how it was built and where its source is
//
// Usage: node scripts/fetch-ffmpeg.mjs [target ...]
//   targets: darwin-arm64 darwin-x64 win32-x64
//   default: both Mac targets on macOS, otherwise the current platform/arch.
//
// On macOS, with both Mac targets present, it also makes vendor/ffmpeg/darwin-universal/ for the universal app:
// one ffmpeg joined with lipo, and one ffmpeg.LICENSE / ffmpeg.README holding both builds' texts. The universal
// build merges an arm64 and an x64 app and refuses non-binary files that differ between them, so both get these.

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { execFileSync } from 'node:child_process'

const RELEASE = 'b6.1.1'
const BASE_URL = `https://github.com/eugeneware/ffmpeg-static/releases/download/${RELEASE}`

/** SHA-256 digests of the release assets, as published by GitHub for release b6.1.1. */
const TARGETS = {
	'darwin-arm64': {
		gz: '8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa',
		binary: 'a90e3db6a3fd35f6074b013f948b1aa45b31c6375489d39e572bea3f18336584',
		license: 'cb48bf09a11f5fb576cddb0431c8f5ed0a60157a9ec942adffc13907cbe083f2',
		readme: '05ba4b92c96605434b1aaae3eedf5a2c280c9607bf78ffca9a5b536d9af2dc6a'
	},
	'darwin-x64': {
		gz: '929b375c1182d956c51f7ac25e0b2b0411fb01f6f407aa15c9758efeb4242106',
		binary: 'ebdddc936f61e14049a2d4b549a412b8a40deeff6540e58a9f2a2da9e6b18894',
		license: '2e1d16c72fd74e12063776371da757322f8b77589386532f4fd8634bde7de1af',
		readme: 'e88a0325f8e5b75210355e37341824f074d3cd82def2125be54c914b62848a36'
	},
	'win32-x64': {
		gz: '8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77',
		binary: '04e1307997530f9cf2fe35cba2ca7e8875ca91da02f89d6c7243df819c94ad00',
		license: '8ceb4b9ee5adedde47b31e975c1d90c73ad27b6b165a1dcd80c7c545eb65b903',
		readme: 'a636a7183c58006351acbaf35303c0ed85c6e1320fd4e80de453ba6157de6311'
	}
}

const outRoot = path.join(import.meta.dirname, '..', 'vendor', 'ffmpeg')
const sha256 = (data) => createHash('sha256').update(data).digest('hex')

async function download(name, expected) {
	const res = await fetch(`${BASE_URL}/${name}`)
	if (!res.ok) throw new Error(`GET ${name}: HTTP ${res.status}`)
	const data = Buffer.from(await res.arrayBuffer())
	const actual = sha256(data)
	if (actual !== expected) throw new Error(`${name}: checksum mismatch (expected ${expected}, got ${actual})`)
	return data
}

/** Writes via a temporary file so an interrupted run never leaves a half-written file. */
function writeAtomic(file, data, mode) {
	const temp = `${file}.${process.pid}.tmp`
	fs.writeFileSync(temp, data, { mode })
	fs.renameSync(temp, file)
}

function upToDate(file, expected) {
	return fs.existsSync(file) && sha256(fs.readFileSync(file)) === expected
}

async function fetchTarget(target) {
	const sums = TARGETS[target]
	const dir = path.join(outRoot, target)
	const exe = path.join(dir, target.startsWith('win32') ? 'ffmpeg.exe' : 'ffmpeg')
	const license = path.join(dir, 'ffmpeg.LICENSE')
	const readme = path.join(dir, 'ffmpeg.README')
	fs.mkdirSync(dir, { recursive: true })

	if (upToDate(exe, sums.binary) && upToDate(license, sums.license) && upToDate(readme, sums.readme)) {
		console.log(`ffmpeg ${target}: up to date`)
		return
	}

	console.log(`ffmpeg ${target}: downloading (${RELEASE})...`)
	const binary = gunzipSync(await download(`ffmpeg-${target}.gz`, sums.gz))
	if (sha256(binary) !== sums.binary) throw new Error(`ffmpeg-${target}: unpacked binary checksum mismatch`)
	writeAtomic(exe, binary, 0o755)
	writeAtomic(license, await download(`${target}.LICENSE`, sums.license), 0o644)
	writeAtomic(readme, await download(`${target}.README`, sums.readme), 0o644)
	console.log(`ffmpeg ${target}: saved to ${path.relative(process.cwd(), dir)}`)
}

function defaultTargets() {
	if (process.platform === 'darwin') return ['darwin-arm64', 'darwin-x64']
	return [`${process.platform}-${process.arch}`]
}

/** vendor/ffmpeg/darwin-universal/ from the two Mac builds (see the top of this file). */
function makeUniversal() {
	const builds = [
		['darwin-arm64', 'Apple Silicon (arm64)'],
		['darwin-x64', 'Intel (x86_64)']
	]
	const dir = path.join(outRoot, 'darwin-universal')
	fs.mkdirSync(dir, { recursive: true })
	const exe = path.join(dir, 'ffmpeg')
	const temp = `${exe}.${process.pid}.tmp`
	execFileSync('lipo', ['-create', '-output', temp, ...builds.map(([target]) => path.join(outRoot, target, 'ffmpeg'))])
	fs.chmodSync(temp, 0o755)
	fs.renameSync(temp, exe)
	for (const name of ['ffmpeg.LICENSE', 'ffmpeg.README']) {
		const parts = builds.map(([target, label]) => `======== ${label}: ffmpeg-static ${RELEASE}, ${target}.${name.split('.')[1]} ========\n\n${fs.readFileSync(path.join(outRoot, target, name), 'utf8').trimEnd()}\n`)
		const intro = 'This ffmpeg is a universal binary: two builds joined with lipo, one per Mac architecture.\nEach build\'s own text follows.\n\n'
		writeAtomic(path.join(dir, name), intro + parts.join('\n'), 0o644)
	}
	console.log(`ffmpeg darwin-universal: ${execFileSync('lipo', ['-archs', exe]).toString().trim()} in ${path.relative(process.cwd(), dir)}`)
}

const named = process.argv.slice(2)
const targets = named.length ? named : defaultTargets()
const unknown = targets.filter((t) => !(t in TARGETS))
if (unknown.length && named.length) {
	console.error(`Unknown target(s): ${unknown.join(', ')}. Supported: ${Object.keys(TARGETS).join(', ')}`)
	process.exit(1)
}
if (unknown.length) {
	// `yarn install` on a platform without a pinned build (Linux, Windows on ARM): carry on without ffmpeg rather than
	// fail the whole install (D66). Downloads then end as "Done (ffmpeg not found…)".
	console.warn(`fetch-ffmpeg: no pinned ffmpeg for ${unknown.join(', ')} (supported: ${Object.keys(TARGETS).join(', ')}); skipped.`)
	process.exit(0)
}

try {
	for (const target of targets) await fetchTarget(target)
	if (process.platform === 'darwin' && ['darwin-arm64', 'darwin-x64'].every((t) => fs.existsSync(path.join(outRoot, t, 'ffmpeg')))) makeUniversal()
} catch (error) {
	console.error(`fetch-ffmpeg failed: ${error.message}`)
	process.exit(1)
}
