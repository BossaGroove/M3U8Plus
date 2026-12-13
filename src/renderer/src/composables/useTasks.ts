import { ref } from 'vue'
import type { VideoTask } from '../../../shared/types'
import { api } from '../api'

// Module-level state: the task list is shared by every component that calls useTasks().
const tasks = ref<VideoTask[]>([])
/** Whether the user stopped a task (from tasks:toggle); drives the Stop / Restart label. */
const stopped = ref<Record<number, boolean>>({})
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

  async function clear(): Promise<void> {
    await api.invoke('tasks:clear')
    tasks.value = []
  }

  async function remove(id: number): Promise<void> {
    const removed = await api.invoke('tasks:delete', id)
    if (!removed) return
    const index = tasks.value.findIndex((t) => t.id === removed.id)
    if (index >= 0) tasks.value.splice(index, 1)
  }

  async function toggle(id: number): Promise<void> {
    const runningNow = await api.invoke('tasks:toggle', id)
    if (runningNow !== null) stopped.value[id] = !runningNow
  }

  return { tasks, stopped, sharedForm, load, clear, remove, toggle }
}
