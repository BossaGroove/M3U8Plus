<script setup lang="ts">
import { ElMessage, ElNotification } from 'element-plus'
import { ref } from 'vue'
import { api } from '../api'
import { useConfig } from '../composables/useConfig'
import { useTasks } from '../composables/useTasks'

const { requireSaveDir } = useConfig()
const { sharedForm } = useTasks()
const m3u8Urls = ref('')

async function submit(): Promise<void> {
  if (!requireSaveDir()) return
  if (!m3u8Urls.value) {
    ElMessage({ type: 'error', message: '请输入正确的M3U8-URL', offset: 100, duration: 1000 })
    return
  }
  const reply = await api.invoke('tasks:add-batch', {
    m3u8_urls: m3u8Urls.value,
    headers: sharedForm.value.headers,
    taskIsDelTs: sharedForm.value.taskIsDelTs,
    myKeyIV: '',
    taskName: ''
  })
  ElNotification({
    title: '提示',
    type: reply.code === 0 ? 'success' : 'error',
    message: reply.message,
    showClose: true,
    duration: 3000,
    position: 'bottom-right'
  })
}
</script>

<template>
  <el-form label-width="130px" class="batch-form">
    <el-form-item label="批量视频源">
      <el-input
        v-model="m3u8Urls"
        type="textarea"
        :rows="6"
        :placeholder="'请输入一行一个M3U8视频源，格式：视频源----任务名（可空）,例如：\nhttps://host/index1.m3u8----第一个视频\nhttps://host/index2.m3u8----第二个视频\nhttps://host/index3.m3u8'"
      />
    </el-form-item>
    <el-form-item label="附加头">
      <el-input
        v-model="sharedForm.headers"
        type="textarea"
        :rows="4"
        :placeholder="'[可空] 请输入一行一个Header，例如：\nOrigin: http://www.host.com\nReferer: http://www.host.com'"
      />
    </el-form-item>
    <el-form-item label="合并完成">
      <el-checkbox v-model="sharedForm.taskIsDelTs">删除TS片段</el-checkbox>
    </el-form-item>
    <el-form-item>
      <el-button type="primary" class="wide-button" @click="submit">批量下载</el-button>
    </el-form-item>
  </el-form>
</template>
