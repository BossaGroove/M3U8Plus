<script setup lang="ts">
import { FolderOpened, View } from '@element-plus/icons-vue'
import { LOCALE_NAMES, LOCALES } from '../../../shared/i18n'
import { CONCURRENT_DOWNLOADS, CONNECTIONS_PER_DOWNLOAD, SEGMENT_RETRIES, SEGMENT_TIMEOUT } from '../../../shared/types'
import { api } from '../api'
import { useConfig } from '../composables/useConfig'
import { useT } from '../i18n'

const t = useT()
const { config, chooseSaveDir, saveProxy, saveLanguage, saveMaxDownloads, saveConnections, saveSegmentTimeout, saveSegmentRetries } = useConfig()
</script>

<template>
  <div class="settings-tab">
    <div class="form-row">
      <span class="row-label">{{ t('settings.language') }}</span>
      <div class="row-body">
        <el-select v-model="config.language" class="language-select" @change="saveLanguage">
          <el-option value="system" :label="`${t('settings.followSystem')} (${LOCALE_NAMES[config.systemLocale]})`" />
          <el-option v-for="locale in LOCALES" :key="locale" :value="locale" :label="LOCALE_NAMES[locale]" />
        </el-select>
      </div>
    </div>
    <div class="form-row">
      <span class="row-label">{{ t('settings.saveDir') }}</span>
      <div class="row-body">
        <el-input v-model="config.config_save_dir" class="row-field" :placeholder="t('settings.saveDirPlaceholder')" readonly />
        <el-button type="primary" :icon="FolderOpened" @click="chooseSaveDir">{{ t('settings.browse') }}</el-button>
      </div>
    </div>
    <div class="form-row">
      <span class="row-label">{{ t('settings.maxDownloads') }}</span>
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
        <span class="row-hint">{{ t('settings.maxDownloadsHint') }}</span>
      </div>
    </div>
    <div class="form-row">
      <span class="row-label">{{ t('settings.connections') }}</span>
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
        <span class="row-hint">{{ t('settings.connectionsHint') }}</span>
      </div>
    </div>
    <div class="form-row">
      <span class="row-label">{{ t('settings.segmentTimeout') }}</span>
      <div class="row-body">
        <el-input-number
          v-model="config.segmentTimeout"
          class="count-input segment-timeout"
          :min="SEGMENT_TIMEOUT.min"
          :max="SEGMENT_TIMEOUT.max"
          :step="5"
          @change="saveSegmentTimeout"
        />
        <span class="row-unit">{{ t('settings.seconds') }}</span>
        <span class="row-hint">{{ t('settings.segmentTimeoutHint') }}</span>
      </div>
    </div>
    <div class="form-row">
      <span class="row-label">{{ t('settings.segmentRetries') }}</span>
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
        <span class="row-hint">{{ t('settings.segmentRetriesHint') }}</span>
      </div>
    </div>
    <div class="form-row">
      <span class="row-label">{{ t('settings.proxy') }}</span>
      <div class="row-body">
        <el-input v-model="config.config_proxy" class="row-field" :placeholder="t('settings.proxyPlaceholder')" @change="saveProxy" />
      </div>
    </div>
    <div class="form-row">
      <span class="row-label">{{ t('settings.logs') }}</span>
      <div class="row-body">
        <el-button type="primary" :icon="View" @click="api.invoke('shell:open-log-dir')">{{ t('settings.openLogs') }}</el-button>
      </div>
    </div>
  </div>
</template>
