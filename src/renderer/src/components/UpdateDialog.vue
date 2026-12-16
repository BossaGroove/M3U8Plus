<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useUpdates } from '../composables/useUpdates'
import { useT } from '../i18n'
import { notesText } from '../whatsNew'

/**
 * The prompt for a found update (Settings → Software Update): its release notes, Skip This Version / Later /
 * Install and Restart. A manual check (Check Now, app menu) always shows its outcome, here or as a message; an
 * automatic check offers an update unless that version was skipped, and says nothing otherwise.
 */
const t = useT()
const { state, load, onUpdateState, install, skip } = useUpdates()
const visible = ref(false)
const installing = ref(false)

const offered = computed(() => {
	const status = state.status
	return status.state === 'available' || status.state === 'downloading' || status.state === 'ready' ? status : null
})
const notes = computed(() => (offered.value ? notesText(offered.value.notes) : ''))
const percent = computed(() => (state.status.state === 'downloading' ? state.status.percent : 0))

let stop: (() => void) | undefined
onMounted(() => {
	void load()
	stop = onUpdateState((next, trigger) => {
		const status = next.status
		if (status.state === 'error' && installing.value) {
			installing.value = false
			visible.value = false
			ElMessage({ type: 'error', message: t('update.installFailed'), offset: 100 })
			return
		}
		if (trigger === 'manual') {
			// Downloading: Download and Install Automatically found it; the prompt shows the progress, then Install
			// and Restart (D60: a manual check then showed nothing at all).
			if (status.state === 'available' || status.state === 'ready' || status.state === 'downloading') visible.value = true
			else if (status.state === 'none') ElMessage({ type: 'success', message: t('update.upToDate', { version: next.version }), offset: 100 })
			else if (status.state === 'error') ElMessage({ type: 'error', message: t(status.during === 'install' ? 'update.installFailed' : 'update.failed'), offset: 100 })
			else if (status.state === 'unsupported') ElMessage({ type: 'info', message: t('update.unsupported'), offset: 100 })
		} else if (trigger === 'auto' && status.state === 'available' && status.version !== next.skipped) {
			visible.value = true
		}
	})
})
onUnmounted(() => stop?.())

async function onInstall(): Promise<void> {
	installing.value = true
	if (!(await install())) installing.value = false
}

function onSkip(): void {
	if (offered.value) void skip(offered.value.version)
	visible.value = false
}
</script>

<template>
	<el-dialog v-if="offered" v-model="visible" :title="t('update.title', { version: offered.version })" width="520px" class="update-dialog" append-to-body>
		<p class="update-current">{{ t('update.current', { version: state.version }) }}</p>
		<div class="update-notes">{{ notes || t('update.noNotes') }}</div>
		<div v-if="state.status.state === 'downloading'" class="update-progress">
			<el-progress :percentage="percent" :stroke-width="6" />
		</div>
		<template #footer>
			<el-button v-if="state.status.state === 'available'" class="update-skip" @click="onSkip">{{ t('update.skip') }}</el-button>
			<el-button class="update-later" @click="visible = false">{{ t('update.later') }}</el-button>
			<el-button type="primary" class="update-install" :loading="installing || state.status.state === 'downloading'" @click="onInstall">{{ t('update.install') }}</el-button>
		</template>
	</el-dialog>
</template>
