<script setup lang="ts">
import { FolderOpened, View } from '@element-plus/icons-vue'
import { computed, onMounted, ref } from 'vue'
import { LOCALE_NAMES, LOCALES } from '../../../shared/i18n'
import { QUALITIES } from '../../../shared/quality'
import { CONCURRENT_DOWNLOADS, CONNECTIONS_PER_DOWNLOAD, SEGMENT_RETRIES, SEGMENT_TIMEOUT, THEMES } from '../../../shared/types'
import { api } from '../api'
import { useConfig } from '../composables/useConfig'
import { useUpdates } from '../composables/useUpdates'
import { useT } from '../i18n'
import { whatsNew } from '../whatsNew'
import SettingLabel from './SettingLabel.vue'

const t = useT()
const { config, chooseSaveDir, saveProxy, saveStartImmediately, saveAllowInvalidCertificates, saveLanguage, saveTheme, saveQuality, saveMaxDownloads, saveConnections, saveSegmentTimeout, saveSegmentRetries } = useConfig()
/** The proxy field holds text that can't be an HTTP proxy: said under it, and not saved (D34). */
const proxyInvalid = ref(false)
async function onProxyChange(): Promise<void> {
	proxyInvalid.value = !(await saveProxy())
}
const updates = useUpdates()
const update = updates.state

onMounted(() => void updates.load())

/** Where Software Update stands, next to Last Checked ('' while idle). */
const updateStatus = computed(() => {
	const status = update.status
	switch (status.state) {
		case 'checking':
			return t('settings.update.status.checking')
		case 'none':
			return t('settings.update.status.none')
		case 'available':
			return t('settings.update.status.available', { version: status.version })
		case 'downloading':
			return t('settings.update.status.downloading', { version: status.version, percent: status.percent })
		case 'ready':
			return t('settings.update.status.ready', { version: status.version })
		case 'error':
			return t(status.during === 'install' ? 'settings.update.status.installError' : 'settings.update.status.error')
		case 'unsupported':
			return t('settings.update.status.unsupported')
		default:
			return ''
	}
})
const notes = computed(() => (update.version ? whatsNew(update.version) : []))
</script>

