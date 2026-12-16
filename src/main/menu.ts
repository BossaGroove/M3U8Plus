import { app, Menu, type MenuItemConstructorOptions } from 'electron'
import { t } from './i18n'
import { checkForUpdatesFromMenu } from './updater'
import { showNewDownload, showSettings } from './windows'

/** The About panel's copyright line: the same text electron-builder writes into packaged builds (build.copyright). */
const COPYRIGHT = 'Copyright © 2026 BossaGroove'

/**
 * The macOS menu bar, in the current language. Electron's default menu was
 * English-only and offered Reload / Toggle Developer Tools in packaged builds
 * (U5); those two now exist in development only. Other platforms have no app
 * menu (each window removes its own).
 */
export function installAppMenu(): void {
	if (process.platform !== 'darwin') return
	const name = app.getName()
	app.setAboutPanelOptions({ applicationName: name, applicationVersion: app.getVersion(), version: app.getVersion(), copyright: COPYRIGHT })
	const separator: MenuItemConstructorOptions = { type: 'separator' }
	const template: MenuItemConstructorOptions[] = [
		{
			label: name,
			submenu: [
				{ role: 'about', label: t('native.menu.about', { name }) },
				{ label: t('native.menu.checkForUpdates'), click: checkForUpdatesFromMenu },
				separator,
				{ label: t('native.menu.settings'), accelerator: 'CommandOrControl+,', click: showSettings },
				separator,
				{ role: 'services', label: t('native.menu.services') },
				separator,
				{ role: 'hide', label: t('native.menu.hide', { name }) },
				{ role: 'hideOthers', label: t('native.menu.hideOthers') },
				{ role: 'unhide', label: t('native.menu.showAll') },
				separator,
				{ role: 'quit', label: t('native.menu.quit', { name }) }
			]
		},
		{
			label: t('native.menu.file'),
			submenu: [{ id: 'new-download', label: t('native.menu.newDownload'), accelerator: 'CommandOrControl+N', click: showNewDownload }]
		},
		{
			label: t('native.menu.edit'),
			submenu: [
				{ role: 'undo', label: t('native.menu.undo') },
				{ role: 'redo', label: t('native.menu.redo') },
				separator,
				{ role: 'cut', label: t('native.contextMenu.cut') },
				{ role: 'copy', label: t('native.contextMenu.copy') },
				{ role: 'paste', label: t('native.contextMenu.paste') },
				{ role: 'selectAll', label: t('native.contextMenu.selectAll') }
			]
		},
		{
			label: t('native.menu.view'),
			submenu: [
				...(app.isPackaged
					? []
					: [
							{ role: 'reload', label: t('native.menu.reload') } as const,
							{ role: 'toggleDevTools', label: t('native.menu.toggleDevTools') } as const,
							separator
						]),
				{ role: 'togglefullscreen', label: t('native.menu.toggleFullScreen') }
			]
		},
		{
			// role 'window': macOS adds the list of open windows to this menu.
			label: t('native.menu.window'),
			role: 'window',
			submenu: [
				{ role: 'minimize', label: t('native.menu.minimize') },
				{ role: 'zoom', label: t('native.menu.zoom') },
				{ role: 'close', label: t('native.menu.close') },
				separator,
				{ role: 'front', label: t('native.menu.front') }
			]
		}
	]
	Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
