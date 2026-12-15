import { reactive } from 'vue'
import type { UpdateState, UpdateTrigger } from '../../../shared/types'
import { api } from '../api'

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
	const install = (): Promise<void> => api.invoke('update:install')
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
