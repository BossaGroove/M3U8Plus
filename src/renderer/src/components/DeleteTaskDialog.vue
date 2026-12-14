<script setup lang="ts">
import { ref, watch } from 'vue'
import type { VideoTask } from '../../../shared/types'
import { useT } from '../i18n'

/** Confirms deleting an unfinished on-demand task, optionally with the segments downloaded so far. */
const props = defineProps<{ task: VideoTask | null }>()
const emit = defineEmits<{ confirm: [deleteFiles: boolean]; cancel: [] }>()
const t = useT()
const deleteFiles = ref(false)
watch(
  () => props.task,
  () => (deleteFiles.value = false)
)
</script>

<template>
  <el-dialog :model-value="task !== null" :title="t('deleteDialog.title')" width="480px" align-center class="delete-dialog" @close="emit('cancel')">
    <p class="delete-message">{{ t('deleteDialog.message', { name: task?.taskName ?? '' }) }}</p>
    <el-checkbox v-model="deleteFiles" class="delete-files">{{ t('deleteDialog.deleteFiles') }}</el-checkbox>
    <template #footer>
      <el-button class="delete-cancel" @click="emit('cancel')">{{ t('deleteDialog.cancel') }}</el-button>
      <el-button type="danger" class="delete-confirm" @click="emit('confirm', deleteFiles)">{{ t('deleteDialog.confirm') }}</el-button>
    </template>
  </el-dialog>
</template>
