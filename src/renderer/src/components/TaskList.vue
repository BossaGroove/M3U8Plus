<script setup lang="ts">
import { Tickets } from '@element-plus/icons-vue'
import { ref } from 'vue'
import type { VideoTask } from '../../../shared/types'
import { api } from '../api'
import { useConfig } from '../composables/useConfig'
import { useTasks } from '../composables/useTasks'
import NewTaskDialog from './NewTaskDialog.vue'

const { tasks, stopped, clear, remove, toggle } = useTasks()
const { requireSaveDir } = useConfig()
const dialogVisible = ref(false)

function openNewTask(): void {
  if (requireSaveDir()) dialogVisible.value = true
}

const openDir = (task: VideoTask): Promise<void> => api.invoke('shell:open-dir', task.dir)
const play = (task: VideoTask): Promise<void> => api.invoke('player:open', task.videopath)
</script>

<template>
  <div class="task-tab">
    <div class="toolbar">
      <el-button type="primary" :icon="Tickets" @click="openNewTask">新建下载</el-button>
      <el-button type="danger" :icon="Tickets" @click="clear">清空下载任务( {{ tasks.length }} )</el-button>
    </div>
    <ul class="task-list">
      <li v-for="task in tasks" :key="`${task.id}-${task.time}`" class="item">
        <div class="m3u8-icon"></div>
        <div class="link"><input type="text" :value="task.url" readonly /></div>
        <div class="name"><span>名称：</span><span class="value" :title="task.taskName">{{ task.taskName }}</span></div>
        <div class="time"><span>时间：</span><span class="value">{{ task.time }}</span></div>
        <div class="status"><span>状态：</span><span class="value">{{ task.status }}</span></div>
        <div class="opt">
          <div class="top">
            <el-button size="small" type="primary" @click="openDir(task)">打开文件夹</el-button>
          </div>
          <div class="bottom">
            <el-button size="small" type="primary" @click="remove(task.id)">删除</el-button>
            <el-button size="small" type="primary" @click="play(task)">播放</el-button>
            <el-button size="small" type="primary" @click="toggle(task.id)">{{ stopped[task.id] ? '重新开始' : '停止' }}</el-button>
          </div>
        </div>
      </li>
      <el-alert
        v-if="!tasks.length"
        class="empty-hint"
        title="您还没有添加下载任务，在浏览器里嗅探到M3U8(HLS协议)视频流后，可以在这里缓存下载，快来试试吧。"
        type="success"
        effect="light"
        :closable="false"
        center
        show-icon
      />
    </ul>
    <NewTaskDialog v-model="dialogVisible" />
  </div>
</template>
