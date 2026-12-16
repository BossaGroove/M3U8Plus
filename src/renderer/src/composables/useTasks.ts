import { computed, ref, watch } from 'vue'
import type { BulkAction, VideoTask } from '../../../shared/types'
import { api } from '../api'

// Module-level state: the task list is shared by every component that calls useTasks().
// Each task's status comes from the main process, so what the window shows always matches its real state.
// The list is in the order tasks were added: oldest first, newest at the end.
const tasks = ref<VideoTask[]>([])
let subscribed = false

/** Selected task ids, and the one clicked or arrowed to last (the details panel shows it). */
const selected = ref<number[]>([])
const focused = ref<number | null>(null)
/** The fixed end of a ⇧ range (⇧-click, ⇧↑ / ⇧↓): the row last clicked, ⌘-clicked or arrowed to without ⇧ (U13). */
const anchor = ref<number | null>(null)

function replace(task: VideoTask): void {
	const index = tasks.value.findIndex((t) => t.id === task.id)
	if (index >= 0) tasks.value[index] = task
}

// Tasks that are gone drop out of the selection.
watch(tasks, (list) => {
	const ids = new Set(list.map((task) => task.id))
	if (selected.value.some((id) => !ids.has(id))) selected.value = selected.value.filter((id) => ids.has(id))
	if (focused.value !== null && !ids.has(focused.value)) focused.value = selected.value[selected.value.length - 1] ?? null
	if (anchor.value !== null && !ids.has(anchor.value)) anchor.value = focused.value
})

/** Called with each task added while the window is open (the list scrolls it into view). */
const addedListeners = new Set<(task: VideoTask) => void>()

export function useTasks() {
	if (!subscribed) {
		subscribed = true
		api.on('task-notify-create', (task) => {
			tasks.value.push(task)
			for (const listener of addedListeners) listener(task)
		})
		api.on('task-notify-update', replace)
		api.on('task-notify-end', replace)
	}

	async function load(): Promise<void> {
		tasks.value = await api.invoke('tasks:list')
	}

	/** Removes the finished tasks; everything else stays as it is. */
	async function clearFinished(): Promise<void> {
		const removed = new Set(await api.invoke('tasks:clear-finished'))
		tasks.value = tasks.value.filter((task) => !removed.has(task.id))
	}

	/** Stops these tasks and removes them; `deleteFiles` also deletes unfinished on-demand tasks' segments. */
	async function removeMany(ids: number[], deleteFiles = false): Promise<void> {
		const removed = new Set(await api.invoke('tasks:delete-many', ids, deleteFiles))
		tasks.value = tasks.value.filter((task) => !removed.has(task.id))
	}

	/** Start / Stop / Retry on the selected tasks it suits. Status updates arrive as events. */
	async function act(action: BulkAction): Promise<void> {
		await api.invoke('tasks:act', [...selectedTasks.value.map((task) => task.id)], action)
	}

	const selectedTasks = computed(() => tasks.value.filter((task) => selected.value.includes(task.id)))
	const focusedTask = computed(() => tasks.value.find((task) => task.id === focused.value && selected.value.includes(task.id)) ?? null)

	/** A click on a row: only that task is selected. */
	function selectOnly(id: number): void {
		selected.value = [id]
		focused.value = id
		anchor.value = id
	}

	/** The checkbox or ⌘-click: adds or removes one task. */
	function toggle(id: number): void {
		if (selected.value.includes(id)) {
			selected.value = selected.value.filter((x) => x !== id)
			if (focused.value === id) focused.value = selected.value[selected.value.length - 1] ?? null
		} else {
			selected.value = [...selected.value, id]
			focused.value = id
		}
		anchor.value = focused.value
	}

	/**
	 * ⇧-click and ⇧↑ / ⇧↓: every task from the anchor to this one, which becomes the focused one. The anchor stays,
	 * so going back shrinks the range, as in Finder.
	 */
	function selectRange(id: number): void {
		const ids = tasks.value.map((task) => task.id)
		const start = anchor.value ?? focused.value
		const from = start === null ? -1 : ids.indexOf(start)
		if (from < 0) return selectOnly(id)
		const to = ids.indexOf(id)
		selected.value = ids.slice(Math.min(from, to), Math.max(from, to) + 1)
		focused.value = id
		anchor.value = ids[from]
	}

	function selectAll(): void {
		selected.value = tasks.value.map((task) => task.id)
		if (focused.value === null || !selected.value.includes(focused.value)) focused.value = selected.value[0] ?? null
	}

	function clearSelection(): void {
		selected.value = []
		focused.value = null
		anchor.value = null
	}

	function onAdded(listener: (task: VideoTask) => void): () => void {
		addedListeners.add(listener)
		return () => addedListeners.delete(listener)
	}

	return {
		tasks,
		selected,
		focused,
		selectedTasks,
		focusedTask,
		load,
		clearFinished,
		removeMany,
		act,
		selectOnly,
		toggle,
		selectRange,
		selectAll,
		clearSelection,
		onAdded
	}
}
