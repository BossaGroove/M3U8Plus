import type { Problem } from '../../shared/types'
import type { Translate } from './i18n'

/** A problem as text: "Line 3: …" when it concerns a line, the message alone otherwise. */
export function describeProblem(t: Translate, problem: Problem): string {
	const message = t(`problems.${problem.key}`, problem.params ?? {})
	return problem.line == null ? message : t('problems.line', { line: problem.line, problem: message })
}
