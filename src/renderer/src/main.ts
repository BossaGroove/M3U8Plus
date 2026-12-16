import ElementPlus, { ElMessage } from 'element-plus'
import 'element-plus/dist/index.css'
// Element Plus's dark palette, active while <html> has the `dark` class (see theme.ts).
import 'element-plus/theme-chalk/dark/css-vars.css'
import { createApp } from 'vue'
import App from './App.vue'
// After Element Plus's CSS, so the app font overrides its --el-font-family.
import './fonts.css'
import './platform'
import './theme'
import { i18n, translate } from './i18n'
import './styles.css'

createApp(App).use(i18n).use(ElementPlus).mount('#app')

// A click closes a message: Element Plus keeps one open while the pointer is over it and has no click to close.
document.addEventListener('click', (event) => {
	if (event.target instanceof Element && event.target.closest('.el-message')) ElMessage.closeAll()
})

// A call the main process refused (it logs why), or another failure nothing caught: said, rather than nothing
// happening (D52: Download All with too many lines, the toolbar's actions and Settings saves just did nothing).
window.addEventListener('unhandledrejection', (event) => {
	console.error(event.reason)
	ElMessage({ type: 'error', message: translate('common.failed'), offset: 100 })
})
