<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { RecoveredFile } from '../../../shared/types'
import { api } from '../api'
import { useT } from '../i18n'

/** Saved files the app couldn't read at launch and set aside (D31): says what was reset and where the copy is. */
const t = useT()
const files = ref<RecoveredFile[]>([])
const visible = ref(false)

onMounted(async () => {
	files.value = await api.invoke('app:recovered-files')
	visible.value = files.value.length > 0
})
</script>

<template>
	<el-dialog v-if="files.length" v-model="visible" :title="t('recovery.title')" width="560px" class="recovery-notice" append-to-body>
		<p v-for="file in files" :key="file.copy" class="recovery-item">
			{{ t(file.kind === 'settings' ? 'recovery.settings' : 'recovery.tasks', { file: file.copy }) }}
		</p>
		<template #footer>
			<el-button type="primary" @click="visible = false">{{ t('common.ok') }}</el-button>
		</template>
	</el-dialog>
</template>
