<script setup lang="ts">
import { Tickets } from '@element-plus/icons-vue'
import { computed, ref } from 'vue'
import { isFinished, isUnfinishedVod, taskAction } from '../../../shared/tasks'
import type { VideoTask } from '../../../shared/types'
import { api } from '../api'
import { useConfig } from '../composables/useConfig'
import { useTasks } from '../composables/useTasks'
import { useT } from '../i18n'
import { progressBar, statusText as statusOf } from '../progress'
import DeleteTaskDialog from './DeleteTaskDialog.vue'
import NewTaskDialog from './NewTaskDialog.vue'

const t = useT()
const { tasks, clearFinished, remove, act } = useTasks()
const finishedCount = computed(() => tasks.value.filter(isFinished).length)
const { requireSaveDir } = useConfig()
const dialogVisible = ref(false)
/** The unfinished on-demand task whose Delete is being confirmed. */
const pendingDelete = ref<VideoTask | null>(null)

function askDelete(task: VideoTask): void {
	if (isUnfinishedVod(task)) pendingDelete.value = task
	else void remove(task.id)
}

async function confirmDelete(deleteFiles: boolean): Promise<void> {
	const task = pendingDelete.value
	pendingDelete.value = null
	if (task) await remove(task.id, deleteFiles)
}

function openNewTask(): void {
	if (requireSaveDir()) dialogVisible.value = true
}

const statusText = (task: VideoTask): string => statusOf(t, task)
/** Back to the start of the URL (where the "…" makes sense) once it's no longer hovered or being edited. */
function rewind(event: Event): void {
	const input = event.target as HTMLInputElement
	if (document.activeElement !== input) input.scrollLeft = 0
}
const openDir = (task: VideoTask): Promise<void> => api.invoke('shell:open-dir', task.dir)
const play = (task: VideoTask): Promise<void> => api.invoke('player:open', task.videopath)
</script>

<template>
	<div class="task-tab">
		<div class="toolbar">
			<el-button type="primary" :icon="Tickets" @click="openNewTask">{{ t('taskList.newTask') }}</el-button>
			<el-button type="danger" class="clear-finished" :icon="Tickets" :disabled="finishedCount === 0" @click="clearFinished">
				{{ t('taskList.clearFinished', { count: finishedCount }) }}
			</el-button>
		</div>
		<ul class="task-list">
			<li v-for="task in tasks" :key="`${task.id}-${task.time}`" class="item">
				<div
					v-if="progressBar(task)"
					class="progress"
					:class="{ paused: progressBar(task)!.paused }"
					role="progressbar"
					:aria-valuenow="progressBar(task)!.percent"
					aria-valuemin="0"
					aria-valuemax="100"
				>
					<span :style="{ width: `${progressBar(task)!.percent}%` }"></span>
				</div>
				<div class="m3u8-icon"></div>
				<div class="info">
					<input class="link" type="text" :value="task.url" readonly @mouseleave="rewind" @blur="rewind" />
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
						<el-button size="small" type="primary" class="delete-button" @click="askDelete(task)">{{ t('taskList.delete') }}</el-button>
						<el-button size="small" type="primary" class="play-button" @click="play(task)">{{ t('taskList.play') }}</el-button>
						<el-button v-if="taskAction(task)" size="small" type="primary" class="action-button" @click="act(task, taskAction(task)!)">
							{{ t(`taskList.${taskAction(task)!}`) }}
						</el-button>
					</div>
				</div>
			</li>
			<el-alert v-if="!tasks.length" class="empty-hint" :title="t('taskList.empty')" type="success" effect="light" :closable="false" center show-icon />
		</ul>
		<NewTaskDialog v-model="dialogVisible" />
		<DeleteTaskDialog :task="pendingDelete" @confirm="confirmDelete" @cancel="pendingDelete = null" />
	</div>
</template>
