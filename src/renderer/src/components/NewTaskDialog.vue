<script setup lang="ts">
import { FolderOpened, Link } from '@element-plus/icons-vue'
import { ElMessage, ElNotification, type InputInstance } from 'element-plus'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { isCustomKey, normalizeCustomKey } from '../../../shared/customKey'
import { fileUrlFromPath, isFileUrl } from '../../../shared/fileUrl'
import { fileNameProblem, normalizeFileName } from '../../../shared/fileName'
import type { PlaylistVariant, Problem, TaskAddReply, VideoTask } from '../../../shared/types'
import { api } from '../api'
import { useT } from '../i18n'
import { isWindows } from '../platform'
import { describeProblem } from '../problems'
import { qualityText } from '../progress'
import SettingLabel from './SettingLabel.vue'

const visible = defineModel<boolean>({ required: true })
/**
 * `source`: put in Source when the dialog opens (a URL pasted on the Downloads tab). `task`: the dialog edits this
 * stopped download instead of adding one (Edit in the details panel): its source, file name, headers and custom
 * key, prefilled; the segments it has are kept.
 */
const props = defineProps<{ source?: string; task?: VideoTask | null }>()
const t = useT()
/** The download being edited (set when the dialog opens), or null when adding one. */
const editing = ref<VideoTask | null>(null)
/**
 * Headers and "Delete TS segments" for new downloads: this dialog's own, kept between openings (they used to be
 * shared with the Batch tab, U3). While editing, the task's headers.
 */
const newHeaders = ref('')
const deleteSegments = ref(true)
const editHeaders = ref('')
const headersText = computed({
	get: () => (editing.value ? editHeaders.value : newHeaders.value),
	set: (value: string) => {
		if (editing.value) editHeaders.value = value
		else newHeaders.value = value
	}
})
/** Editing leaves New Download's own Custom Key and URL Prefix as they were. */
let kept: { key: string; prefix: string } | null = null
/** Why the source can't be used (a refusal, another video when editing): shown in the footer; the dialog stays open. */
const refusal = ref('')
const fileNameInput = ref<InputInstance>()
const sourceInput = ref<InputInstance>()

/**
 * Opened with a pasted URL (⌘V on the Downloads tab): the cursor goes to File Name, ready to paste a name;
 * otherwise to Source (U13).
 */
function onOpened(): void {
	if (!editing.value && props.source) fileNameInput.value?.focus()
	else sourceInput.value?.focus()
}

const m3u8Url = ref('')
const fileName = ref('')
/** Why the file name can't be used (shown under the field), from the rules here or the main process. */
const nameProblem = ref<Problem | null>(null)
const nameError = computed(() => (nameProblem.value ? describeProblem(t, nameProblem.value) : ''))
/** Shown under Custom Key when it isn't 32 or 64 hex digits. */
const keyInvalid = ref(false)
const urlPrefix = ref('')
const myKeyIV = ref('')
const playlists = ref<PlaylistVariant[]>([])
const playlistUri = ref('')
/** The source couldn't be checked: said in the footer (which is otherwise empty). */
const failed = ref(false)
const checking = ref(false)

/** Any change of the source invalidates a previously offered quality list, and what was said about the old one. */
function onUrlChange(): void {
	playlists.value = []
	playlistUri.value = ''
	failed.value = false
	refusal.value = ''
}
// Typed, chosen with the folder button or dropped (D48: only typing cleared the list, so OK downloaded the previous
// file's quality under the new file's name).
watch(m3u8Url, onUrlChange)

/** Each opening of the dialog: a reply to a check from an earlier one is ignored (D48). */
let session = 0

watch(visible, (open) => {
	if (!open) return
	session++
	checking.value = false
	nameProblem.value = null
	keyInvalid.value = false
	refusal.value = ''
	editing.value = props.task ?? null
	const task = editing.value
	if (task) {
		kept ??= { key: myKeyIV.value, prefix: urlPrefix.value }
		m3u8Url.value = task.masterUrl ?? task.url
		fileName.value = task.taskName
		// Origin / Referer the app added from the old link's host are left out: the new link gets its own.
		const origin = (task.masterUrl ?? task.url).match(/^https?:\/\/[^/]*/)?.[0]
		editHeaders.value = Object.entries(task.headers ?? {})
			.filter(([name, value]) => !(/^(origin|referer)$/i.test(name) && value === origin))
			.map(([name, value]) => `${name}: ${value}`)
			.join('\n')
		myKeyIV.value = task.myKeyIV
		urlPrefix.value = task.url_prefix ?? ''
	} else {
		if (kept) {
			myKeyIV.value = kept.key
			urlPrefix.value = kept.prefix
			kept = null
		}
		fileName.value = ''
		m3u8Url.value = props.source ?? ''
	}
	onUrlChange()
})

