<script setup lang="ts">
import { FolderOpened } from '@element-plus/icons-vue'
import { computed, onBeforeUnmount, ref } from 'vue'
import { fileNameProblem, normalizeFileName } from '../../../shared/fileName'
import type { MergeStage, MergeTsRequest, Problem } from '../../../shared/types'
import { api } from '../api'
import { useConfig } from '../composables/useConfig'
import { useT } from '../i18n'
import { isWindows } from '../platform'
import { describeProblem } from '../problems'

const t = useT()
const { requireSaveDir } = useConfig()

const tsFiles = ref<string[]>([])
/** A dropped folder's path, shown when the field doesn't show the selection count. */
const folderText = ref('')
const showSelection = ref(false)
const taskName = ref('')
/** Why the name can't be used (the window's check, or the main process's: a video of that name exists). */
const nameProblem = ref<Problem | null>(null)
const nameError = computed(() => (nameProblem.value ? describeProblem(t, nameProblem.value) : ''))
const mergeType = ref<MergeTsRequest['mergeType']>('speed')
const progress = ref(0)
const stage = ref<MergeStage | null>(null)
const detail = ref('')
const resultPath = ref('')
/** A merge is under way: Start and Clear wait for it (D47: Start ran a second merge into the same display). */
const merging = ref(false)
const failed = computed(() => stage.value === 'failed' || stage.value === 'noFfmpeg')

/**
 * What will be merged: "n segments selected", or a dropped folder's path. Read-only: a typed path was never used,
 * and clearing the text kept the old files (D47).
 */
const inputText = computed(() => (showSelection.value ? t('merge.selected', tsFiles.value.length) : folderText.value))

/** Text for the log box, from the latest stage reported by the main process (ffmpeg's raw stats stay in the log file). */
const logText = computed(() => {
	switch (stage.value) {
		case 'starting':
			return t('merge.stage.starting')
		case 'merging':
			return t('merge.stage.merging', { percent: progress.value })
		case 'noFfmpeg':
			return t('merge.stage.noFfmpeg')
		case 'failed':
			return t('merge.stage.failed', { detail: detail.value })
		default:
			return ''
	}
})

const isTs = (file: string): boolean => file.endsWith('.ts') || file.endsWith('.TS')

function setFiles(files: string[]): void {
	tsFiles.value = files
	showSelection.value = true
}

async function chooseFiles(): Promise<void> {
	const files = await api.invoke('dialog:choose-ts')
	if (files) setFiles(files)
}

async function onDrop(event: DragEvent): Promise<void> {
	const dropped = [...(event.dataTransfer?.files ?? [])].map((file) => api.getPathForFile(file))
	if (!dropped.length) return
	const ts = dropped.filter(isTs)
	if (ts.length) {
		setFiles(ts)
		return
	}
	if (dropped.length === 1) {
		// A dropped folder: the .ts files inside it; none means nothing to merge (D47: the old selection stayed).
		const inside = await api.invoke('fs:list-ts', dropped[0])
		if (inside.length) setFiles(inside)
		else {
			tsFiles.value = []
			showSelection.value = false
			folderText.value = dropped[0]
		}
	}
}

function resetResult(): void {
	resultPath.value = ''
	progress.value = 0
	stage.value = null
	detail.value = ''
}

async function start(): Promise<void> {
	const name = normalizeFileName(taskName.value)
	nameProblem.value = name ? fileNameProblem(name, isWindows) : null
	if (nameProblem.value || !requireSaveDir()) return
	resetResult()
	merging.value = true
	const reply = await api.invoke('merge:start', { ts_files: [...tsFiles.value], mergeType: mergeType.value, name })
	if (reply.problem) {
		nameProblem.value = reply.problem
		merging.value = false
	}
}

function clearAll(): void {
	tsFiles.value = []
	showSelection.value = false
	folderText.value = ''
	taskName.value = ''
	nameProblem.value = null
	resetResult()
}

const unsubscribe = api.on('start-merge-ts-status', (msg) => {
	if (msg.stage === 'progress') return
	if (msg.progress !== -1) progress.value = msg.progress
	stage.value = msg.stage
	detail.value = msg.detail ?? ''
	if (msg.code === 1) resultPath.value = msg.path ?? ''
	if (msg.stage === 'success' || msg.stage === 'failed' || msg.stage === 'noFfmpeg') merging.value = false
})
onBeforeUnmount(unsubscribe)
</script>

<template>
	<div class="merge-tab">
		<div class="form-row">
			<span class="row-label">{{ t('merge.segments') }}</span>
			<div class="row-field drop-zone" @drop.prevent="onDrop" @dragover.prevent @dragenter.prevent>
				<el-input :model-value="inputText" class="merge-segments" :placeholder="t('merge.segmentsPlaceholder')" readonly>
					<template #suffix>
						<button type="button" class="icon-button choose-files" :title="t('merge.chooseFiles')" :aria-label="t('merge.chooseFiles')" @click="chooseFiles">
							<el-icon><FolderOpened /></el-icon>
						</button>
					</template>
				</el-input>
			</div>
		</div>
		<div class="form-row">
			<span class="row-label">{{ t('merge.name') }}</span>
			<div class="row-field">
				<el-input v-model="taskName" class="merge-name" :class="{ 'is-invalid': nameError }" :placeholder="t('merge.namePlaceholder')" clearable @input="nameProblem = null" />
				<div v-if="nameError" class="row-error merge-name-error">{{ nameError }}</div>
			</div>
		</div>
		<div class="form-row actions">
			<el-radio-group v-model="mergeType">
				<el-radio value="speed">{{ t('merge.fast') }}</el-radio>
				<el-radio value="transcoding">{{ t('merge.repair') }}</el-radio>
			</el-radio-group>
			<span class="count">{{ t('merge.count', tsFiles.length) }}</span>
			<el-button type="primary" class="merge-start" :disabled="tsFiles.length === 0 || merging" @click="start">{{ t('merge.start') }}</el-button>
			<el-button type="danger" class="merge-clear" :disabled="tsFiles.length === 0 || merging" @click="clearAll">{{ t('merge.clear') }}</el-button>
		</div>

		<div v-if="stage" class="form-row result">
			<span class="row-label">{{ stage === 'success' ? t('merge.result') : t('merge.progress') }}</span>
			<!-- A failure shows in red, at the point it stopped (D47: a full green circle). -->
			<el-progress v-if="stage !== 'success'" type="circle" class="merge-progress" :percentage="progress" :status="failed ? 'exception' : 'success'" :width="100" />
			<el-button v-else type="success" class="merge-reveal" @click="api.invoke('shell:open-dir', resultPath)">
				{{ t(isWindows ? 'native.taskMenu.showInExplorer' : 'native.taskMenu.showInFinder') }}
			</el-button>
			<el-button v-if="resultPath" type="success" class="merge-play" @click="api.invoke('player:open', resultPath)">{{ t('merge.play') }}</el-button>
		</div>

		<div v-if="stage && stage !== 'success'" class="form-row">
			<span class="row-label">{{ t('merge.log') }}</span>
			<el-input :model-value="logText" class="row-field merge-log" type="textarea" :rows="4" readonly />
		</div>
	</div>
</template>
