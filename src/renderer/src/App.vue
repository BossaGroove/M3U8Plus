<script setup lang="ts">
import { onMounted } from 'vue'
import BatchTab from './components/BatchTab.vue'
import MergeTab from './components/MergeTab.vue'
import RecoveryDialog from './components/RecoveryDialog.vue'
import SettingsTab from './components/SettingsTab.vue'
import TaskList from './components/TaskList.vue'
import UpdateDialog from './components/UpdateDialog.vue'
import { useConfig } from './composables/useConfig'
import { useTasks } from './composables/useTasks'
import { elementLocale, useT } from './i18n'

const t = useT()
const { activeTab, load: loadConfig } = useConfig()
const { load: loadTasks } = useTasks()

onMounted(() => {
	void loadConfig()
	void loadTasks()
})
</script>

<template>
	<el-config-provider :locale="elementLocale">
		<div class="app">
			<!-- The native window controls sit in this bar (see platform.ts). -->
			<header class="app-header">
				<div class="title">M3U8 Plus</div>
			</header>
			<el-tabs v-model="activeTab" type="border-card" class="main-tabs">
				<el-tab-pane :label="t('tabs.download')" name="download"><TaskList /></el-tab-pane>
				<el-tab-pane :label="t('tabs.batch')" name="batch"><BatchTab /></el-tab-pane>
				<el-tab-pane :label="t('tabs.merge')" name="merge"><MergeTab /></el-tab-pane>
				<el-tab-pane :label="t('tabs.settings')" name="setting"><SettingsTab /></el-tab-pane>
			</el-tabs>
			<RecoveryDialog />
			<UpdateDialog />
		</div>
	</el-config-provider>
</template>
