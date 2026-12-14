import { isTheme, type Theme } from '../../shared/types'
import { api } from './api'

// The main process opens each page with ?theme=light|dark, so the first paint is already in the
// right theme; it sends theme-changed when the setting changes. Dark = the `dark` class on <html>,
// which switches Element Plus's dark palette and the app's own colour variables (styles.css).
export function applyTheme(theme: Theme): void {
	document.documentElement.classList.toggle('dark', theme === 'dark')
	document.documentElement.style.colorScheme = theme
}

const initial = new URLSearchParams(location.search).get('theme')
applyTheme(isTheme(initial) ? initial : 'light')
api.on('theme-changed', applyTheme)
