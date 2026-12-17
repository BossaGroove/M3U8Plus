<script setup lang="ts">
import { Close, Delete, RefreshRight, Tickets, VideoPause, VideoPlay } from '@element-plus/icons-vue'
import { ElMessageBox } from 'element-plus'
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { urlProblem } from '../../../shared/batch'
import { canEdit, canRetry, canStart, canStop, isClearable, isFinished, isRecording, isUnfinishedVod, startOrStop } from '../../../shared/tasks'
import type { VideoTask } from '../../../shared/types'
import { api } from '../api'
import { useConfig } from '../composables/useConfig'
import { useTasks } from '../composables/useTasks'
import { useT } from '../i18n'
import { isWindows } from '../platform'
import { rowProgress, speedOf, statusText, timeLeftOf } from '../progress'
import DeleteTaskDialog from './DeleteTaskDialog.vue'
import NewTaskDialog from './NewTaskDialog.vue'
import TaskDetails from './TaskDetails.vue'

/**
 * The download list: one row per task, oldest first. Click selects a row, ⌘-click or its checkbox adds or removes
 * one, ⇧-click selects a range; while rows are selected the list's header becomes their bar (Start / Stop / Retry /
 * Delete), so the toolbar never changes: New Download, Clear Finished Tasks, Start All, Stop All. The details panel
 * shows the row clicked last. Right-click shows the task menu (native, built by the main
 * process: taskMenu.ts). Double-click and Enter start or stop (pause) a download; double-click on a finished one
 * shows its video in Finder (never plays it: that opened too easily). ⌘C copies the selection's links, ⌘E edits a
 * stopped one, ⌘⌫ deletes.
 */
const t = useT()
const { tasks, selected, focused, selectedTasks, focusedTask, clearFinished, removeMany, act, selectOnly, toggle, selectRange, selectAll, clearSelection, onAdded } =
	useTasks()
const { activeTab, requireSaveDir } = useConfig()
const finishedCount = computed(() => tasks.value.filter(isClearable).length)
const startable = computed(() => selectedTasks.value.filter(canStart).length)
const stoppable = computed(() => selectedTasks.value.filter(canStop).length)
const retryable = computed(() => selectedTasks.value.filter(canRetry).length)
const anyStartable = computed(() => tasks.value.some(canStart))
const anyStoppable = computed(() => tasks.value.some(canStop))
const allSelected = computed(() => tasks.value.length > 0 && selected.value.length === tasks.value.length)
const someSelected = computed(() => selected.value.length > 0 && !allSelected.value)

const dialogVisible = ref(false)
/** What New Download's Source starts with: a URL pasted on this tab, else empty. */
const newTaskSource = ref('')
/** The stopped download the dialog edits (Edit in the details panel), or null when it adds one. */
const editTask = ref<VideoTask | null>(null)
/** The tasks whose Delete is being confirmed (some are unfinished downloads); empty when no dialog is open. */
const pendingDelete = ref<VideoTask[]>([])
const list = ref<HTMLElement | null>(null)

function openNewTask(source = ''): void {
	if (!requireSaveDir()) return
	editTask.value = null
	newTaskSource.value = source
	dialogVisible.value = true
}

function openEdit(task: VideoTask): void {
	editTask.value = task
	newTaskSource.value = ''
	dialogVisible.value = true
}

/** A dialog is open: New Download, Delete, or another tab's. */
/** Start All: what Select All + Start does, the paused and not started downloads in list order, within the limit. */
function startAll(): void {
	void api.invoke(
		'tasks:act',
		tasks.value.map((task) => task.id),
		'start'
	)
}

/**
 * Stop All: what Select All + Stop does, downloads pause and live recordings end. A recording can't record on once
 * stopped, so with any running it asks first (owner, 2026-12-17).
 */
async function stopAll(): Promise<void> {
	const recordings = tasks.value.filter(isRecording).length
	if (recordings) {
		const go = await ElMessageBox.confirm(t('taskList.stopAllLive', recordings), t('taskList.stopAll'), {
			confirmButtonText: t('taskList.stopAll'),
			cancelButtonText: t('common.cancel'),
			customClass: 'stop-all-confirm',
			type: 'warning'
		}).then(
			() => true,
			() => false
		)
		if (!go) return
	}
	void api.invoke(
		'tasks:act',
		tasks.value.map((task) => task.id),
		'stop'
	)
}

