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
import { elementLocale, useT } from './i18n'

const t = useT()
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
  <el-config-provider :locale="elementLocale">
    <div class="app">
      <header class="app-header">
        <div class="title">M3U8 Plus v{{ version }}</div>
        <div class="system-tool">
          <el-button class="tool-button" :icon="Setting" :title="t('header.settings')" @click="activeTab = 'setting'" />
          <el-button class="tool-button" :icon="Close" :title="t('header.hide')" @click="hideWindow" />
        </div>
      </header>
      <el-tabs v-model="activeTab" type="border-card" class="main-tabs">
        <el-tab-pane :label="t('tabs.download')" name="download"><TaskList /></el-tab-pane>
        <el-tab-pane :label="t('tabs.batch')" name="batch"><BatchTab /></el-tab-pane>
        <el-tab-pane :label="t('tabs.merge')" name="merge"><MergeTab /></el-tab-pane>
        <el-tab-pane :label="t('tabs.settings')" name="setting"><SettingsTab /></el-tab-pane>
      </el-tabs>
    </div>
  </el-config-provider>
</template>
