/**
 * The part of a run's summary that names what passed close to its time limit, so a suite that grew
 * slow on one environment is seen there before it fails.
 *
 * @module pipeline/near-limit
 */

import type { TaskResult } from './model'
import { round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { formatDuration } from '@hyperfrontend/workspace/progress'

/** How many entries a summary lists; the results file holds every one. */
const ENTRIES_SHOWN = 20

/**
 * The tests and spec files that passed close to their time limit, folded closed: a report, which no outcome rests on.
 *
 * @param results - The tasks
 * @returns The lines, or none when nothing came close
 */
export function nearLimitLines(results: readonly TaskResult[]): string[] {
  const entries = results.flatMap((task) => (task.nearLimit ?? []).map((entry) => ({ task: task.id, ...entry })))
  if (entries.length === 0) return []
  const unlisted = entries.length - ENTRIES_SHOWN
  return [
    `<details><summary>Passed close to a time limit (${entries.length})</summary>`,
    '',
    ...entries.slice(0, ENTRIES_SHOWN).map(({ task, file, test, durationMs, limitMs }) => {
      const name = [file, test].filter((part) => part !== null).join(' > ')
      // why: a test's title is free text, and a backtick in one would end the code span that keeps the rest of it from being read as Markdown
      return `- \`${task}\` \`${name.replaceAll('`', "'")}\`: ${formatDuration(durationMs)} of ${formatDuration(limitMs)} (${round((durationMs / limitMs) * 100)}%)`
    }),
    ...(unlisted > 0 ? [`- and ${unlisted} more`] : []),
    '',
    '</details>',
    '',
  ]
}
