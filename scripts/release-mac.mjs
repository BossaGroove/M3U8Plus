#!/usr/bin/env node
// Release build for macOS: the universal DMG and ZIP (with latest-mac.yml, which Software Update reads), signed with
// the Developer ID and notarized. Never publishes.
//
// Reads the same variables as MongoHub Plus's release (set in your shell, or as CI secrets):
//   APPLE_ID, APPLE_TEAM_ID, APPLE_APP_PASSWORD
//       notarization: the Apple ID, its team, and an app-specific password
//   MACOS_CERTIFICATE_P12, MACOS_CERTIFICATE_PASSWORD
//       the Developer ID Application certificate as a base64 .p12, and its password; without them
//       electron-builder signs with the Developer ID in this Mac's keychain
// (SPARKLE_ED_PRIVATE_KEY isn't used: Software Update is electron-updater, which checks a download against
// latest-mac.yml's SHA-512 and the app's code signature.)
//
// Like MongoHub Plus's pipeline, each part is skipped with a warning while its variables are missing.
// Values are never printed.
//
// Usage, without leaving the password in your shell history:
//   read -rs "APPLE_APP_PASSWORD?App-specific password: " && export APPLE_APP_PASSWORD
//   APPLE_ID=… APPLE_TEAM_ID=… yarn release-mac
import { spawnSync } from 'node:child_process'

const env = { ...process.env }
const has = (...names) => names.every((name) => Boolean(env[name]))
// Only this script decides how to sign and notarize.
for (const name of ['CSC_IDENTITY_AUTO_DISCOVERY', 'CSC_LINK', 'CSC_KEY_PASSWORD', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_KEYCHAIN', 'APPLE_KEYCHAIN_PROFILE', 'APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER']) delete env[name]

if (has('MACOS_CERTIFICATE_P12')) {
	env.CSC_LINK = env.MACOS_CERTIFICATE_P12
	if (has('MACOS_CERTIFICATE_PASSWORD')) env.CSC_KEY_PASSWORD = env.MACOS_CERTIFICATE_PASSWORD
	console.log('signing: the Developer ID certificate in MACOS_CERTIFICATE_P12')
} else {
	console.log("signing: the Developer ID certificate in this Mac's keychain")
}

if (has('APPLE_ID', 'APPLE_TEAM_ID', 'APPLE_APP_PASSWORD')) {
	// electron-builder's name for it.
	env.APPLE_APP_SPECIFIC_PASSWORD = env.APPLE_APP_PASSWORD
	console.log(`notarization: on (team ${env.APPLE_TEAM_ID})`)
} else {
	const missing = ['APPLE_ID', 'APPLE_TEAM_ID', 'APPLE_APP_PASSWORD'].filter((name) => !env[name])
	console.warn(`notarization: skipped, ${missing.join(', ')} not set; macOS will block the app until it's notarized`)
}

function run(command, args) {
	const result = spawnSync(command, args, { stdio: 'inherit', env })
	if (result.status !== 0) process.exit(result.status ?? 1)
}
run('yarn', ['build'])
run('yarn', ['electron-builder', '--mac', '--publish', 'never'])