function dialogOpen(): boolean {
	return dialogVisible.value || [...document.querySelectorAll<HTMLElement>('.el-overlay')].some((overlay) => overlay.style.display !== 'none')
}

/** The Downloads tab is shown and no dialog is open. */
const tabIsFree = (): boolean => activeTab.value === 'download' && !dialogOpen()

/**
 * ⌘V on the Downloads tab with a URL on the clipboard: New Download opens with it as the source. Only when
 * nothing editable has the focus (a text field pastes as usual) and no dialog is open; other text is ignored.
 * The text comes with the paste itself, so the window never reads the clipboard on its own.
 */
function onPaste(event: ClipboardEvent): void {
	if (!tabIsFree()) return
	const target = event.target instanceof Element ? event.target : null
	const focused = document.activeElement
	const editable = (el: Element | null): boolean => !!el && (el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]') !== null || (el as HTMLElement).isContentEditable)
	if (editable(target) || editable(focused)) return
	const text = event.clipboardData?.getData('text/plain').trim() ?? ''
	if (!text || /\s/.test(text) || urlProblem(text)) return
	event.preventDefault()
	openNewTask(text)
}
onMounted(() => document.addEventListener('paste', onPaste))
onBeforeUnmount(() => document.removeEventListener('paste', onPaste))

/**
 * ⌘N, as File → New Download… on macOS (menu.ts) and Ctrl+N on Windows (no menu bar there): New Download from any
 * tab, the Downloads tab shown; nothing while a dialog is open (owner, 2026-12-16).
 */
function newDownloadFromAnywhere(): void {
	if (dialogOpen()) return
	activeTab.value = 'download'
	openNewTask()
}
const stopMenuNewDownload = api.on('show-new-download', newDownloadFromAnywhere)
onBeforeUnmount(stopMenuNewDownload)
function onShortcut(event: KeyboardEvent): void {
	if (!event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'n' || event.repeat) return
	event.preventDefault()
	newDownloadFromAnywhere()
}
if (isWindows) {
	onMounted(() => document.addEventListener('keydown', onShortcut))
	onBeforeUnmount(() => document.removeEventListener('keydown', onShortcut))
}

/** Double-click and Enter: the rule in startOrStop (finished tasks and live recordings: nothing). */
function startOrStopTasks(chosen: VideoTask[]): void {
	for (const run of startOrStop(chosen)) void api.invoke('tasks:act', run.ids, run.action)
}

/**
 * Double-click on a row (its two clicks selected it alone): a finished download's video selected in Finder /
 * Explorer, like the details panel's Show in Finder (owner, 2026-12-16); any other download starts or stops.
 */
function onRowDoubleClick(task: VideoTask, event: MouseEvent): void {
	if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return
	if (isFinished(task) && task.videopath) void api.invoke('shell:open-dir', task.videopath)
	else startOrStopTasks([task])
}

function onRowClick(task: VideoTask, event: MouseEvent): void {
	if (event.shiftKey) selectRange(task.id)
	else if (event.metaKey || event.ctrlKey) toggle(task.id)
	else selectOnly(task.id)
	list.value?.focus({ preventScroll: true })
}

/**
 * Right-click: the task menu for the selection. A row outside the selection is selected on its own first, as in
 * Finder; inside it, the menu acts on every selected row.
 */
function onRowContextMenu(task: VideoTask): void {
	if (!selected.value.includes(task.id)) selectOnly(task.id)
	list.value?.focus({ preventScroll: true })
	void api.invoke('tasks:context-menu', selectedTasks.value.map((item) => item.id))
}

// The task menu's Edit… and Delete… open this tab's dialogs.
const stopMenuActions = api.on('task-menu', (action, ids) => {
	const chosen = tasks.value.filter((task) => ids.includes(task.id))
	if (!chosen.length) return
	if (action === 'edit') openEdit(chosen[0])
	else askDelete(chosen)
})
onBeforeUnmount(stopMenuActions)

