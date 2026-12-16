<script setup lang="ts">
import { Upload } from '@element-plus/icons-vue'
import { ElMessage, ElNotification } from 'element-plus'
import { ref } from 'vue'
import { BATCH_MAX_ENTRIES, CSV_FILE_MAX_MB, checkEntries, parseCsvFile, parseSources, toSourcesLine } from '../../../shared/batch'
import type { Problem } from '../../../shared/types'
import { api } from '../api'
import { useConfig } from '../composables/useConfig'
import { i18n, useT } from '../i18n'
import { isWindows } from '../platform'
import ProblemsDialog from './ProblemsDialog.vue'
import SettingLabel from './SettingLabel.vue'

const t = useT()
const { requireSaveDir } = useConfig()
// This tab's own headers and "Delete TS segments", kept while the app runs (they used to be shared with New
// Download, U3).
const headers = ref('')
const deleteSegments = ref(true)
const sources = ref('')
const fileInput = ref<HTMLInputElement>()

const problemsVisible = ref(false)
const problemsTitle = ref('')
const problems = ref<Problem[]>([])

function showProblems(title: string, list: Problem[]): void {
	problemsTitle.value = title
	problems.value = list
	problemsVisible.value = true
}

/** Checks every line first; if any has a problem, nothing is added. Once added, the Sources box is cleared. */
async function submit(): Promise<void> {
	if (!requireSaveDir()) return
	const parsed = parseSources(sources.value)
	if (parsed.entries.length === 0 && parsed.problems.length === 0) {
		ElMessage({ type: 'error', message: t('batch.invalidSource'), offset: 100, duration: 1000 })
		return
	}
	// The main process takes at most this many in one batch: said here, instead of nothing happening (D52).
	if (parsed.entries.length > BATCH_MAX_ENTRIES) return showProblems(t('batch.problemsTitle'), [{ key: 'tooManyLines', params: { max: BATCH_MAX_ENTRIES.toLocaleString(i18n.global.locale.value) } }])
	const checked = checkEntries(parsed.entries, isWindows)
	const found = [...parsed.problems, ...checked.problems].sort((a, b) => (a.line ?? 0) - (b.line ?? 0))
	if (found.length) return showProblems(t('batch.problemsTitle'), found)

	const reply = await api.invoke('tasks:add-batch', {
		entries: checked.entries,
		headers: headers.value,
		taskIsDelTs: deleteSegments.value
	})
	if (reply.problems?.length) return showProblems(t('batch.problemsTitle'), reply.problems)
	// Added: the sources are done with. On problems they stay, to be fixed.
	if (reply.code === 0) sources.value = ''
	if (!reply.messageKey) return
	ElNotification({
		title: t('common.notice'),
		type: 'success',
		message: t(`addTask.${reply.messageKey}`, reply.params ?? {}),
		showClose: true,
		duration: 3000,
		position: 'bottom-right'
	})
}

/** Appends the rows of a CSV file (header row: url, optional filename) to the Sources box. */
async function importCsv(event: Event): Promise<void> {
	const input = event.target as HTMLInputElement
	const file = input.files?.[0]
	// Lets the same file be chosen again after fixing it.
	input.value = ''
	if (!file) return
	const title = t('batch.importProblemsTitle', { file: file.name })
	if (file.size > CSV_FILE_MAX_MB * 1024 * 1024) return showProblems(title, [{ key: 'fileTooLarge', params: { max: CSV_FILE_MAX_MB } }])
	let text: string
	try {
		text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
	} catch {
		return showProblems(title, [{ key: 'notUtf8' }])
	}
	const { entries, problems: found } = parseCsvFile(text)
	if (found.length) return showProblems(title, found)
	const lines = entries.map(toSourcesLine).join('\n')
	const current = sources.value.trimEnd()
	sources.value = current ? `${current}\n${lines}` : lines
	ElMessage({ type: 'success', message: t('batch.imported', entries.length), offset: 100, duration: 2000 })
}
</script>

<template>
	<el-form label-width="auto" class="batch-form">
		<el-form-item class="sources-row">
			<template #label><SettingLabel :label="t('batch.sources')" :hint="t('batch.sourcesHint')" /></template>
			<el-input v-model="sources" type="textarea" :rows="6" class="sources" :placeholder="t('batch.sourcesPlaceholder')" />
			<el-button class="import-csv" :icon="Upload" @click="fileInput?.click()">{{ t('batch.importCsv') }}</el-button>
			<input ref="fileInput" type="file" accept=".csv,text/csv" class="file-input" @change="importCsv" />
		</el-form-item>
		<el-form-item :label="t('newTask.headers')">
			<el-input v-model="headers" class="batch-headers" type="textarea" :rows="4" :placeholder="t('newTask.headersPlaceholder')" />
		</el-form-item>
		<el-form-item :label="t('newTask.afterMerge')">
			<el-checkbox v-model="deleteSegments" class="delete-segments">{{ t('newTask.deleteSegments') }}</el-checkbox>
		</el-form-item>
		<el-form-item>
			<el-button type="primary" class="wide-button download-all" @click="submit">{{ t('batch.start') }}</el-button>
		</el-form-item>
		<ProblemsDialog v-model="problemsVisible" :title="problemsTitle" :problems="problems" />
	</el-form>
</template>
