<script setup lang="ts">
// Player window: a native <video> element streaming the file through the
// m3u8plus-media:// scheme that the main process serves (see src/main/media.ts).
import { watchEffect } from 'vue'
import { useT } from '../i18n'

const t = useT()
const params = new URLSearchParams(location.search)
const src = params.get('src') ?? ''
const title = params.get('title') ?? ''
watchEffect(() => {
  document.title = title || t('player.title')
})

function closeWindow(): void {
  window.close()
}
</script>

<template>
  <div class="player">
    <header class="player-header">
      <span class="title">{{ t('player.playing', { title }) }}</span>
      <button class="close" :title="t('player.close')" @click="closeWindow">✕</button>
    </header>
    <video class="video" :src="src" controls autoplay></video>
  </div>
</template>

<style>
html,
body,
#app {
  height: 100%;
  margin: 0;
  overflow: hidden;
  background: #000;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
}

.player {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.player-header {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 36px;
  padding-left: 12px;
  background: #009afb;
  color: #f3f3f3;
  font-size: 14px;
  -webkit-app-region: drag;
  user-select: none;
}

.player-header .title {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.player-header .close {
  width: 44px;
  height: 100%;
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 16px;
  cursor: pointer;
  -webkit-app-region: no-drag;
}

.player-header .close:hover,
.player-header .close:focus-visible {
  background: #d71526;
  color: #fff;
}

.video {
  flex: 1;
  min-height: 0;
  width: 100%;
  background: #000;
}
</style>
