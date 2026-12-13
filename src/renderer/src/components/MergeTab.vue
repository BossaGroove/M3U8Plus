<script setup lang="ts">
import { FolderOpened } from '@element-plus/icons-vue'
import { onBeforeUnmount, ref } from 'vue'
import type { MergeTsRequest } from '../../../shared/types'
import { api } from '../api'
import { useConfig } from '../composables/useConfig'

const { requireSaveDir } = useConfig()

/** Text shown in the input: a folder path or "选择了 [n] 个视频". */
const tsDirLabel = ref('')
const tsFiles = ref<string[]>([])
const taskName = ref('')
const mergeType = ref<MergeTsRequest['mergeType']>('speed')
const progress = ref(0)
const status = ref('')
const resultDir = ref('')
const resultPath = ref('')

const isTs = (file: string): boolean => file.endsWith('.ts') || file.endsWith('.TS')

function setFiles(files: string[]): void {
  tsFiles.value = files
  tsDirLabel.value = `选择了 [${files.length}] 个视频`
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
    tsDirLabel.value = dropped[0]
    const inside = await api.invoke('fs:list-ts', dropped[0])
    if (inside.length) setFiles(inside)
  }
}

function resetResult(): void {
  resultDir.value = ''
  resultPath.value = ''
  progress.value = 0
  status.value = ''
}

async function start(): Promise<void> {
  resetResult()
  if (!requireSaveDir()) return
  await api.invoke('merge:start', { ts_files: [...tsFiles.value], mergeType: mergeType.value, name: taskName.value })
}

function clearAll(): void {
  tsDirLabel.value = ''
  tsFiles.value = []
  taskName.value = ''
  resetResult()
}

const unsubscribe = api.on('start-merge-ts-status', (msg) => {
  if (msg.progress !== -1) progress.value = msg.progress
  if (msg.status) status.value = msg.status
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
      <span class="row-label">视频片段</span>
      <div class="row-field drop-zone" @drop.prevent="onDrop" @dragover.prevent @dragenter.prevent>
        <el-input v-model="tsDirLabel" placeholder="选择一个包含TS流的目录或将所有TS文件拖拽至此" clearable>
          <template #suffix><el-icon class="clickable" title="选择TS文件" @click="chooseFiles"><FolderOpened /></el-icon></template>
        </el-input>
      </div>
    </div>
    <div class="form-row">
      <span class="row-label">合并名称</span>
      <el-input v-model="taskName" class="row-field" placeholder="[可空] 默认当前时间戳" clearable />
    </div>
    <div class="form-row actions">
      <el-radio-group v-model="mergeType">
        <el-radio value="speed">快速合并</el-radio>
        <el-radio value="transcoding">修复合并(慢|转码)</el-radio>
      </el-radio-group>
      <span class="count">共导入 {{ tsFiles.length }} 个视频片段</span>
      <el-button type="primary" :disabled="tsFiles.length === 0" @click="start">开始合并</el-button>
      <el-button type="danger" :disabled="tsFiles.length === 0" @click="clearAll">清空</el-button>
    </div>

    <div v-if="status" class="form-row result">
      <span class="row-label">{{ status === 'success' ? '查看文件' : '合并进度' }}</span>
      <el-progress v-if="status !== 'success'" type="circle" :percentage="progress" status="success" :width="100" />
      <el-button v-else type="success" @click="api.invoke('shell:open-dir', resultDir)">打开文件夹</el-button>
      <el-button v-if="resultPath" type="success" @click="api.invoke('player:open', resultPath)">播放视频</el-button>
    </div>

    <div v-if="status && status !== 'success'" class="form-row">
      <span class="row-label">日志</span>
      <el-input v-model="status" class="row-field" type="textarea" :rows="4" readonly />
    </div>
  </div>
</template>
