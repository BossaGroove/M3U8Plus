import { ref } from 'vue'
import type { TaskAction } from '../../../shared/tasks'
import type { VideoTask } from '../../../shared/types'
import { api } from '../api'

// Module-level state: the task list is shared by every component that calls useTasks().
// Each task's status comes from the main process, so the action button always matches its real state.
const tasks = ref<VideoTask[]>([])
let subscribed = false

function replace(task: VideoTask): void {
	const index = tasks.value.findIndex((t) => t.id === task.id)
	if (index >= 0) tasks.value[index] = task
}

/** Headers and "delete TS after merge" are shared by the new-task dialog and the batch tab. */
const sharedForm = ref({ headers: '', taskIsDelTs: true })

export function useTasks() {
	if (!subscribed) {
		subscribed = true
		api.on('task-notify-create', (task) => tasks.value.unshift(task))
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

	/** Stops the task and removes it; `deleteFiles` also deletes an on-demand task's downloaded segments. */
	async function remove(id: number, deleteFiles = false): Promise<void> {
		const removed = await api.invoke('tasks:delete', id, deleteFiles)
		if (!removed) return
		const index = tasks.value.findIndex((t) => t.id === removed.id)
		if (index >= 0) tasks.value.splice(index, 1)
	}

	/** Runs the task's action button: Pause / Resume / Retry (on-demand) or Stop (live). Status updates arrive as events. */
	async function act(task: VideoTask, action: TaskAction): Promise<void> {
		if (action === 'pause') await api.invoke('tasks:pause', task.id)
		else if (action === 'stop') await api.invoke('tasks:stop', task.id)
		else await api.invoke('tasks:resume', task.id)
	}

	return { tasks, sharedForm, load, clearFinished, remove, act }
}
