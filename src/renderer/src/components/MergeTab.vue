<script setup lang="ts">
import { FolderOpened } from '@element-plus/icons-vue'
import { computed, onBeforeUnmount, ref } from 'vue'
import type { MergeStage, MergeTsRequest } from '../../../shared/types'
import { api } from '../api'
import { useConfig } from '../composables/useConfig'
import { useT } from '../i18n'

const t = useT()
const { requireSaveDir } = useConfig()

const tsFiles = ref<string[]>([])
/** A dropped folder's path, shown when the input doesn't show the selection count. */
const folderText = ref('')
const showSelection = ref(false)
const taskName = ref('')
const mergeType = ref<MergeTsRequest['mergeType']>('speed')
const progress = ref(0)
const stage = ref<MergeStage | null>(null)
const detail = ref('')
const resultDir = ref('')
const resultPath = ref('')

/** The input shows "n videos selected" (translated) or a folder path; clearing it resets both. */
const inputText = computed({
  get: () => (showSelection.value ? t('merge.selected', tsFiles.value.length) : folderText.value),
  set: (value: string) => {
    showSelection.value = false
    folderText.value = value
  }
})

/** Text for the log box, from the latest stage reported by the main process. */
const logText = computed(() => {
  switch (stage.value) {
    case 'starting':
      return t('merge.stage.starting')
    case 'merging':
      return t('merge.stage.merging', { percent: progress.value })
    case 'progress':
      return detail.value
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
    // A dropped folder: merge the .ts files inside it.
    inputText.value = dropped[0]
    const inside = await api.invoke('fs:list-ts', dropped[0])
    if (inside.length) setFiles(inside)
  }
}

function resetResult(): void {
  resultDir.value = ''
  resultPath.value = ''
  progress.value = 0
  stage.value = null
  detail.value = ''
}

async function start(): Promise<void> {
  resetResult()
  if (!requireSaveDir()) return
  await api.invoke('merge:start', { ts_files: [...tsFiles.value], mergeType: mergeType.value, name: taskName.value })
}

function clearAll(): void {
  inputText.value = ''
  tsFiles.value = []
  taskName.value = ''
  resetResult()
}

const unsubscribe = api.on('start-merge-ts-status', (msg) => {
  if (msg.progress !== -1) progress.value = msg.progress
  stage.value = msg.stage
  detail.value = msg.detail ?? ''
  if (msg.code === 1) {
    resultDir.value = msg.dir ?? ''
    resultPath.value = msg.path ?? ''
  }
})
onBeforeUnmount(unsubscribe)
</script>

<template>
  <div class="merge-tab">
    <div class="form-row">
      <span class="row-label">{{ t('merge.segments') }}</span>
      <div class="row-field drop-zone" @drop.prevent="onDrop" @dragover.prevent @dragenter.prevent>
        <el-input v-model="inputText" :placeholder="t('merge.segmentsPlaceholder')" clearable>
          <template #suffix><el-icon class="clickable" :title="t('merge.chooseFiles')" @click="chooseFiles"><FolderOpened /></el-icon></template>
        </el-input>
      </div>
    </div>
    <div class="form-row">
      <span class="row-label">{{ t('merge.name') }}</span>
      <el-input v-model="taskName" class="row-field" :placeholder="t('merge.namePlaceholder')" clearable />
    </div>
    <div class="form-row actions">
      <el-radio-group v-model="mergeType">
        <el-radio value="speed">{{ t('merge.fast') }}</el-radio>
        <el-radio value="transcoding">{{ t('merge.repair') }}</el-radio>
      </el-radio-group>
      <span class="count">{{ t('merge.count', tsFiles.length) }}</span>
      <el-button type="primary" :disabled="tsFiles.length === 0" @click="start">{{ t('merge.start') }}</el-button>
      <el-button type="danger" :disabled="tsFiles.length === 0" @click="clearAll">{{ t('merge.clear') }}</el-button>
    </div>

    <div v-if="stage" class="form-row result">
      <span class="row-label">{{ stage === 'success' ? t('merge.result') : t('merge.progress') }}</span>
      <el-progress v-if="stage !== 'success'" type="circle" :percentage="progress" status="success" :width="100" />
      <el-button v-else type="success" @click="api.invoke('shell:open-dir', resultDir)">{{ t('merge.openFolder') }}</el-button>
      <el-button v-if="resultPath" type="success" @click="api.invoke('player:open', resultPath)">{{ t('merge.play') }}</el-button>
    </div>

    <div v-if="stage && stage !== 'success'" class="form-row">
      <span class="row-label">{{ t('merge.log') }}</span>
      <el-input :model-value="logText" class="row-field" type="textarea" :rows="4" readonly />
    </div>
  </div>
</template>
