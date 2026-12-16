<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { canStop, isUnfinishedVod } from '../../../shared/tasks'
import type { VideoTask } from '../../../shared/types'
import { useT } from '../i18n'

/** Confirms deleting the selected tasks (some are unfinished downloads), optionally with the segments downloaded so far. */
const props = defineProps<{ tasks: VideoTask[] }>()
const emit = defineEmits<{ confirm: [deleteFiles: boolean]; cancel: [] }>()
const t = useT()
const deleteFiles = ref(false)
const one = computed(() => (props.tasks.length === 1 ? props.tasks[0] : null))
/**
 * Says the download stops only when one is running or waiting (U16), the recording when it is a live one (U9).
 */
const message = computed(() => {
	const running = props.tasks.some(canStop)
	const task = one.value
	if (task) return t(task.isLiving && running ? 'deleteDialog.messageRecording' : running ? 'deleteDialog.messageRunning' : 'deleteDialog.message', { name: task.taskName })
	return t(running ? 'deleteDialog.messageManyRunning' : 'deleteDialog.messageMany', { count: props.tasks.length })
})
/** Only on-demand downloads leave segments in a folder: a recording's go straight into its video. */
const hasSegments = computed(() => props.tasks.some(isUnfinishedVod))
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
		<p class="delete-message">{{ message }}</p>
		<el-checkbox v-if="hasSegments" v-model="deleteFiles" class="delete-files">{{ t('deleteDialog.deleteFiles') }}</el-checkbox>
		<template #footer>
			<el-button class="delete-cancel" @click="emit('cancel')">{{ t('deleteDialog.cancel') }}</el-button>
			<el-button type="danger" class="delete-confirm" @click="emit('confirm', deleteFiles)">{{ t('deleteDialog.confirm') }}</el-button>
		</template>
	</el-dialog>
</template>
