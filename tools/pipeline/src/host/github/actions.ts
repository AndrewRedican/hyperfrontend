/**
 * The CI host on GitHub Actions. The job is read by `@hyperfrontend/forge`'s GitHub Actions adapter:
 * the run, the workflow commands, the output and summary files, and the calls that list the run's
 * jobs, start another run and ask for an identity token. The pipeline adds its runners, the matrix
 * the plan hands on, the title of the pull request a run checks, and the read of what others report
 * on a commit.
 *
 * @module host/github/actions
 */

import type { Capability, CiFiles, CiHost, HostFetch } from '@hyperfrontend/forge'
import type { FetchLike, GitHubEnvironment } from './api'
import type { ReadOtherChecks } from './other-checks'
import { appendFileSync, readFileSync } from 'node:fs'
import { absent, present } from '@hyperfrontend/forge'
import { githubActionsHost } from '@hyperfrontend/forge/github'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { githubOtherChecks } from './other-checks'

/** The runner image each leg's job runs on; a job named after a leg runs that leg. */
export const RUNNERS: Readonly<Record<string, string>> = freeze({
  linux: 'ubuntu-latest',
  windows: 'windows-latest',
  macos: 'macos-latest',
})

/** The variables through which a job holds its credentials and the means to ask for more. */
export const CREDENTIAL_VARIABLES: readonly string[] = freeze([
  'GITHUB_TOKEN',
  'ACTIONS_ID_TOKEN_REQUEST_URL',
  'ACTIONS_ID_TOKEN_REQUEST_TOKEN',
  'ACTIONS_RUNTIME_TOKEN',
  'ACTIONS_RUNTIME_URL',
  'ACTIONS_RESULTS_URL',
  'ACTIONS_CACHE_URL',
])

/** How the adapter reads the event's payload and appends to the output and summary files: through `node:fs`. */
const NODE_FILES: CiFiles = freeze({
  readText: (path: string) => readFileSync(path, 'utf8'),
  append: (path: string, text: string) => appendFileSync(path, text),
})

/** Sends a request, for the forge adapter and for the pipeline's own reads, each of which reads its own part of the answer; the global `fetch` in a job. */
export type ActionsFetch = HostFetch & FetchLike

/** The CI host of a workflow job: the contract, and what the pipeline reads of the run's event and of its commit beyond it. */
export interface GitHubHost extends CiHost {
  /** The title of the pull request the run checks, as it was when the run started. Null on any other run and where the event holds none. */
  readonly changeTitle: string | null
  /** Reads what others report on a commit: the checks that are no job of the given run. Null where the job holds no token or names no repository. */
  readonly otherChecks: ReadOtherChecks | null
}

/**
 * The CI host a job of a GitHub Actions workflow runs on.
 *
 * @param env - The workflow environment
 * @param request - The request function
 * @returns The host, or the reason there is none, as anywhere outside a workflow job
 */
export function githubActions(env: GitHubEnvironment, request: ActionsFetch): Capability<GitHubHost> {
  // why: an interface has no index signature; a spread copy does, as githubChanges hands its environment
  const { value: host, reason } = githubActionsHost(
    { ...env },
    { files: NODE_FILES, fetch: request, legs: keys(RUNNERS), checkRunVariable: 'HF_JOB_CHECK_RUN_ID' }
  )
  if (host === null) return absent(reason)
  return present({
    ...host,
    changeTitle: host.run.change?.title ?? null,
    otherChecks: githubOtherChecks(env, request),
    fanOut: (legs: readonly string[]) => {
      const include = legs.map((leg) => {
        const runner = RUNNERS[leg]
        if (runner === undefined) throw createError(`no runner runs the leg ${leg}`)
        return { os: leg, runner }
      })
      host.handOff({ environments: stringify({ include }) })
    },
  })
}
