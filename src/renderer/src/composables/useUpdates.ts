import { ElMessageBox } from 'element-plus'
import { reactive } from 'vue'
import { canStop } from '../../../shared/tasks'
import type { UpdateState, UpdateTrigger } from '../../../shared/types'
import { api } from '../api'
import { translate } from '../i18n'
import { useTasks } from './useTasks'

// Module-level state: Settings → Software Update and the update prompt share it.
const state = reactive<UpdateState>({ autoCheck: true, autoInstall: false, beta: false, lastChecked: '', skipped: '', version: '', status: { state: 'idle' } })
const listeners = new Set<(state: UpdateState, trigger: UpdateTrigger) => void>()

api.on('update-state', (next, trigger) => {
	Object.assign(state, next)
	for (const listener of listeners) listener(next, trigger)
})

export function useUpdates() {
	async function load(): Promise<void> {
		Object.assign(state, await api.invoke('update:get'))
	}
	/** Runs `listener` for every update-state message until the returned function is called. */
	function onUpdateState(listener: (state: UpdateState, trigger: UpdateTrigger) => void): () => void {
		listeners.add(listener)
		return () => listeners.delete(listener)
	}
	const check = (): Promise<void> => api.invoke('update:check')
	/**
	 * Install and Restart (the update prompt, Settings). With downloads running or waiting it asks first, as they
	 * stop (U12): false when the user keeps them going.
	 */
	async function install(): Promise<boolean> {
		const running = useTasks().tasks.value.filter(canStop)
		if (running.length) {
			const key = running.some((task) => task.isLiving) ? 'update.runningStopLive' : 'update.runningStop'
			const go = await ElMessageBox.confirm(translate(key, running.length), translate('update.install'), {
				confirmButtonText: translate('update.install'),
				cancelButtonText: translate('common.cancel'),
				customClass: 'update-confirm',
				type: 'warning'
			}).then(
				() => true,
				() => false
			)
			if (!go) return false
		}
		await api.invoke('update:install')
		return true
	}
	async function skip(version: string): Promise<void> {
		Object.assign(state, await api.invoke('update:skip', version))
	}
	async function saveAutoCheck(): Promise<void> {
		Object.assign(state, await api.invoke('config:set-update-auto-check', state.autoCheck === true))
	}
	async function saveAutoInstall(): Promise<void> {
		Object.assign(state, await api.invoke('config:set-update-auto-install', state.autoInstall === true))
	}
	async function saveBeta(): Promise<void> {
		Object.assign(state, await api.invoke('config:set-update-beta', state.beta === true))
	}
	return { state, load, onUpdateState, check, install, skip, saveAutoCheck, saveAutoInstall, saveBeta }
}
