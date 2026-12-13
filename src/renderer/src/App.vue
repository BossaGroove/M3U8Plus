<script setup lang="ts">
import { Close, Setting } from '@element-plus/icons-vue'
import { onMounted } from 'vue'
import { api } from './api'
import BatchTab from './components/BatchTab.vue'
import MergeTab from './components/MergeTab.vue'
import SettingsTab from './components/SettingsTab.vue'
import TaskList from './components/TaskList.vue'
import { useConfig } from './composables/useConfig'
import { useTasks } from './composables/useTasks'

const { version, activeTab, load: loadConfig } = useConfig()
const { load: loadTasks } = useTasks()

onMounted(() => {
  void loadConfig()
  void loadTasks()
})

/** The close button hides the window to the tray, as before. */
function hideWindow(): void {
  void api.invoke('window:hide')
}
</script>

<template>
  <div class="app">
    <header class="app-header">
      <div class="title">M3U8 Plus v{{ version }}</div>
      <div class="system-tool">
        <el-button class="tool-button" :icon="Setting" title="设置" @click="activeTab = 'setting'" />
        <el-button class="tool-button" :icon="Close" title="隐藏到托盘" @click="hideWindow" />
      </div>
    </header>
    <el-tabs v-model="activeTab" type="border-card" class="main-tabs">
      <el-tab-pane label="M3U8视频下载" name="download"><TaskList /></el-tab-pane>
      <el-tab-pane label="M3U8批量下载" name="batch"><BatchTab /></el-tab-pane>
      <el-tab-pane label="合并视频片段" name="merge"><MergeTab /></el-tab-pane>
      <el-tab-pane label="设置" name="setting"><SettingsTab /></el-tab-pane>
    </el-tabs>
  </div>
</template>
