import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
// Element Plus's dark palette, active while <html> has the `dark` class (see theme.ts).
import 'element-plus/theme-chalk/dark/css-vars.css'
import { createApp } from 'vue'
import App from './App.vue'
// After Element Plus's CSS, so the app font overrides its --el-font-family.
import './fonts.css'
import './platform'
import './theme'
import { i18n } from './i18n'
import './styles.css'

createApp(App).use(i18n).use(ElementPlus).mount('#app')
