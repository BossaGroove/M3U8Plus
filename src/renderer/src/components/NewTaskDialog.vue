<script setup lang="ts">
import { FolderOpened, Link } from '@element-plus/icons-vue'
import { ElMessage, ElNotification } from 'element-plus'
import { ref, watch } from 'vue'
import type { PlaylistVariant } from '../../../shared/types'
import { api } from '../api'
import { useTasks } from '../composables/useTasks'

const visible = defineModel<boolean>({ required: true })
const { sharedForm } = useTasks()

const m3u8Url = ref('')
const taskName = ref('')
const urlPrefix = ref('')
const myKeyIV = ref('')
const playlists = ref<PlaylistVariant[]>([])
const playlistUri = ref('')
const message = ref('')
const checking = ref(false)

/** Any edit of the source invalidates a previously offered quality list. */
function onUrlChange(): void {
  playlists.value = []
  playlistUri.value = ''
  message.value = '请输入M3U8视频源'
}

watch(visible, (open) => {
  if (!open) return
  taskName.value = ''
  m3u8Url.value = ''
  onUrlChange()
})

async function chooseFile(): Promise<void> {
  const url = await api.invoke('dialog:choose-m3u8')
  if (url) m3u8Url.value = url
}

function onDrop(event: DragEvent): void {
  const file = event.dataTransfer?.files[0]
  if (!file) return
  m3u8Url.value = `file:///${api.getPathForFile(file)}`
}

function playlistLabel(playlist: PlaylistVariant): string {
  const attr = playlist.attributes as Record<string, unknown> & {
    RESOLUTION?: { width: number; height: number }
    resolution?: { width: number; height: number }
  }
  if (attr.BANDWIDTH) return `码率 - ${String(attr.BANDWIDTH)}`
  if (attr.bandwidth) return `码率 - ${String(attr.bandwidth)}`
  if (attr.RESOLUTION) return `分辨率 - ${attr.RESOLUTION.width}x${attr.RESOLUTION.height}`
  if (attr.resolution) return `分辨率 - ${attr.resolution.width}x${attr.resolution.height}`
  return '链接 - ' + playlist.uri
}

function notify(code: number, text: string): void {
  ElNotification({ title: '提示', type: code === 0 ? 'success' : 'error', message: text, showClose: true, duration: 3000, position: 'bottom-right' })
}

async function submit(): Promise<void> {
  if (!m3u8Url.value) {
    ElMessage({ type: 'error', message: '请输入正确的M3U8-URL或者导入(.m3u8)文件', offset: 100, duration: 1000 })
    return
  }
  let url = m3u8Url.value
  if (playlistUri.value) {
    const uri = playlistUri.value
    // TODO(bug): relative variant URIs without a leading "/" are passed on unresolved.
    url = uri[0] === '/' ? url.substring(0, url.indexOf('/', 10)) + uri : uri
  }

  message.value = '正在检查链接...'
  checking.value = true
  try {
    const reply = await api.invoke('tasks:add', {
      url,
      headers: sharedForm.value.headers,
      myKeyIV: myKeyIV.value,
      taskName: taskName.value,
      taskIsDelTs: sharedForm.value.taskIsDelTs,
      url_prefix: urlPrefix.value
    })
    if (reply.code === 1 && reply.playlists?.length) {
      playlists.value = reply.playlists
      playlistUri.value = reply.playlists[0].uri
      message.value = '请选择一种画质'
      return
    }
    visible.value = false
    notify(reply.code, reply.message)
  } catch {
    message.value = '解析资源失败！'
    notify(-1, '解析资源失败！')
  } finally {
    checking.value = false
  }
}
</script>

<template>
  <el-dialog v-model="visible" title="新建下载任务" width="60%" :close-on-click-modal="false" :close-on-press-escape="false">
    <el-form label-width="80px" class="new-task-form">
      <el-form-item label="视频源">
        <div class="drop-zone" @drop.prevent="onDrop" @dragover.prevent @dragenter.prevent>
          <el-input v-model="m3u8Url" placeholder="输入在线网络视频源URL，或将M3U8文件拖拽至此" @input="onUrlChange">
            <template #prefix><el-icon><Link /></el-icon></template>
            <template #suffix><el-icon class="clickable" title="选择M3U8文件" @click="chooseFile"><FolderOpened /></el-icon></template>
          </el-input>
        </div>
      </el-form-item>
      <el-form-item v-if="playlists.length" label="* 画质">
        <el-select v-model="playlistUri" placeholder="选择视频源" class="full-width">
          <el-option v-for="playlist in playlists" :key="playlist.uri" :label="playlistLabel(playlist)" :value="playlist.uri" />
        </el-select>
      </el-form-item>
      <el-form-item label="任务名">
        <el-input v-model="taskName" placeholder="[可空] 默认当前时间戳" />
      </el-form-item>
      <el-form-item v-if="m3u8Url.startsWith('file:///')" label="URL前缀">
        <el-tooltip effect="light" placement="top-start">
          <template #content>
            如果M3U8文件是从网上直接下载下来的，TS流是在网络上的且M3U8文件里没有URL(http)前缀，就需要填写<br /><br />
            如果TS视频流在M3U8文件目录下，则不需要填写这块
          </template>
          <el-input v-model="urlPrefix" placeholder="[可空] M3U8 URL前缀，例如：https://example.com/cdn/123456/" />
        </el-tooltip>
      </el-form-item>
      <el-form-item label="附加头">
        <el-input
          v-model="sharedForm.headers"
          type="textarea"
          :rows="4"
          :placeholder="'[可空] 请输入一行一个Header，例如：\nOrigin: http://www.host.com\nReferer: http://www.host.com'"
        />
      </el-form-item>
      <el-form-item label="私有KEY">
        <el-tooltip effect="light" placement="top-start">
          <template #content>
            32位HEX格式KEY和32位IV值，IV值可空<br />示例：<br />ABABABABABBBBBBBABABABABABBBBBBBABABABABABBBBBBBABABABABABBBBBBB<br />或者：<br />ABABABABABBBBBBBABABABABABBBBBBB
          </template>
          <el-input v-model="myKeyIV" placeholder="[可空] KEY和IV值(HEX格式)" />
        </el-tooltip>
      </el-form-item>
      <el-form-item label="合并完成">
        <el-checkbox v-model="sharedForm.taskIsDelTs">删除TS片段</el-checkbox>
      </el-form-item>
    </el-form>
    <template #footer>
      <div class="dialog-footer">
        <el-alert :title="message" type="error" :closable="false" class="dialog-message" />
        <el-button type="primary" class="dialog-ok" :loading="checking" @click="submit">确 定</el-button>
      </div>
    </template>
  </el-dialog>
</template>
