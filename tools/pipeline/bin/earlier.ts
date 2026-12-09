/**
 * Where a change run's plan starts from: its base, the branch the change is proposed to, and
 * what it inherits, as the pipeline's command line asks for it: the
 * refusals of a rerun, a fork and the label that asks for every task, then each leg's newest
 * earlier results of the pull request, from the run-state service and, where it holds none of a
 * leg, from the artifacts the CI host kept.
 *
 * @module bin/earlier
 */

import type { CiHost } from '@hyperfrontend/forge'
import type { PreviousSource } from '../src/pipeline/previous'
import type { EarlierReads } from '../src/run-state/earlier'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { values } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise, promiseRace } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { githubEarlierResults } from '../src/host/github/artifacts'
import { HOST_LAYOUT } from '../src/host/layout'
import { Environment } from '../src/pipeline/model'
import { earlierSources, inheritanceRefusal } from '../src/run-state/earlier'

/** How long finding the earlier results may hold the plan before it inherits nothing: a stalled service or host costs minutes, never the job's limit. */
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
 * One file out of a zip archive, through the system's `unzip`.
 *
 * @param archive - The archive's bytes
 * @param file - The file's path inside it
 * @returns Its text, or null where the archive holds no such file or cannot be read
 */
function unzipFile(archive: Uint8Array, file: string): string | null {
  const directory = mkdtempSync(join(tmpdir(), 'hf-earlier-'))
  try {
    const zip = join(directory, 'results.zip')
    writeFileSync(zip, archive)
    return execFileSync('unzip', ['-p', zip, file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return null
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

/**
 * What a change run's plan inherits from: nothing on a rerun, for a fork or under the label that asks for every task, else each
 * leg's newest earlier results of the pull request.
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
    host: githubEarlierResults(process.env, fetch, unzipFile),
    now: dateNow(),
    say,
  })
  try {
    return await promiseRace([found, deadline])
  } finally {
    clearTimeout(timer)
  }
}
