// Development runs inside Electron's own app bundle (node_modules/electron/dist/Electron.app),
// so macOS would show "Electron" and Electron's icon in the menu bar, the Dock and the About panel.
// This gives that bundle (in node_modules only) the product name (Info.plist for the menu bar and About panel,
// a localized display name for the Dock and Finder) and the app icon, as a packaged build has.
// Run by `yarn dev`; a no-op on other platforms and once the name is set.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.platform === 'darwin') {
	const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
	const { productName } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
	const plist = path.join(root, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'Info.plist')
	// Electron 45 downloads its binary on first use; fetch it now so it can be renamed before launch.
	if (!fs.existsSync(plist)) execFileSync(process.execPath, [path.join(root, 'node_modules', 'electron', 'install.js')], { stdio: 'inherit' })
	let changed = false
	const bundle = path.dirname(path.dirname(plist))
	const read = (key) => {
		try {
			return execFileSync('plutil', ['-extract', key, 'raw', plist], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
		} catch {
			return undefined
		}
	}
	// CFBundleName names the app in the menu bar and the About panel. CFBundleDisplayName must stay the folder's
	// name: macOS shows the localized display name (below) only when the two match.
	const wanted = { CFBundleName: productName, CFBundleDisplayName: path.basename(bundle, '.app') }
	for (const [key, value] of Object.entries(wanted)) {
		const current = read(key)
		if (current !== value) {
			execFileSync('plutil', ['-replace', key, '-string', value, plist])
			console.log(`dev-bundle: ${key} "${current}" -> "${value}"`)
			changed = true
		}
	}
	// The Dock tooltip and Finder name a bundle after its folder ("Electron.app"), not CFBundleName, unless it
	// declares a localized display name: give every language folder of the bundle the product name.
	if (read('LSHasLocalizedDisplayName') !== 'true') {
		execFileSync('plutil', ['-replace', 'LSHasLocalizedDisplayName', '-bool', 'true', plist])
		console.log('dev-bundle: LSHasLocalizedDisplayName -> true')
		changed = true
	}
	const resources = path.join(path.dirname(plist), 'Resources')
	const strings = `CFBundleDisplayName = ${JSON.stringify(productName)};\nCFBundleName = ${JSON.stringify(productName)};\n`
	let written = 0
	for (const folder of fs.readdirSync(resources).filter((name) => name.endsWith('.lproj'))) {
		const file = path.join(resources, folder, 'InfoPlist.strings')
		if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === strings) continue
		fs.writeFileSync(file, strings)
		written++
	}
	if (written) {
		console.log(`dev-bundle: display name "${productName}" in ${written} language folders`)
		changed = true
	}
	const iconName = execFileSync('plutil', ['-extract', 'CFBundleIconFile', 'raw', plist], { encoding: 'utf8' }).trim()
	const bundleIcon = path.join(path.dirname(plist), 'Resources', iconName.endsWith('.icns') ? iconName : `${iconName}.icns`)
	const appIcon = path.join(root, 'resource', 'icon', 'logo.icns')
	if (!fs.readFileSync(bundleIcon).equals(fs.readFileSync(appIcon))) {
		fs.copyFileSync(appIcon, bundleIcon)
		console.log(`dev-bundle: icon -> resource/icon/logo.icns`)
		changed = true
	}
	if (changed) {
		// macOS caches bundle names and icons (the About panel showed the old icon): make it re-read this bundle.
		const now = new Date()
		fs.utimesSync(bundle, now, now)
		const lsregister = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister'
		if (fs.existsSync(lsregister)) execFileSync(lsregister, ['-f', bundle])
	}
}
