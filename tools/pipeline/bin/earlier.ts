/**
 * Where a change run's plan starts from: its base, the branch the change is proposed to, and
 * what it inherits, as the pipeline's command line asks for it: the
 * refusals of a rerun, a fork and the label that asks for every task, then each leg's newest
 * earlier results of the pull request, as the run-state service holds them.
 *
 * @module bin/earlier
 */

import type { CiHost } from '@hyperfrontend/forge'
import type { PreviousSource } from '../src/pipeline/previous'
import type { EarlierReads } from '../src/run-state/earlier'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { values } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise, promiseRace } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { HOST_LAYOUT } from '../src/host/layout'
import { Environment } from '../src/pipeline/model'
import { earlierSources, inheritanceRefusal } from '../src/run-state/earlier'

/** How long finding the earlier results may hold the plan before it inherits nothing: a stalled service costs minutes, never the job's limit. */
const EARLIER_DEADLINE_MS = 5 * 60 * 1000

/** What finding the earlier results needs of the command line. */
export interface EarlierContext {
  /** The CI host the process runs on, or null. */
  readonly host: CiHost | null
  /** The run-state service's reads. */
  readonly reads: EarlierReads
  /** Writes a line of the job's log. */
  readonly say: (line: string) => void
}

/**
 * The base a change run is planned from: the branch the change is proposed to, as the clone fetched it.
 *
 * @param host - The CI host the process runs on, or null
 * @returns `origin/<base branch>`, or null off a change run
 */
export function baseOfChange(host: CiHost | null): string | null {
  const change = host?.run.change ?? null
  return change === null ? null : `origin/${change.baseBranch}`
}

/**
 * What a change run's plan inherits from: nothing on a rerun, for a fork, under the label that asks for every task or where the
 * run-state service cannot be read in time, else each leg's newest earlier results of the pull request.
 *
 * @param context - The host, the service's reads and where lines go
 * @returns The sources, or null when nothing is inherited
 */
export async function earlierOf(context: EarlierContext): Promise<PreviousSource[] | null> {
  const { host, say } = context
  if (host === null) return null
  const refusal = inheritanceRefusal(host.run, HOST_LAYOUT.runAllLabel)
  if (refusal !== null) {
    say(refusal)
    return null
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = createPromise<null>((resolve) => {
    timer = setTimeout(() => {
      say('nothing is inherited: the earlier results were not found in time')
      resolve(null)
    }, EARLIER_DEADLINE_MS)
  })
  const found = earlierSources({
    run: host.run,
    legs: values(Environment),
    service: context.reads,
    now: dateNow(),
    say,
  })
  try {
    return await promiseRace([found, deadline])
  } finally {
    clearTimeout(timer)
  }
}
