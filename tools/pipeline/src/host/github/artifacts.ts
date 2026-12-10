/**
 * The results an earlier run of the same pull request left as artifacts on GitHub: the newest
 * five runs of the workflow on the head branch, this run and the runs of another repository left
 * out, and for a leg the newest of them that kept its results file. What a plan falls back on to
 * inherit from where the run-state service holds nothing of a leg.
 *
 * @module host/github/artifacts
 */

import type { FetchInit, GitHubEnvironment } from './api'
import { posix } from 'node:path'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { changeRunOf } from './actions'
import { answeredError, apiUrlOf, githubHeaders } from './api'

/** What a request answers, its body read as bytes too. */
export interface BinaryResponse {
  /** Whether the status is 2xx. */
  readonly ok: boolean
  /** The status code. */
  readonly status: number
  /** The body as text. */
  text(): Promise<string>
  /** The body as bytes. */
  arrayBuffer(): Promise<ArrayBuffer>
}

/** The request function, answering bytes as well. */
export type BinaryFetch = (url: string, init: FetchInit) => Promise<BinaryResponse>

/** Reads one file out of a zip archive's bytes, or answers null where the archive holds no such file. */
export type Unzip = (archive: Uint8Array, file: string) => string | null

/** How many earlier runs are looked at, newest first. */
const EARLIER_RUNS = 5

/** How many runs one listing asks for. */
const LISTED_RUNS = 30

/** A repository of the list endpoint, as far as it is read. */
interface ListedRepository {
  /** `owner/name`. */
  readonly full_name?: unknown
}

/** A workflow run of the list endpoint, as far as it is read. */
interface ListedRun {
  /** Its id. */
  readonly id: number
  /** The repository its head is in. */
  readonly head_repository?: ListedRepository | null
}

/** One page of the runs endpoint, as far as it is read. */
interface RunsPage {
  /** The runs. */
  readonly workflow_runs: readonly ListedRun[]
}

/** An artifact of the list endpoint, as far as it is read. */
interface ListedArtifact {
  /** Its id. */
  readonly id: number
  /** Whether it has expired. */
  readonly expired: boolean
  /** When it was created. */
  readonly created_at: string
}

/** The artifacts of a run, as far as they are read. */
interface ArtifactsPage {
  /** The artifacts. */
  readonly artifacts: readonly ListedArtifact[]
}

/** One earlier run's results file of a leg, and the run it came from. */
export interface EarlierResults {
  /** The run's id. */
  readonly run: string
  /** The file, parsed, its shape not yet checked. */
  readonly results: unknown
}

/**
 * The workflow file a job's run was read from, out of its workflow reference.
 *
 * @param reference - `<owner>/<repo>/.github/workflows/<file>@<ref>`
 * @returns The file's name, or null where the reference names none
 */
function workflowFileOf(reference: string | undefined): string | null {
  const file = posix.basename((reference ?? '').split('@')[0] as string)
  return file === '' ? null : file
}

/**
 * The earlier results of a pull request's runs, by leg.
 *
 * @param env - The workflow environment, with the workflow's reference
 * @param request - The request function
 * @param unzip - Reads a file out of an artifact's archive
 * @returns The lookup of a leg's newest earlier results, or null where the job is no pull request's run of this repository or lacks the token
 */
export function githubEarlierResults(
  env: GitHubEnvironment,
  request: BinaryFetch,
  unzip: Unzip
): ((leg: string) => Promise<EarlierResults | null>) | null {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository, GITHUB_RUN_ID: current } = env
  const workflow = workflowFileOf(env.GITHUB_WORKFLOW_REF)
  const change = changeRunOf(env.GITHUB_EVENT_PATH)
  if (token === undefined || repository === undefined || workflow === null || change === null) return null
  const api = `${apiUrlOf(env)}/repos/${repository}`
  const get = async (url: string): Promise<BinaryResponse> => {
    const response = await request(url, { headers: githubHeaders(token) })
    if (!response.ok) throw answeredError('GET', url, response.status)
    return response
  }
  let earlier: Promise<readonly string[]> | null = null
  const runs = (): Promise<readonly string[]> => {
    const branch = encodeURIComponent(change.headBranch)
    earlier ??= get(`${api}/actions/workflows/${workflow}/runs?branch=${branch}&event=pull_request&per_page=${LISTED_RUNS}`)
      .then(async (response) => (parse(await response.text()) as RunsPage).workflow_runs)
      .then((listed) =>
        listed
          .filter((run) => `${run.id}` !== current && run.head_repository?.full_name === repository)
          .slice(0, EARLIER_RUNS)
          .map((run) => `${run.id}`)
      )
    return earlier
  }
  const resultsOf = async (run: string, leg: string): Promise<unknown> => {
    const listed = await get(`${api}/actions/runs/${run}/artifacts?name=pipeline-results-${leg}`)
    const { artifacts } = parse(await listed.text()) as ArtifactsPage
    // why: a run that was re-run holds one artifact of this name per attempt, and the newest attempt's is the one that counts
    const newest = artifacts
      .filter((artifact) => !artifact.expired)
      .reduce<
        ListedArtifact | undefined
      >((held, artifact) => (held === undefined || artifact.created_at > held.created_at ? artifact : held), undefined)
    if (newest === undefined) return null
    const archive = await get(`${api}/actions/artifacts/${newest.id}/zip`)
    const text = unzip(createUint8Array(await archive.arrayBuffer()), `results-${leg}.json`)
    return text === null ? null : parse(text)
  }
  return async (leg) => {
    for (const run of await runs()) {
      try {
        const results = await resultsOf(run, leg)
        if (results !== null) return { run, results }
      } catch {
        // why: a run whose artifact cannot be listed or read is passed over for the one before it
      }
    }
    return null
  }
}
