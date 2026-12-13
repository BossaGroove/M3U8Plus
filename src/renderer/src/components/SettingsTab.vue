<script setup lang="ts">
import { FolderOpened, View } from '@element-plus/icons-vue'
import { LOCALE_NAMES, LOCALES } from '../../../shared/i18n'
import { api } from '../api'
import { useConfig } from '../composables/useConfig'
import { useT } from '../i18n'

const t = useT()
const { config, chooseSaveDir, saveProxy, saveLanguage } = useConfig()
</script>

<template>
  <div class="settings-tab">
    <div class="form-row">
      <span class="row-label">{{ t('settings.language') }}</span>
      <el-select v-model="config.language" class="language-select" @change="saveLanguage">
        <el-option value="system" :label="`${t('settings.followSystem')} (${LOCALE_NAMES[config.systemLocale]})`" />
        <el-option v-for="locale in LOCALES" :key="locale" :value="locale" :label="LOCALE_NAMES[locale]" />
      </el-select>
    </div>
    <div class="form-row">
      <span class="row-label">{{ t('settings.saveDir') }}</span>
      <el-input v-model="config.config_save_dir" class="row-field" :placeholder="t('settings.saveDirPlaceholder')" readonly />
      <el-button type="primary" :icon="FolderOpened" @click="chooseSaveDir">{{ t('settings.browse') }}</el-button>
    </div>
    <div class="form-row">
      <span class="row-label">{{ t('settings.proxy') }}</span>
      <el-input v-model="config.config_proxy" class="row-field" :placeholder="t('settings.proxyPlaceholder')" @change="saveProxy" />
    </div>
    <div class="form-row">
      <span class="row-label">{{ t('settings.logs') }}</span>
      <el-button type="primary" :icon="View" @click="api.invoke('shell:open-log-dir')">{{ t('settings.openLogs') }}</el-button>
    </div>
  </div>
</template>
