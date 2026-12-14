<script setup lang="ts">
import { QuestionFilled } from '@element-plus/icons-vue'

/** A settings row label; with `hint`, a small icon after it shows the explanation on hover or keyboard focus. */
defineProps<{ label: string; hint?: string }>()
</script>

<template>
  <span class="row-label">
    {{ label }}
    <el-tooltip v-if="hint" :content="hint" placement="top" popper-class="settings-tip" :show-after="150">
      <el-icon class="row-help" tabindex="0" role="img" :aria-label="hint"><QuestionFilled /></el-icon>
    </el-tooltip>
  </span>
</template>
