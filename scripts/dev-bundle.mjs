// Development runs inside Electron's own app bundle (node_modules/electron/dist/Electron.app),
// so macOS would show "Electron" and Electron's icon in the menu bar, the Dock and the About panel.
// This gives that bundle (in node_modules only) the product name and the app icon, as a packaged build has.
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
	for (const key of ['CFBundleName', 'CFBundleDisplayName']) {
		const current = execFileSync('plutil', ['-extract', key, 'raw', plist], { encoding: 'utf8' }).trim()
		if (current !== productName) {
			execFileSync('plutil', ['-replace', key, '-string', productName, plist])
			console.log(`dev-bundle: ${key} "${current}" -> "${productName}"`)
			changed = true
		}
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
		const bundle = path.dirname(path.dirname(plist))
		const now = new Date()
		fs.utimesSync(bundle, now, now)
		const lsregister = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister'
		if (fs.existsSync(lsregister)) execFileSync(lsregister, ['-f', bundle])
	}
}
