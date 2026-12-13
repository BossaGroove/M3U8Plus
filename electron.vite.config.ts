import { resolve } from 'node:path'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {},
  preload: {
    build: {
      rolldownOptions: {
        // The windows are sandboxed, and sandboxed preload scripts must be CommonJS.
        output: { format: 'cjs', entryFileNames: '[name].cjs' }
      }
    }
  },
  renderer: {
    plugins: [vue()],
    build: {
      rolldownOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
          player: resolve('src/renderer/player.html')
        }
      }
    }
  }
})
