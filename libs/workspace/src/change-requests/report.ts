/**
 * The lines `hf watch` prints of an attempt: one per change, never a redrawn screen. Each line is
 * printed once, so the attempt can be handed over whole every time it changed.
 *
 * @module change-requests/report
 */

import type { AttemptState, RunSummary } from '@hyperfrontend/forge/runs'
import { values } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { formatDuration } from '../progress/log'

/** The lines of one attempt, as it changes. */
export interface AttemptReport {
  /** Prints what changed since the last state it was given. */
  update(state: AttemptState): void
  /** Prints how the attempt ended. */
  end(state: AttemptState): void
}

/** The outcomes an ended task is counted under, in the order the last line names them. */
const COUNTED = [
  ['success', 'succeeded'],
  ['failure', 'failed'],
  ['skipped', 'skipped'],
  ['cancelled', 'cancelled'],
] as const

/**
 * The line that says which run is followed.
 *
 * @param run - The run chosen
 * @returns `run <page> (<kind>, attempt <n>)`
 *
 * @example The run of a pull request
 * ```typescript
 * runLine(run) // => 'run https://github.com/acme/app/actions/runs/7 (change, attempt 1)'
 * ```
 */
export function runLine(run: RunSummary): string {
  return `run ${run.header.url ?? run.ref.run} (${run.kind}, attempt ${run.ref.attempt})`
}

/**
 * Whether an attempt has nothing more to say.
 *
 * @param state - The attempt
 * @returns True once it ended or was abandoned
 *
 * @example An attempt still running
 * ```typescript
 * isOver({ ...state, status: 'running' }) // => false
 * ```
 */
export function isOver(state: AttemptState): boolean {
  return state.status === 'ended' || state.status === 'abandoned'
}

/**
 * The exit code an attempt that is over ends `hf watch` with.
 *
 * @param state - The attempt
 * @returns 0 for a success, 1 for any other outcome or an abandoned attempt
 *
 * @example An attempt that failed
 * ```typescript
 * exitOf({ ...state, status: 'ended', outcome: 'failure' }) // => 1
 * ```
 */
export function exitOf(state: AttemptState): number {
  return state.status === 'ended' && state.outcome === 'success' ? 0 : 1
}

/**
 * Builds the lines of an attempt.
 *
 * @param say - Writes one line
 * @returns What prints the attempt as it changes and how it ended
 *
 * @example Following an attempt
 * ```typescript
 * const report = createReport((line) => process.stdout.write(`${line}\n`))
 * report.update(state) // => prints '12 chains, 30 tasks on linux, macos, windows', then 'linux started'
 * ```
 */
export function createReport(say: (line: string) => void): AttemptReport {
  const printed = createSet<string>()
  const once = (line: string): void => {
    if (printed.has(line)) return
    printed.add(line)
    say(line)
  }
  return {
    update: (state) => {
      const { planned } = state
      once(planned === null ? 'planning' : `${planned.chains} chains, ${planned.tasks} tasks on ${planned.legs.join(', ')}`)
      for (const leg of state.legs) {
        const page = (leg.url ?? null) === null ? '' : ` ${leg.url}`
        once(`${leg.leg} started${page}`)
        for (const task of state.tasks[leg.leg] ?? []) {
          if (task.state === 'ended' && task.outcome !== 'success') {
            once(`${leg.leg} ${task.id} ${task.outcome}${task.detail === null ? '' : `: ${task.detail}`}`)
          }
        }
        if (leg.state === 'ended') once(`${leg.leg} ${leg.outcome} in ${formatDuration(leg.endedAt - leg.startedAt)}${page}`)
      }
    },
    end: (state) => {
      const ended = values(state.tasks)
        .flat()
        .flatMap((task) => (task.state === 'ended' ? [task.outcome] : []))
      const counts = COUNTED.map(([outcome, word]) => `${ended.filter((each) => each === outcome).length} ${word}`)
      say(`${state.outcome}: ${counts.join(', ')}`)
      if (state.header.url !== null) say(state.header.url)
    },
  }
}
