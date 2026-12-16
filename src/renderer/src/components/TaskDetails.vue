<script lang="ts">
import { ref } from 'vue'

const HEIGHT_KEY = 'taskDetailsHeight'
// Module-level: the chosen tab and the height stay when the panel closes and opens again.
const savedTab = ref<'general' | 'request'>('general')
// 0 until the panel first opens: then 40% of the space, until the user drags it.
const savedHeight = ref(Number(localStorage.getItem(HEIGHT_KEY)) || 0)
</script>

<script setup lang="ts">
import { Close, FolderOpened } from '@element-plus/icons-vue'
import { computed, onBeforeUnmount, onMounted, watch } from 'vue'
import type { TaskDetails, VideoTask } from '../../../shared/types'
import { api } from '../api'
import { canEdit, isFinished } from '../../../shared/tasks'
import { useTasks } from '../composables/useTasks'
import { useT } from '../i18n'
import { isWindows } from '../platform'
import { clock, qualityText, sizeText, speedOf, statusText, timeLeftOf, timeText } from '../progress'

/**
 * The panel under the task list: the row clicked last, like a torrent client's details. General shows the
 * segment map, transfer figures and what was downloaded; Request shows where it came from. Values that change
 * while the task runs (segment map, bytes, time active, connections) are asked for once a second.
 */
const props = defineProps<{ task: VideoTask }>()
/** `edit`: Edit was clicked (the task list opens the dialog). */
const emit = defineEmits<{ edit: [] }>()
const t = useT()
// × closes the panel by clearing the selection (the panel shows while something is selected).
const { clearSelection } = useTasks()

const MIN_HEIGHT = 140
const tab = savedTab
const height = savedHeight

const details = ref<TaskDetails | null>(null)
let timer: ReturnType<typeof setInterval> | undefined
async function refresh(): Promise<void> {
	const id = props.task.id
	const reply = await api.invoke('tasks:details', id)
	if (id === props.task.id) details.value = reply
}
watch(
	() => props.task.id,
	() => {
		details.value = null
		void refresh()
		clearInterval(timer)
		timer = setInterval(() => void refresh(), 1000)
	},
	{ immediate: true }
)
onBeforeUnmount(() => clearInterval(timer))

const none = computed(() => t('details.unknown'))
const or = (value: string | undefined | null): string => value || none.value

/** The segment map as one gradient: runs of done, in-flight, failed and pending segments, at most 400 cells. */
const segmentMap = computed(() => {
	const map = details.value?.segments ?? ''
	if (!map) return ''
	const cells = Math.min(400, map.length)
	const per = map.length / cells
	const colors: string[] = []
	for (let i = 0; i < cells; i++) {
		const part = map.slice(Math.floor(i * per), Math.max(Math.floor(i * per) + 1, Math.floor((i + 1) * per)))
		colors.push(
			part.includes('f') ? 'var(--seg-failed)' : part.includes('r') ? 'var(--seg-active)' : !part.replace(/d/g, '') ? 'var(--seg-done)' : part.includes('d') ? 'var(--seg-partial)' : 'var(--seg-pending)'
		)
	}
	const stops: string[] = []
	let start = 0
	for (let i = 1; i <= cells; i++) {
		if (i < cells && colors[i] === colors[start]) continue
		stops.push(`${colors[start]} ${((start * 100) / cells).toFixed(3)}% ${((i * 100) / cells).toFixed(3)}%`)
		start = i
	}
	return `linear-gradient(to right, ${stops.join(', ')})`
})
const segmentCount = computed(() => {
	const map = details.value?.segments ?? ''
	return map ? t('details.segmentsDone', { done: map.replace(/[^d]/g, '').length, total: map.length }) : ''
})

const quality = computed(() => (props.task.quality && qualityText(t, props.task.quality)) || none.value)

const encryption = computed(() => {
	const { encrypted, myKeyIV } = props.task
	if (encrypted === undefined) return none.value
	return encrypted ? (myKeyIV ? t('details.encryptedCustom') : t('details.encryptedPlaylist')) : t('details.notEncrypted')
})

const transfer = computed(() => {
	const d = details.value
	return [
		{ key: 'status', label: t('details.status'), value: statusText(t, props.task) },
		{ key: 'downloaded', label: t('details.downloaded'), value: d && d.bytes > 0 ? sizeText(t, d.bytes) : none.value },
		{ key: 'speed', label: t('details.speed'), value: or(speedOf(t, props.task)) },
		{ key: 'time-left', label: t('details.timeLeft'), value: or(timeLeftOf(t, props.task)) },
		{ key: 'time-active', label: t('details.timeActive'), value: d && d.activeSeconds > 0 ? timeText(t, d.activeSeconds) : none.value },
		{ key: 'connections', label: t('details.connections'), value: d?.connections ? t('details.connectionsValue', d.connections) : none.value }
	]
})

