import { defineConfig } from 'electron-vite'

// Phase 1: only the main process is built here. The window still loads the
// legacy start.html/start.js UI from the project root; the preload script and
// the Vue renderer are added when that UI is rewritten.
export default defineConfig({
  main: {}
})
