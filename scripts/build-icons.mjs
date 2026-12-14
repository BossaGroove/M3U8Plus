// Regenerates every derived app-icon file from the source, resource/icon/AppIcon.icon (an Icon Composer
// document: a gradient fill plus one SVG layer). electron-builder compiles the source itself for macOS 26;
// these files cover everything else:
//   resource/icon/logo.icns        actool's flattened icon (macOS 14/15 look; the development build's icon)
//   resource/icon/logo-512.png     the same design, flat, for Windows (win.icon) and the dev Dock
//   resource/icon/logo.png         256 px, the window icon (Windows, Linux)
//   resource/icon/logo.ico         16-256 px, the Windows installer
//   src/renderer/src/assets/app-icon.png   256 px, the icon on each task row
// Usage: yarn icons   (macOS with Xcode 26 or later, for actool). Runs inside Electron to rasterize the SVG.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow } from 'electron'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = path.join(root, 'resource', 'icon', 'AppIcon.icon')
const iconDir = path.join(root, 'resource', 'icon')

/** Compiles the Icon Composer document with the arguments electron-builder uses; returns the flattened .icns. */
function compileWithActool() {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'm3u8plus-icon-'))
	try {
		fs.cpSync(source, path.join(tmp, 'Icon.icon'), { recursive: true })
		const out = path.join(tmp, 'out')
		fs.mkdirSync(out)
		execFileSync('xcrun', ['actool', path.join(tmp, 'Icon.icon'), '--compile', out, '--output-format', 'human-readable-text',
			'--output-partial-info-plist', path.join(out, 'info.plist'), '--app-icon', 'Icon', '--include-all-app-icons',
			'--enable-on-demand-resources', 'NO', '--development-region', 'en', '--target-device', 'mac',
			'--minimum-deployment-target', '26.0', '--platform', 'macosx'], { stdio: 'pipe' })
		return fs.readFileSync(path.join(out, 'Icon.icns'))
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true })
	}
}

/** "extended-srgb:r,g,b,a" (0-1) -> "#rrggbb". */
function cssColor(value) {
	const [r, g, b] = value.split(':')[1].split(',').map(Number)
	return '#' + [r, g, b].map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, '0')).join('')
}

/** The icon as one flat SVG: the gradient fill on a rounded square filling the canvas, the artwork on top. */
function flatSvg() {
	const spec = JSON.parse(fs.readFileSync(path.join(source, 'icon.json'), 'utf8'))
	const [top, bottom] = spec.fill['linear-gradient'].map(cssColor)
	const layer = fs.readFileSync(path.join(source, 'Assets', spec.groups[0].layers[0]['image-name']), 'utf8')
	const inner = layer.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
	const size = 1024, margin = 32, body = size - 2 * margin, radius = Math.round(body * 0.225)
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
		<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs>
		<rect x="${margin}" y="${margin}" width="${body}" height="${body}" rx="${radius}" fill="url(#bg)"/>
		<g transform="translate(${margin} ${margin}) scale(${body / size})">${inner}</g>
	</svg>`
}

/** Renders the SVG at 1024 px in an offscreen, transparent window. */
async function rasterize(svg) {
	const win = new BrowserWindow({ width: 1024, height: 1024, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } })
	const html = `<!doctype html><style>html,body{margin:0;background:transparent}</style><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="1024" height="1024">`
	await win.loadURL(`data:text/html;base64,${Buffer.from(html).toString('base64')}`)
	await new Promise((resolve) => setTimeout(resolve, 300))
	const image = await win.webContents.capturePage()
	win.destroy()
	return image.getSize().width === 1024 ? image : image.resize({ width: 1024, height: 1024, quality: 'best' })
}

/** A Windows .ico holding PNG images of the given sizes. */
function ico(image, sizes) {
	const pngs = sizes.map((s) => image.resize({ width: s, height: s, quality: 'best' }).toPNG())
	const header = Buffer.alloc(6 + 16 * sizes.length)
	header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4)
	let offset = header.length
	sizes.forEach((s, i) => {
		const e = 6 + 16 * i
		header.writeUInt8(s >= 256 ? 0 : s, e); header.writeUInt8(s >= 256 ? 0 : s, e + 1)
		header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6)
		header.writeUInt32LE(pngs[i].length, e + 8); header.writeUInt32LE(offset, e + 12)
		offset += pngs[i].length
	})
	return Buffer.concat([header, ...pngs])
}

app.whenReady().then(async () => {
	try {
		const write = (file, data) => {
			fs.writeFileSync(file, data)
			console.log(`wrote ${path.relative(root, file)} (${data.length} bytes)`)
		}
		write(path.join(iconDir, 'logo.icns'), compileWithActool())
		const image = await rasterize(flatSvg())
		const png = (s) => image.resize({ width: s, height: s, quality: 'best' }).toPNG()
		write(path.join(iconDir, 'logo-512.png'), png(512))
		write(path.join(iconDir, 'logo.png'), png(256))
		write(path.join(iconDir, 'logo.ico'), ico(image, [16, 24, 32, 48, 64, 128, 256]))
		write(path.join(root, 'src', 'renderer', 'src', 'assets', 'app-icon.png'), png(256))
		app.exit(0)
	} catch (error) {
		console.error(error)
		app.exit(1)
	}
})