/**
 * A finished download: the panel points at its video (next to its folder for an on-demand one), saying so when it's
 * gone, and at the segment folder only while that still exists (U10: it showed the folder and a file name that read
 * as a file inside it).
 */
const finished = computed(() => isFinished(props.task) && Boolean(props.task.videopath))
// Until the first details arrive, the video is taken to be there.
const videoMissing = computed(() => finished.value && details.value?.videoExists === false)
const where = computed(() => {
	const task = props.task
	if (!finished.value) {
		return [
			{ key: 'file-name', label: t('details.fileName'), value: `${task.taskName}.mp4`, missing: false },
			{ key: 'folder', label: t('details.folder'), value: task.dir, missing: false }
		]
	}
	return [
		{ key: 'video', label: t('details.video'), value: videoMissing.value ? `${task.videopath} (${t('details.videoMissing')})` : task.videopath, missing: videoMissing.value },
		...(details.value?.folderExists ? [{ key: 'folder', label: t('details.segmentFolder'), value: task.dir, missing: false }] : [])
	]
})

const information = computed(() => {
	const task = props.task
	return [
		...where.value,
		{ key: 'quality', label: t('details.quality'), value: quality.value },
		{ key: 'added', label: t('details.added'), value: task.time },
		{ key: 'completed', label: t('details.completed'), value: or(task.completedAt) },
		{ key: 'duration', label: t('details.duration'), value: task.duration ? clock(task.duration) : none.value },
		{ key: 'encryption', label: t('details.encryption'), value: encryption.value },
		{ key: 'retries', label: t('details.retries'), value: task.isLiving || task.retries === undefined ? none.value : String(task.retries) },
		{ key: 'segments', label: t('details.segments'), value: task.isLiving ? String(task.segment_downloaded) : task.segment_total ? String(task.segment_total) : none.value }
	]
})

const request = computed(() => {
	const task = props.task
	const headerNames = Object.keys(task.headers ?? {})
	return [
		{ key: 'url', label: t('details.playlistUrl'), value: task.url, mono: true },
		{ key: 'master-url', label: t('details.masterUrl'), value: or(task.masterUrl), mono: !!task.masterUrl },
		{ key: 'url-prefix', label: t('details.urlPrefix'), value: or(task.url_prefix), mono: !!task.url_prefix },
		// Names only: header values (cookies, tokens) are never shown.
		{ key: 'headers', label: t('details.headers'), value: headerNames.length ? headerNames.join(', ') : t('details.noneSet'), mono: false },
		{ key: 'custom-key', label: t('details.customKey'), value: task.myKeyIV ? t('details.set') : t('details.noneSet'), mono: false },
		{ key: 'delete-segments', label: t('details.deleteSegments'), value: task.isLiving ? none.value : task.taskIsDelTs ? t('details.yes') : t('details.no'), mono: false }
	]
})

// A video file that is there (not one moved or deleted since: U10, Play did nothing then).
const playable = computed(() => Boolean(props.task.videopath) && details.value?.videoExists !== false)
/** Plays the video with the system's default player (QuickTime, IINA, VLC…), not the built-in one. */
const play = async (): Promise<void> => void (await api.invoke('tasks:play', props.task.id))
const openFolder = async (): Promise<void> => void (await api.invoke('shell:open-dir', props.task.dir))
/** Finished: the video selected in Finder (or, if it's gone, the nearest folder that exists). */
const reveal = async (): Promise<void> => void (await api.invoke('shell:open-dir', props.task.videopath))

// Drag the top edge (or use ↑ / ↓ on it) to make the panel taller or shorter; the height is remembered.
const panel = ref<HTMLElement | null>(null)
// The tab's height, followed as the window changes size: the panel is shown no taller than leaves the list its
// room, and the remembered height comes back when the window grows again (U14).
const tabHeight = ref(600)
let tabObserver: ResizeObserver | undefined
function maxHeight(): number {
	return Math.max(MIN_HEIGHT, tabHeight.value - 160)
}
const shownHeight = computed(() => Math.min(height.value || 260, maxHeight()))
function setHeight(value: number): void {
	height.value = Math.round(Math.max(MIN_HEIGHT, Math.min(maxHeight(), value)))
	localStorage.setItem(HEIGHT_KEY, String(height.value))
}
onMounted(() => {
	const tab = panel.value?.parentElement
	if (tab) {
		tabHeight.value = tab.clientHeight
		tabObserver = new ResizeObserver(() => (tabHeight.value = tab.clientHeight))
		tabObserver.observe(tab)
	}
	if (!height.value) height.value = Math.round(Math.max(180, Math.min(320, tabHeight.value * 0.4)))
})
onBeforeUnmount(() => tabObserver?.disconnect())
function startResize(event: PointerEvent): void {
	const handle = event.currentTarget as HTMLElement
	const startY = event.clientY
	const startHeight = shownHeight.value
	handle.setPointerCapture(event.pointerId)
	const move = (e: PointerEvent): void => setHeight(startHeight + startY - e.clientY)
	const up = (): void => {
		handle.removeEventListener('pointermove', move)
		handle.removeEventListener('pointerup', up)
		handle.removeEventListener('pointercancel', up)
	}
	handle.addEventListener('pointermove', move)
	handle.addEventListener('pointerup', up)
	handle.addEventListener('pointercancel', up)
}
function resizeByKey(event: KeyboardEvent): void {
	if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
	event.preventDefault()
	setHeight(shownHeight.value + (event.key === 'ArrowUp' ? 20 : -20))
}
</script>

