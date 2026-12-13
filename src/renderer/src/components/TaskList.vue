<script setup lang="ts">
import { Tickets } from '@element-plus/icons-vue'
import { ref } from 'vue'
import type { VideoTask } from '../../../shared/types'
import { api } from '../api'
import { useConfig } from '../composables/useConfig'
import { useTasks } from '../composables/useTasks'
import { useT } from '../i18n'
import NewTaskDialog from './NewTaskDialog.vue'

const t = useT()
const { tasks, stopped, clear, remove, toggle } = useTasks()
const { requireSaveDir } = useConfig()
const dialogVisible = ref(false)

function openNewTask(): void {
  if (requireSaveDir()) dialogVisible.value = true
}

const statusText = (task: VideoTask): string => t(`task.status.${task.status.key}`, task.status.params ?? {})
const openDir = (task: VideoTask): Promise<void> => api.invoke('shell:open-dir', task.dir)
const play = (task: VideoTask): Promise<void> => api.invoke('player:open', task.videopath)
</script>

<template>
  <div class="task-tab">
    <div class="toolbar">
      <el-button type="primary" :icon="Tickets" @click="openNewTask">{{ t('taskList.newTask') }}</el-button>
      <el-button type="danger" :icon="Tickets" @click="clear">{{ t('taskList.clear', { count: tasks.length }) }}</el-button>
    </div>
    <ul class="task-list">
      <li v-for="task in tasks" :key="`${task.id}-${task.time}`" class="item">
        <div class="m3u8-icon"></div>
        <div class="info">
          <input class="link" type="text" :value="task.url" readonly />
          <div class="meta">
            <span class="name"><span class="label">{{ t('taskList.name') }}</span><span class="value" :title="task.taskName">{{ task.taskName }}</span></span>
            <span class="time"><span class="label">{{ t('taskList.time') }}</span><span class="value">{{ task.time }}</span></span>
            <span class="status"><span class="label">{{ t('taskList.status') }}</span><span class="value" :title="statusText(task)">{{ statusText(task) }}</span></span>
          </div>
        </div>
        <div class="opt">
          <div class="top">
            <el-button size="small" type="primary" @click="openDir(task)">{{ t('taskList.openFolder') }}</el-button>
          </div>
          <div class="bottom">
            <el-button size="small" type="primary" @click="remove(task.id)">{{ t('taskList.delete') }}</el-button>
            <el-button size="small" type="primary" @click="play(task)">{{ t('taskList.play') }}</el-button>
            <el-button size="small" type="primary" @click="toggle(task.id)">{{ stopped[task.id] ? t('taskList.restart') : t('taskList.stop') }}</el-button>
          </div>
        </div>
      </li>
      <el-alert v-if="!tasks.length" class="empty-hint" :title="t('taskList.empty')" type="success" effect="light" :closable="false" center show-icon />
    </ul>
    <NewTaskDialog v-model="dialogVisible" />
  </div>
</template>
