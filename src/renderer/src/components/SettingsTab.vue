<script setup lang="ts">
import { FolderOpened, View } from '@element-plus/icons-vue'
import { LOCALE_NAMES, LOCALES } from '../../../shared/i18n'
import { QUALITIES } from '../../../shared/quality'
import { CONCURRENT_DOWNLOADS, CONNECTIONS_PER_DOWNLOAD, SEGMENT_RETRIES, SEGMENT_TIMEOUT, THEMES } from '../../../shared/types'
import { api } from '../api'
import { useConfig } from '../composables/useConfig'
import { useT } from '../i18n'
import SettingLabel from './SettingLabel.vue'

const t = useT()
const { config, chooseSaveDir, saveProxy, saveStartImmediately, saveAllowInvalidCertificates, saveLanguage, saveTheme, saveQuality, saveMaxDownloads, saveConnections, saveSegmentTimeout, saveSegmentRetries } = useConfig()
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
				<el-checkbox v-model="config.startImmediately" class="start-immediately" :aria-label="t('settings.startImmediately')" @change="saveStartImmediately" />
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
			<SettingLabel :label="t('settings.proxy')" />
			<div class="row-body">
				<el-input v-model="config.config_proxy" class="row-field" :placeholder="t('settings.proxyPlaceholder')" @change="saveProxy" />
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
	</div>
</template>