<template>
	<section ref="panel" class="task-details" :style="{ height: `${shownHeight}px` }" :aria-label="t('details.title')">
		<div
			class="details-resize"
			role="separator"
			aria-orientation="horizontal"
			:aria-label="t('details.resize')"
			:aria-valuenow="shownHeight"
			tabindex="0"
			@pointerdown.prevent="startResize"
			@keydown="resizeByKey"
		></div>
		<div class="details-head">
			<div class="details-tabs" role="tablist">
				<button type="button" role="tab" class="details-tab general-tab" :class="{ active: tab === 'general' }" :aria-selected="tab === 'general'" @click="tab = 'general'">
					{{ t('details.general') }}
				</button>
				<button type="button" role="tab" class="details-tab request-tab" :class="{ active: tab === 'request' }" :aria-selected="tab === 'request'" @click="tab = 'request'">
					{{ t('details.request') }}
				</button>
			</div>
			<el-button size="small" class="details-edit" :disabled="!canEdit(task)" @click="emit('edit')">{{ t('details.edit') }}</el-button>
			<el-button size="small" type="primary" class="details-play" :disabled="!playable" @click="play">{{ t('taskList.play') }}</el-button>
			<!-- The right-click menu's words for the same things (U10). -->
			<el-button v-if="finished" size="small" class="details-reveal" @click="reveal">
				{{ t(isWindows ? 'native.taskMenu.showInExplorer' : 'native.taskMenu.showInFinder') }}
			</el-button>
			<el-button v-else size="small" class="details-open-folder" @click="openFolder">{{ t('native.taskMenu.openFolder') }}</el-button>
			<el-button class="details-close" text circle size="small" :icon="Close" :aria-label="t('details.close')" :title="t('details.close')" @click="clearSelection" />
		</div>
		<div v-if="tab === 'general'" class="details-body" role="tabpanel">
			<div class="segment-row">
				<span class="field-label">{{ t('details.segmentMap') }}</span>
				<span v-if="task.isLiving" class="segment-live">{{ t('details.liveNoLength') }}</span>
				<span v-else-if="segmentMap" class="segment-map" role="img" :aria-label="segmentCount" :style="{ background: segmentMap }"></span>
				<span v-else class="segment-live">{{ none }}</span>
				<span class="segment-count">{{ segmentCount }}</span>
			</div>
			<h3 class="details-heading">{{ t('details.transfer') }}</h3>
			<dl class="details-grid">
				<div v-for="field in transfer" :key="field.key" class="field" :class="`field-${field.key}`">
					<dt class="field-label">{{ field.label }}</dt>
					<dd class="field-value" :title="field.value">{{ field.value }}</dd>
				</div>
			</dl>
			<h3 class="details-heading">{{ t('details.information') }}</h3>
			<dl class="details-grid">
				<div v-for="field in information" :key="field.key" class="field" :class="[`field-${field.key}`, { 'field-missing': 'missing' in field && field.missing }]">
					<dt class="field-label">
						{{ field.label }}
						<el-button
							v-if="field.key === 'folder'"
							class="folder-open"
							text
							circle
							size="small"
							:icon="FolderOpened"
							:aria-label="t('taskList.openFolder')"
							@click="openFolder"
						/>
					</dt>
					<dd class="field-value" :title="field.value">{{ field.value }}</dd>
				</div>
			</dl>
		</div>
		<div v-else class="details-body" role="tabpanel">
			<dl class="details-list">
				<div v-for="field in request" :key="field.key" class="field" :class="`field-${field.key}`">
					<dt class="field-label">{{ field.label }}</dt>
					<dd class="field-value" :class="{ mono: field.mono }" :title="field.value">{{ field.value }}</dd>
				</div>
			</dl>
		</div>
	</section>
</template>
