<script setup lang="ts">
import { ElMessage, ElNotification } from 'element-plus'
import { ref } from 'vue'
import { api } from '../api'
import { useConfig } from '../composables/useConfig'
import { useTasks } from '../composables/useTasks'
import { useT } from '../i18n'

const t = useT()
const { requireSaveDir } = useConfig()
const { sharedForm } = useTasks()
const m3u8Urls = ref('')

async function submit(): Promise<void> {
  if (!requireSaveDir()) return
  if (!m3u8Urls.value) {
    ElMessage({ type: 'error', message: t('batch.invalidSource'), offset: 100, duration: 1000 })
    return
  }
  const reply = await api.invoke('tasks:add-batch', {
    m3u8_urls: m3u8Urls.value,
    headers: sharedForm.value.headers,
    taskIsDelTs: sharedForm.value.taskIsDelTs,
    myKeyIV: '',
    taskName: ''
  })
  if (!reply.messageKey) return
  ElNotification({
    title: t('common.notice'),
    type: reply.code === 0 ? 'success' : 'error',
    message: t(`addTask.${reply.messageKey}`, reply.params ?? {}),
    showClose: true,
    duration: 3000,
    position: 'bottom-right'
  })
}
</script>

<template>
  <el-form label-width="auto" class="batch-form">
    <el-form-item :label="t('batch.sources')">
      <el-input v-model="m3u8Urls" type="textarea" :rows="6" :placeholder="t('batch.sourcesPlaceholder')" />
    </el-form-item>
    <el-form-item :label="t('newTask.headers')">
      <el-input v-model="sharedForm.headers" type="textarea" :rows="4" :placeholder="t('newTask.headersPlaceholder')" />
    </el-form-item>
    <el-form-item :label="t('newTask.afterMerge')">
      <el-checkbox v-model="sharedForm.taskIsDelTs">{{ t('newTask.deleteSegments') }}</el-checkbox>
    </el-form-item>
    <el-form-item>
      <el-button type="primary" class="wide-button" @click="submit">{{ t('batch.start') }}</el-button>
    </el-form-item>
  </el-form>
</template>
