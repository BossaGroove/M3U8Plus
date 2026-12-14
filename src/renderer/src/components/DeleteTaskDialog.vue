<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { VideoTask } from '../../../shared/types'
import { useT } from '../i18n'

/** Confirms deleting the selected tasks (some are unfinished downloads), optionally with the segments downloaded so far. */
const props = defineProps<{ tasks: VideoTask[] }>()
const emit = defineEmits<{ confirm: [deleteFiles: boolean]; cancel: [] }>()
const t = useT()
const deleteFiles = ref(false)
const one = computed(() => (props.tasks.length === 1 ? props.tasks[0] : null))
watch(
	() => props.tasks,
	() => (deleteFiles.value = false)
)
</script>

<template>
	<el-dialog
		:model-value="tasks.length > 0"
		:title="one ? t('deleteDialog.title') : t('deleteDialog.titleMany', { count: tasks.length })"
		width="480px"
		align-center
		class="delete-dialog"
		@close="emit('cancel')"
	>
		<p class="delete-message">{{ one ? t('deleteDialog.message', { name: one.taskName }) : t('deleteDialog.messageMany', { count: tasks.length }) }}</p>
		<el-checkbox v-model="deleteFiles" class="delete-files">{{ t('deleteDialog.deleteFiles') }}</el-checkbox>
		<template #footer>
			<el-button class="delete-cancel" @click="emit('cancel')">{{ t('deleteDialog.cancel') }}</el-button>
			<el-button type="danger" class="delete-confirm" @click="emit('confirm', deleteFiles)">{{ t('deleteDialog.confirm') }}</el-button>
		</template>
	</el-dialog>
</template>
