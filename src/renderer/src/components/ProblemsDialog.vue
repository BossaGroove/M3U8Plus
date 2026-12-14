<script setup lang="ts">
import { computed } from 'vue'
import { CSV_PROBLEMS } from '../../../shared/batch'
import type { Problem } from '../../../shared/types'
import { useT } from '../i18n'
import { describeProblem } from '../problems'

/** Lists what's wrong with batch sources or an imported file; nothing was added. */
const visible = defineModel<boolean>({ required: true })
const props = defineProps<{ title: string; problems: Problem[] }>()
const t = useT()

const SHOWN = 20
const shown = computed(() => props.problems.slice(0, SHOWN))
const more = computed(() => props.problems.length - shown.value.length)
const csvHint = computed(() => props.problems.some((problem) => CSV_PROBLEMS.includes(problem.key)))
</script>

<template>
	<el-dialog v-model="visible" :title="title" width="560px" top="6vh" class="problems-dialog" append-to-body>
		<ul class="problem-list">
			<li v-for="(problem, index) in shown" :key="index">{{ describeProblem(t, problem) }}</li>
			<li v-if="more > 0" class="problem-more">{{ t('problems.more', { count: more }) }}</li>
		</ul>
		<div v-if="csvHint" class="csv-hint">
			<p>{{ t('problems.csvHint') }}</p>
			<pre>{{ t('problems.csvExample') }}</pre>
		</div>
		<template #footer>
			<el-button type="primary" @click="visible = false">{{ t('common.ok') }}</el-button>
		</template>
	</el-dialog>
</template>
