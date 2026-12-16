import os from 'node:os'
import { app } from 'electron'
import contextMenu from 'electron-context-menu'
import type { LanguageSetting, Locale } from '../shared/i18n'
import { setAllowInvalidCertificates, setProxy, setRequestTimeout } from './http'
import { applyLanguage, t } from './i18n'
import { registerIpcHandlers } from './ipc'
import { logger } from './logger'
import { installAppMenu } from './menu'
import { handleMediaScheme, registerMediaScheme } from './media'
import { getSegmentTimeout, getTheme, settings } from './settings'
import { getTasks, loadTasks } from './tasks/state'
import { restoreTasks } from './tasks/vod'
import { applyTheme, broadcast, createMainWindow, focusMainWindow, getMainWindow, showMainWindow } from './windows'
import { applyTestBackground } from './testMode'
import { startUpdater } from './updater'

// Only one copy of the app may run; a second launch focuses the first one.
if (!app.requestSingleInstanceLock()) {
	app.quit()
} else {
	start()
}

let disposeContextMenu: (() => void) | undefined

/** (Re)installs the right-click menu with labels in the current language. */
function installContextMenu(): void {
	disposeContextMenu?.()
	disposeContextMenu = contextMenu({
		showCopyImage: false,
		showCopyImageAddress: false,
		showInspectElement: false,
		showServices: false,
		// No third-party calls: it would send the selected text (often a signed URL or a header) to google.com (D62).
		showSearchWithGoogle: false,
		labels: {
			cut: t('native.contextMenu.cut'),
			copy: t('native.contextMenu.copy'),
			paste: t('native.contextMenu.paste'),
			pasteAndMatchStyle: t('native.contextMenu.pasteAndMatchStyle'),
			selectAll: t('native.contextMenu.selectAll'),
			// electron-context-menu fills in {selection} itself.
			lookUpSelection: t('native.contextMenu.lookUpSelection'),
			learnSpelling: t('native.contextMenu.learnSpelling'),
			copyLink: t('native.contextMenu.copyLink'),
			saveLinkAs: t('native.contextMenu.saveLinkAs'),
			inspect: t('native.contextMenu.inspect'),
			services: t('native.contextMenu.services')
		}
	})
}

/** Applies a language choice everywhere: main-process menus and every open window. */
function changeLanguage(language: LanguageSetting): Locale {
	const locale = applyLanguage(language)
	logger.info(`language: ${language} -> ${locale}`)
	installContextMenu()
	installAppMenu()
	broadcast('locale-changed', locale)
	return locale
}

function start(): void {
	registerMediaScheme()

	process.on('uncaughtException', (error, origin) => logger.error(`uncaughtException: ${error.stack ?? String(error)} | ${origin}`))
	process.on('unhandledRejection', (reason) => logger.error(`unhandledRejection: ${reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)}`))

	logger.info(`\n\n----- ${app.getName()} | v${app.getVersion()} | ${os.platform()} -----\n\n`)

	app.on('second-instance', focusMainWindow)

	registerIpcHandlers(changeLanguage)

	void app.whenReady().then(() => {
		applyTestBackground()
		// Before any window or menu exists, so everything starts in the right language.
		const locale = applyLanguage(settings.get('language'))
		logger.info(`language: ${settings.get('language')} -> ${locale} (system: ${app.getPreferredSystemLanguages().join(', ')})`)
		installContextMenu()
		installAppMenu()
		// Before any window exists: native UI and pages start in the saved theme.
		applyTheme(getTheme())
		handleMediaScheme()
		createMainWindow()
		loadTasks()
		setProxy(settings.get('config_proxy'))
		setAllowInvalidCertificates(settings.get('allowInvalidCertificates') === true)
		setRequestTimeout(getSegmentTimeout())
		// After the proxy is set: waiting tasks carry on; interrupted ones become Paused.
		restoreTasks(getTasks())
		startUpdater()
	})

	app.on('window-all-closed', () => {
		// On macOS apps usually stay running until the user quits explicitly (Cmd+Q).
		if (process.platform !== 'darwin') app.quit()
	})

	app.on('activate', () => {
		// macOS: clicking the Dock icon re-creates or shows the window.
		if (getMainWindow() === null) createMainWindow()
		else showMainWindow()
	})
}
