import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import { createApp } from 'vue'
import App from './App.vue'
// After Element Plus's CSS, so the app font overrides its --el-font-family.
import './fonts.css'
import './platform'
import { i18n } from './i18n'
import './styles.css'

createApp(App).use(i18n).use(ElementPlus).mount('#app')