async function chooseFile(): Promise<void> {
	const url = await api.invoke('dialog:choose-m3u8')
	if (url) m3u8Url.value = url
}

function onDrop(event: DragEvent): void {
	const file = event.dataTransfer?.files[0]
	if (!file) return
	m3u8Url.value = fileUrlFromPath(api.getPathForFile(file))
}

/** "1920×1080 · 5.0 Mbps", as the details panel says it (U15); the link when the master lists neither. */
function playlistLabel(playlist: PlaylistVariant): string {
	const attr = playlist.attributes as Record<string, unknown> & {
		RESOLUTION?: { width: number; height: number }
		resolution?: { width: number; height: number }
	}
	const resolution = attr.RESOLUTION ?? attr.resolution
	const bandwidth = Number(attr.BANDWIDTH ?? attr.bandwidth) || undefined
	return qualityText(t, { width: resolution?.width, height: resolution?.height, bandwidth }) || t('newTask.link', { uri: playlist.uri })
}

function notify(reply: Pick<TaskAddReply, 'code' | 'messageKey' | 'params'>): void {
	if (!reply.messageKey) return
	ElNotification({
		title: t('common.notice'),
		type: reply.code === 0 ? 'success' : 'error',
		message: t(`addTask.${reply.messageKey}`, reply.params ?? {}),
		showClose: true,
		duration: 3000,
		position: 'bottom-right'
	})
}

/**
 * Esc closes the dialog, but not while an input method is composing (Esc then cancels the text being typed) nor
 * while a dropdown is open (Esc closes that first). Element Plus's own Esc handling knows neither, so it's off.
 * Listened to before anything else handles the key, to see whether a dropdown was open.
 */
function onEscape(event: KeyboardEvent): void {
	if (!visible.value || event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return
	if ([...document.querySelectorAll<HTMLElement>('.el-select__popper')].some((popper) => popper.style.display !== 'none')) return
	visible.value = false
}
onMounted(() => document.addEventListener('keydown', onEscape, true))
onBeforeUnmount(() => document.removeEventListener('keydown', onEscape, true))

/**
 * Enter in Source or File Name does what OK does. Not while an input method is still composing (Enter then
 * confirms the Japanese or Chinese text), nor while the source is being checked.
 */
function onEnter(event: KeyboardEvent): void {
	if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229 || checking.value) return
	event.preventDefault()
	void submit()
}

async function submit(): Promise<void> {
	if (!m3u8Url.value.trim()) {
		ElMessage({ type: 'error', message: t('newTask.invalidSource'), offset: 100, duration: 1000 })
		return
	}
	const name = normalizeFileName(fileName.value)
	nameProblem.value = name ? fileNameProblem(name, isWindows) : null
	const customKey = normalizeCustomKey(myKeyIV.value)
	keyInvalid.value = !isCustomKey(customKey)
	if (nameProblem.value || keyInvalid.value) return
	let url = m3u8Url.value.trim()
	// The main process sends the variants with absolute URIs (relative ones resolved against the master).
	if (playlistUri.value) url = playlistUri.value

	failed.value = false
	refusal.value = ''
	checking.value = true
	const mine = session
	try {
		const task = editing.value
		const reply = task
			? await api.invoke('tasks:edit', { id: task.id, url, headers: editHeaders.value, myKeyIV: customKey, fileName: name, url_prefix: urlPrefix.value })
			: await api.invoke('tasks:add', {
					url,
					headers: newHeaders.value,
					myKeyIV: customKey,
					fileName: name,
					taskIsDelTs: deleteSegments.value,
					url_prefix: urlPrefix.value
				})
		// The dialog was closed and opened again meanwhile: this reply is about the old source (D48: its quality list or
		// name problem showed up in the new one). An added download still says so.
		if (mine !== session) {
			if (!task && reply.code === 0) notify(reply)
			return
		}
		if (reply.problem) {
			nameProblem.value = reply.problem
			return
		}
		if (reply.code === 1 && reply.playlists?.length) {
			playlists.value = reply.playlists
			playlistUri.value = reply.preferred ?? reply.playlists[0].uri
			return
		}
		// A source that can't be used is said here, and the dialog stays open to fix it (U8: adding closed it, so Source and
		// File Name had to be typed again to add, say, the header the server wanted).
		if (reply.code !== 0 && reply.messageKey) {
			refusal.value = t(`addTask.${reply.messageKey}`, reply.params ?? {})
			return
		}
		visible.value = false
		notify(reply)
	} catch {
		if (mine !== session) return
		// Said in the footer, as refusals are; the dialog stays open.
		failed.value = true
	} finally {
		if (mine === session) checking.value = false
	}
}
</script>

