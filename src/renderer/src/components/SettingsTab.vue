<script setup lang="ts">
import { FolderOpened, View } from '@element-plus/icons-vue'
import { api } from '../api'
import { useConfig } from '../composables/useConfig'

const { config, chooseSaveDir, saveProxy } = useConfig()
</script>

<template>
  <div class="settings-tab">
    <div class="form-row">
      <span class="row-label">视频存储</span>
      <el-input v-model="config.config_save_dir" class="row-field" placeholder="请单击右侧按钮选择存储文件夹" readonly />
      <el-button type="primary" :icon="FolderOpened" @click="chooseSaveDir">浏览</el-button>
    </div>
    <div class="form-row">
      <span class="row-label">HTTP代理</span>
      <el-input v-model="config.config_proxy" class="row-field" placeholder="请输入HTTP代理(如：http://127.0.0.1:7890 )" @change="saveProxy" />
    </div>
    <div class="form-row">
      <span class="row-label">日志</span>
      <el-button type="primary" :icon="View" @click="api.invoke('shell:open-log-dir')">查看日志目录</el-button>
    </div>
  </div>
</template>