<template>
	<div class="settings-tab">
		<div class="form-row">
			<SettingLabel :label="t('settings.language')" />
			<div class="row-body">
				<el-select v-model="config.language" class="language-select" @change="saveLanguage">
					<el-option value="system" :label="`${t('settings.followSystem')} (${LOCALE_NAMES[config.systemLocale]})`" />
					<el-option v-for="locale in LOCALES" :key="locale" :value="locale" :label="LOCALE_NAMES[locale]" />
				</el-select>
			</div>
		</div>
		<div class="form-row">
			<SettingLabel :label="t('settings.theme')" />
			<div class="row-body">
				<el-radio-group v-model="config.theme" class="theme-select" @change="saveTheme">
					<el-radio-button v-for="theme in THEMES" :key="theme" :value="theme">{{ t(`settings.themes.${theme}`) }}</el-radio-button>
				</el-radio-group>
			</div>
		</div>
		<div class="form-row">
			<SettingLabel :label="t('settings.saveDir')" />
			<div class="row-body">
				<el-input v-model="config.config_save_dir" class="row-field" :placeholder="t('settings.saveDirPlaceholder')" readonly />
				<el-button type="primary" :icon="FolderOpened" @click="chooseSaveDir">{{ t('settings.browse') }}</el-button>
			</div>
		</div>
		<div class="form-row">
			<SettingLabel :label="t('settings.defaultQuality')" :hint="t('settings.defaultQualityHint')" />
			<div class="row-body">
				<el-select v-model="config.defaultQuality" class="quality-select" @change="saveQuality">
					<el-option v-for="quality in QUALITIES" :key="quality" :value="quality" :label="t(`settings.qualities.${quality}`)" />
				</el-select>
			</div>
		</div>
		<div class="form-row">
			<SettingLabel :label="t('settings.startImmediately')" :hint="t('settings.startImmediatelyHint')" />
			<div class="row-body">
				<el-switch v-model="config.startImmediately" class="start-immediately" :aria-label="t('settings.startImmediately')" @change="saveStartImmediately" />
			</div>
		</div>
		<div class="form-row">
			<SettingLabel :label="t('settings.maxDownloads')" :hint="t('settings.maxDownloadsHint')" />
			<div class="row-body">
				<el-input-number
					v-model="config.maxConcurrentDownloads"
					class="count-input max-downloads"
					:min="CONCURRENT_DOWNLOADS.min"
					:max="CONCURRENT_DOWNLOADS.max"
					:step="1"
					step-strictly
					@change="saveMaxDownloads"
				/>
			</div>
		</div>
		<div class="form-row">
			<SettingLabel :label="t('settings.connections')" :hint="t('settings.connectionsHint')" />
			<div class="row-body">
				<el-input-number
					v-model="config.connectionsPerDownload"
					class="count-input connections"
					:min="CONNECTIONS_PER_DOWNLOAD.min"
					:max="CONNECTIONS_PER_DOWNLOAD.max"
					:step="1"
					step-strictly
					@change="saveConnections"
				/>
			</div>
		</div>
		<div class="form-row">
			<SettingLabel :label="t('settings.segmentTimeout')" :hint="t('settings.segmentTimeoutHint')" />
			<div class="row-body">
				<el-input-number
					v-model="config.segmentTimeout"
					class="count-input segment-timeout"
					:min="SEGMENT_TIMEOUT.min"
					:max="SEGMENT_TIMEOUT.max"
					:step="5"
					@change="saveSegmentTimeout"
				/>
			</div>
		</div>
		<div class="form-row">
			<SettingLabel :label="t('settings.segmentRetries')" :hint="t('settings.segmentRetriesHint')" />
			<div class="row-body">
				<el-input-number
					v-model="config.segmentRetries"
					class="count-input segment-retries"
					:min="SEGMENT_RETRIES.min"
					:max="SEGMENT_RETRIES.max"
					:step="1"
					step-strictly
					@change="saveSegmentRetries"
				/>
			</div>
		</div>
		<div class="form-row">
			<SettingLabel :label="t('settings.proxy')" class="proxy-label" />
			<div class="row-body">
				<div class="row-field">
					<el-input v-model="config.config_proxy" class="proxy-input" :class="{ 'is-invalid': proxyInvalid }" :placeholder="t('settings.proxyPlaceholder')" @input="proxyInvalid = false" @change="onProxyChange" />
					<div v-if="proxyInvalid" class="row-error proxy-error">{{ t('settings.proxyInvalid') }}</div>
				</div>
			</div>
		</div>
		<div class="form-row">
			<SettingLabel :label="t('settings.allowInvalidCertificates')" :hint="t('settings.allowInvalidCertificatesHint')" />
			<div class="row-body">
				<el-switch v-model="config.allowInvalidCertificates" class="allow-invalid-certs" @change="saveAllowInvalidCertificates" />
			</div>
		</div>
		<div class="form-row">
			<SettingLabel :label="t('settings.logs')" />
			<div class="row-body">
				<el-button type="primary" :icon="View" @click="api.invoke('shell:open-log-dir')">{{ t('settings.openLogs') }}</el-button>
			</div>
		</div>

		<div class="settings-divider" role="separator"></div>
		<div class="form-row">
			<span></span>
			<div class="row-body">
				<h3 class="settings-section-title">{{ t('settings.update.title') }}</h3>
			</div>
		</div>
		<div class="form-row">
			<SettingLabel :label="t('settings.update.autoCheck')" :hint="t('settings.update.autoCheckHint')" />
			<div class="row-body">
				<el-switch v-model="update.autoCheck" class="update-auto-check" :aria-label="t('settings.update.autoCheck')" @change="updates.saveAutoCheck" />
			</div>
		</div>
		<div class="form-row">
			<SettingLabel :label="t('settings.update.autoInstall')" :hint="t('settings.update.autoInstallHint')" />
			<div class="row-body">
				<el-switch v-model="update.autoInstall" class="update-auto-install" :aria-label="t('settings.update.autoInstall')" @change="updates.saveAutoInstall" />
			</div>
		</div>
		<div class="form-row">
			<SettingLabel :label="t('settings.update.beta')" :hint="t('settings.update.betaHint')" />
			<div class="row-body">
				<el-switch v-model="update.beta" class="update-beta" :aria-label="t('settings.update.beta')" @change="updates.saveBeta" />
			</div>
		</div>
		<div class="form-row">
			<SettingLabel :label="t('settings.update.lastChecked')" />
			<div class="row-body">
				<span class="update-last-checked">{{ update.lastChecked || t('settings.update.never') }}</span>
				<span v-if="updateStatus" class="update-status">{{ updateStatus }}</span>
				<el-button class="update-check-now" :loading="update.status.state === 'checking'" @click="updates.check">{{ t('settings.update.checkNow') }}</el-button>
				<el-button v-if="update.status.state === 'ready'" type="primary" class="update-restart" @click="updates.install">{{ t('update.install') }}</el-button>
			</div>
		</div>
		<div class="form-row">
			<SettingLabel :label="t('settings.update.version')" />
			<div class="row-body">
				<span class="app-version">{{ update.version }}</span>
			</div>
		</div>
		<div v-if="notes.length" class="form-row whats-new-row">
			<SettingLabel :label="t('settings.update.whatsNew', { version: update.version })" />
			<div class="row-body">
				<div class="whats-new">
					<template v-for="(block, index) in notes" :key="index">
						<div v-if="block.kind === 'heading'" class="whats-new-heading">{{ block.text }}</div>
						<div v-else :class="block.kind === 'item' ? 'whats-new-item' : 'whats-new-text'">
							<template v-for="(span, n) in block.spans" :key="n">
								<strong v-if="span.bold">{{ span.text }}</strong>
								<code v-else-if="span.code">{{ span.text }}</code>
								<template v-else>{{ span.text }}</template>
							</template>
						</div>
					</template>
				</div>
			</div>
		</div>
	</div>
</template>
