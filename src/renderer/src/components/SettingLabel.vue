<script setup lang="ts">
import { QuestionFilled } from '@element-plus/icons-vue'

/**
 * A row label; with `hint`, a small icon after it shows the explanation on hover or keyboard focus (never the
 * field itself). A `hint` slot replaces the plain text with richer content (several lines, examples); `hint`
 * stays the icon's accessible name. `wide` lets a long example fit on one line.
 */
defineProps<{ label: string; hint?: string; wide?: boolean }>()
</script>

<template>
	<span class="row-label">
		{{ label }}
		<el-tooltip v-if="hint" :content="hint" placement="top" :popper-class="wide ? 'settings-tip wide' : 'settings-tip'" :show-after="150">
			<template v-if="$slots.hint" #content><slot name="hint" /></template>
			<el-icon class="row-help" tabindex="0" role="img" :aria-label="hint"><QuestionFilled /></el-icon>
		</el-tooltip>
	</span>
</template>