function toggleAll(): void {
	if (allSelected.value) clearSelection()
	else selectAll()
}

/**
 * Unfinished downloads ask whether to delete their segments too, and a running live recording asks first (U9: it
 * ended at once, and a live stream can't be recorded again); finished tasks go at once.
 */
function askDelete(chosen: VideoTask[] = selectedTasks.value): void {
	if (!chosen.length) return
	if (chosen.some((task) => isUnfinishedVod(task) || (task.isLiving && canStop(task)))) pendingDelete.value = chosen
	else void removeMany(chosen.map((task) => task.id))
}

async function confirmDelete(deleteFiles: boolean): Promise<void> {
	const ids = pendingDelete.value.map((task) => task.id)
	pendingDelete.value = []
	await removeMany(ids, deleteFiles)
}

function scrollToTask(id: number): void {
	void nextTick(() => list.value?.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' }))
}

/** ⌘A, Esc, ⌘⌫, ↑ / ↓, Enter, ⌘C, ⌘E while the list has the focus (Ctrl on Windows for ⌘C and ⌘E). */
function onKeydown(event: KeyboardEvent): void {
	const command = (isWindows ? event.ctrlKey : event.metaKey) && !event.altKey && !event.shiftKey
	const key = event.key.toLowerCase()
	if ((event.metaKey || event.ctrlKey) && key === 'a') {
		event.preventDefault()
		selectAll()
	} else if (event.key === 'Escape') clearSelection()
	// ⌘⌫ on macOS, as in Finder (U9: a plain Delete or Backspace deleted at once); Delete on Windows.
	else if (isWindows ? event.key === 'Delete' : event.metaKey && (event.key === 'Backspace' || event.key === 'Delete')) {
		event.preventDefault()
		askDelete()
	} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
		event.preventDefault()
		const ids = tasks.value.map((task) => task.id)
		if (!ids.length) return
		const at = focused.value === null ? -1 : ids.indexOf(focused.value)
		const next = ids[Math.max(0, Math.min(ids.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))]
		if (event.shiftKey && focused.value !== null) selectRange(next)
		else selectOnly(next)
		scrollToTask(next)
	} else if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
		event.preventDefault()
		// Held down, it would start and stop over and over.
		if (!event.repeat) startOrStopTasks(selectedTasks.value)
	} else if (command && key === 'c') {
		// Text selected somewhere (the details panel) is copied as usual.
		if (!selectedTasks.value.length || window.getSelection()?.toString()) return
		event.preventDefault()
		void api.invoke('tasks:copy-links', selectedTasks.value.map((task) => task.id))
	} else if (command && key === 'e') {
		event.preventDefault()
		const [task] = selectedTasks.value
		if (selectedTasks.value.length === 1 && canEdit(task)) openEdit(task)
	}
}

// A task added while the window is open (New Download, a batch) is scrolled into view at the bottom.
const stopWatchingAdds = onAdded((task) => scrollToTask(task.id))
onBeforeUnmount(stopWatchingAdds)
</script>

