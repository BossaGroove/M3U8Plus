import { createApp } from 'vue'
import '../fonts.css'
import '../platform'
import '../theme'
import { i18n } from '../i18n'
import PlayerApp from './PlayerApp.vue'

createApp(PlayerApp).use(i18n).mount('#app')
