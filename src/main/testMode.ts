import { app, screen, type BrowserWindow, type BrowserWindowConstructorOptions } from 'electron'

/**
 * Set only by the end-to-end tests (internal/tools/e2e): M3U8PLUS_TEST_BACKGROUND=1 keeps a test instance
 * out of the way of whoever is using the Mac: no Dock icon, never takes focus, windows off screen (they
 * still render, so the tests can click and take screenshots). Nothing else changes.
 */
export const testBackground = process.env.M3U8PLUS_TEST_BACKGROUND === '1'

/** Call once the app is ready, before the first window. */
export function applyTestBackground(): void {
	if (testBackground && process.platform === 'darwin') app.setActivationPolicy('accessory')
}

/**
 * Extra window options: a test instance creates its windows hidden (`present` shows them off screen);
 * enableLargerThanScreen stops macOS from pulling an off-screen window back onto a display.
 */
export function testWindowOptions(): BrowserWindowConstructorOptions {
	return testBackground ? { show: false, enableLargerThanScreen: true } : {}
}

/**
 * Shows a window, focusing it if asked; in a test instance off to the left of every display instead,
 * without focus.
 */
export function present(window: BrowserWindow, focus = false): void {
	if (!testBackground) {
		window.show()
		if (focus) window.focus()
		return
	}
	const left = Math.min(...screen.getAllDisplays().map((display) => display.bounds.x))
	const [width] = window.getSize()
	window.setPosition(left - width - 200, 0)
	window.showInactive()
	// Showing can move the window back onto a display; put it off screen again.
	window.setPosition(left - width - 200, 0)
}