<template>
	<div class="task-tab">
		<div class="toolbar">
			<el-button type="primary" :icon="Tickets" @click="openNewTask()">{{ t('taskList.newTask') }}</el-button>
			<el-button class="clear-finished" :icon="Tickets" :disabled="finishedCount === 0" @click="clearFinished">
				{{ t('taskList.clearFinished', { count: finishedCount }) }}
			</el-button>
			<el-button class="start-all" :icon="VideoPlay" :disabled="!anyStartable" @click="startAll">{{ t('taskList.startAll') }}</el-button>
			<el-button class="stop-all" :icon="VideoPause" :disabled="!anyStoppable" @click="stopAll">{{ t('taskList.stopAll') }}</el-button>
		</div>
		<div class="task-table">
			<div class="task-head">
				<span class="check">
					<el-checkbox
						:model-value="allSelected"
						:indeterminate="someSelected"
						:disabled="!tasks.length"
						:aria-label="t('taskList.selectAll')"
						class="select-all"
						@change="toggleAll"
					/>
				</span>
				<div v-if="selectedTasks.length" class="selection-bar">
					<span class="selection-count">
						{{ t('taskList.selected', { count: selectedTasks.length }) }}
						<el-button class="clear-selection" text circle size="small" :icon="Close" :aria-label="t('taskList.clearSelection')" @click="clearSelection" />
					</span>
					<el-button class="bulk-start" type="primary" plain size="small" :icon="VideoPlay" :disabled="!startable" @click="act('start')">
						{{ t('taskList.start') }}<span class="bulk-count">{{ startable }}</span>
					</el-button>
					<el-button class="bulk-stop" type="primary" plain size="small" :icon="VideoPause" :disabled="!stoppable" @click="act('stop')">
						{{ t('taskList.stop') }}<span class="bulk-count">{{ stoppable }}</span>
					</el-button>
					<el-button class="bulk-retry" type="primary" plain size="small" :icon="RefreshRight" :disabled="!retryable" @click="act('retry')">
						{{ t('taskList.retry') }}<span class="bulk-count">{{ retryable }}</span>
					</el-button>
					<el-button class="bulk-delete" type="danger" plain size="small" :icon="Delete" @click="askDelete()">
						{{ t('taskList.delete') }}<span class="bulk-count">{{ selectedTasks.length }}</span>
					</el-button>
				</div>
				<template v-else>
					<span>{{ t('taskList.columns.name') }}</span>
					<span>{{ t('taskList.columns.progress') }}</span>
					<span>{{ t('taskList.columns.status') }}</span>
					<span>{{ t('taskList.columns.speed') }}</span>
					<span>{{ t('taskList.columns.timeLeft') }}</span>
					<span>{{ t('taskList.columns.added') }}</span>
				</template>
			</div>
			<ul
				ref="list"
				class="task-list"
				role="listbox"
				aria-multiselectable="true"
				:aria-label="t('tabs.download')"
				:aria-activedescendant="focused === null ? undefined : `task-${focused}`"
				tabindex="0"
				@keydown="onKeydown"
			>
				<li
					v-for="task in tasks"
					:id="`task-${task.id}`"
					:key="task.id"
					:data-id="task.id"
					class="item"
					:class="{ selected: selected.includes(task.id), focused: focused === task.id }"
					role="option"
					:aria-selected="selected.includes(task.id)"
					@click="onRowClick(task, $event)"
					@dblclick="onRowDoubleClick(task, $event)"
					@contextmenu.prevent="onRowContextMenu(task)"
				>
					<span class="check" @click.stop @dblclick.stop>
						<el-checkbox :model-value="selected.includes(task.id)" :aria-label="t('taskList.selectTask', { name: task.taskName })" @change="toggle(task.id)" />
					</span>
					<span class="name"><span class="value" :title="task.taskName">{{ task.taskName }}</span></span>
					<span class="progress-cell">
						<template v-if="rowProgress(task)">
							<span
								class="progress"
								:class="rowProgress(task)!.state"
								role="progressbar"
								:aria-valuenow="rowProgress(task)!.percent"
								aria-valuemin="0"
								aria-valuemax="100"
							>
								<span :style="{ width: `${rowProgress(task)!.percent}%` }"></span>
							</span>
							<span class="percent">{{ rowProgress(task)!.percent }}%</span>
						</template>
						<span v-else class="percent live">{{ t('taskList.live') }}</span>
					</span>
					<span class="status"><span class="value" :title="statusText(t, task)">{{ statusText(t, task) }}</span></span>
					<span class="speed">{{ speedOf(t, task) }}</span>
					<span class="left">{{ timeLeftOf(t, task) }}</span>
					<span class="added">{{ task.time }}</span>
				</li>
				<el-alert v-if="!tasks.length" class="empty-hint" :title="t('taskList.empty')" type="success" effect="light" :closable="false" center show-icon />
			</ul>
		</div>
		<TaskDetails v-if="focusedTask" :task="focusedTask" @edit="openEdit(focusedTask)" />
		<NewTaskDialog v-model="dialogVisible" :source="newTaskSource" :task="editTask" />
		<DeleteTaskDialog :tasks="pendingDelete" @confirm="confirmDelete" @cancel="pendingDelete = []" />
	</div>
</template>