<template>
	<el-dialog
		v-model="visible"
		:title="editing ? t('editTask.title') : t('newTask.title')"
		width="60%"
		:class="{ 'edit-task-dialog': editing }"
		:close-on-click-modal="false"
		:close-on-press-escape="false"
		@opened="onOpened"
	>
		<el-form label-width="auto" class="new-task-form">
			<el-form-item :label="t('newTask.source')">
				<div class="drop-zone" @drop.prevent="onDrop" @dragover.prevent @dragenter.prevent>
					<el-input ref="sourceInput" v-model="m3u8Url" :placeholder="t('newTask.sourcePlaceholder')" @input="onUrlChange" @keydown="onEnter">
						<template #prefix><el-icon><Link /></el-icon></template>
						<template #suffix>
							<button type="button" class="icon-button choose-file" :title="t('newTask.chooseFile')" :aria-label="t('newTask.chooseFile')" @click="chooseFile">
								<el-icon><FolderOpened /></el-icon>
							</button>
						</template>
					</el-input>
				</div>
			</el-form-item>
			<el-form-item v-if="playlists.length" :label="t('newTask.quality')">
				<el-select v-model="playlistUri" :placeholder="t('newTask.qualityPlaceholder')" class="full-width">
					<el-option v-for="playlist in playlists" :key="playlist.uri" :label="playlistLabel(playlist)" :value="playlist.uri" />
				</el-select>
			</el-form-item>
			<el-form-item :label="t('newTask.fileName')" :error="nameError" class="file-name">
				<el-input ref="fileNameInput" v-model="fileName" :placeholder="t('newTask.fileNamePlaceholder')" @input="nameProblem = null" @keydown="onEnter" />
			</el-form-item>
			<el-form-item v-if="isFileUrl(m3u8Url)" class="url-prefix">
				<template #label>
					<SettingLabel :label="t('newTask.urlPrefix')" :hint="`${t('newTask.urlPrefixHelp1')} ${t('newTask.urlPrefixHelp2')}`">
						<template #hint>
							<p class="help-line">{{ t('newTask.urlPrefixHelp1') }}</p>
							<p class="help-line">{{ t('newTask.urlPrefixHelp2') }}</p>
						</template>
					</SettingLabel>
				</template>
				<el-input v-model="urlPrefix" :placeholder="t('newTask.urlPrefixPlaceholder')" />
			</el-form-item>
			<el-form-item :label="t('newTask.headers')">
				<el-input v-model="headersText" type="textarea" :rows="4" :placeholder="t('newTask.headersPlaceholder')" class="headers-input" />
			</el-form-item>
			<el-form-item :error="keyInvalid ? t('newTask.customKeyInvalid') : ''" class="custom-key">
				<template #label>
					<SettingLabel :label="t('newTask.key')" :hint="t('newTask.keyHelp')" wide>
						<template #hint>
							<p class="help-line">{{ t('newTask.keyHelp') }}</p>
							<p class="help-line">{{ t('newTask.keyHelpExample') }}</p>
							<p class="help-line mono">ABABABABABBBBBBBABABABABABBBBBBBABABABABABBBBBBBABABABABABBBBBBB</p>
							<p class="help-line">{{ t('newTask.keyHelpOr') }}</p>
							<p class="help-line mono">ABABABABABBBBBBBABABABABABBBBBBB</p>
						</template>
					</SettingLabel>
				</template>
				<el-input v-model="myKeyIV" :placeholder="t('newTask.keyPlaceholder')" @input="keyInvalid = false" />
			</el-form-item>
			<el-form-item v-if="!editing" :label="t('newTask.afterMerge')">
				<el-checkbox v-model="deleteSegments" class="delete-segments">{{ t('newTask.deleteSegments') }}</el-checkbox>
			</el-form-item>
		</el-form>
		<template #footer>
			<div class="dialog-footer">
				<el-alert v-if="refusal || failed" :title="refusal || t('addTask.parseFailed')" type="error" :closable="false" class="dialog-message" />
				<el-button type="primary" class="dialog-ok" :loading="checking" @click="submit">{{ t('newTask.ok') }}</el-button>
			</div>
		</template>
	</el-dialog>
</template>
