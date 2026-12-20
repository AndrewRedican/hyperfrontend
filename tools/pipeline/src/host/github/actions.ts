/**
 * The CI host on GitHub Actions: which run a job belongs to, read from the environment and the
 * event's payload; the workflow commands that fold a block and raise an annotation; the files that
 * hand values to later jobs and show a summary; and the REST calls that list the run's jobs, start
 * another run and ask for an identity token.
 *
 * @module host/github/actions
 */

import type { Capability, ChangeRun, CiHost, CiRun, HostJob, StartRunRequest } from '@hyperfrontend/forge'
import type { FetchLike, GitHubEnvironment } from './api'
import { appendFileSync, readFileSync } from 'node:fs'
import { absent, present } from '@hyperfrontend/forge'
import { dateParse } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { entries, freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { answeredError, apiUrlOf, githubHeaders, serverUrlOf } from './api'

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

/** How many jobs one page of the jobs endpoint holds. */
const PAGE_SIZE = 100

/** What each event that starts a run is to a pipeline. */
const TRIGGERS: Readonly<Record<string, CiRun['trigger']>> = freeze({
  push: 'push',
  pull_request: 'change',
  workflow_dispatch: 'manual',
  schedule: 'schedule',
})

/** One job of the jobs endpoint, as far as it is read. */
interface ListedJob {
  /** The job's name as the workflow shows it. */
  readonly name: string
  /** `queued`, `in_progress`, `completed` and the like. */
  readonly status: string
  /** The conclusion once completed, else null. */
  readonly conclusion: string | null
  /** The job's page. */
  readonly html_url?: unknown
  /** When the job started, as an ISO 8601 time, or null before it did. */
  readonly started_at?: unknown
  /** When the job completed, as an ISO 8601 time, or null before it did. */
  readonly completed_at?: unknown
  /** The attempt of the run the job ran in: an earlier one for a job that "re-run failed jobs" kept from it. */
  readonly run_attempt?: unknown
}

/** One page of the jobs endpoint, as far as it is read. */
interface JobsPage {
  /** How many jobs the run has. */
  readonly total_count: number
  /** The jobs of the page. */
  readonly jobs: readonly ListedJob[]
}

/** A repository in the event's payload, as far as it is read. */
interface PayloadRepository {
  /** `owner/name`. */
  readonly full_name?: unknown
}

/** A label in the event's payload, as far as it is read. */
interface PayloadLabel {
  /** What the label is called. */
  readonly name?: unknown
}

/** A `pull_request` event's payload, as far as it is read. */
interface PullRequestEvent {
  /** The pull request. */
  readonly pull_request?: PayloadPullRequest
}

/** What the identity provider answers, as far as it is read. */
interface IdentityAnswer {
  /** The token. */
  readonly value?: unknown
}

/** One side of a pull request in the event's payload, as far as it is read. */
interface PayloadSide {
  /** The commit. */
  readonly sha?: unknown
  /** The branch. */
  readonly ref?: unknown
  /** The repository it is in; null when that repository is gone. */
  readonly repo?: PayloadRepository | null
}

/** The pull request of a `pull_request` event's payload, as far as it is read. */
interface PayloadPullRequest {
  /** Its number. */
  readonly number?: unknown
  /** Its title when the run started. */
  readonly title?: unknown
  /** Its head. */
  readonly head?: PayloadSide
  /** Its base. */
  readonly base?: PayloadSide
  /** Its labels when the run started. */
  readonly labels?: readonly PayloadLabel[]
}

/**
 * Text as a workflow command carries it on one line.
 *
 * @param text - Any text
 * @param property - Whether it is a property value, which also escapes `:` and `,`
 * @returns The escaped text
 */
export function commandText(text: string, property: boolean): string {
  const escaped = text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
  return property ? escaped.replace(/:/g, '%3A').replace(/,/g, '%2C') : escaped
}

/**
 * The workflow command of an annotation.
 *
 * @param level - How grave it is
 * @param message - What it says
 * @param title - Its heading, when it has one
 * @returns The command
 */
export function annotation(level: 'notice' | 'warning' | 'error', message: string, title?: string): string {
  return `::${level}${title === undefined ? '' : ` title=${commandText(title, true)}`}::${commandText(message, false)}`
}

/**
 * The lines of a block the job log folds.
 *
 * @param heading - The block's heading
 * @param body - Its lines
 * @returns The lines with the commands that open and close the fold
 */
export function group(heading: string, body: readonly string[]): string[] {
  return [`::group::${heading}`, ...body, '::endgroup::']
}

/**
 * The address of a workflow run's page.
 *
 * @param env - The workflow environment
 * @returns The run's page, or null when the environment lacks the repository or run id
 */
export function runUrlOf(env: GitHubEnvironment): string | null {
  const { GITHUB_REPOSITORY: repository, GITHUB_RUN_ID: run } = env
  if (repository === undefined || repository === '' || run === undefined || run === '') return null
  return `${serverUrlOf(env)}/${repository}/actions/runs/${run}`
}

/**
 * The address of the page of the job a step runs in, from the check run id the workflow hands the step.
 *
 * @param env - The workflow environment
 * @returns The job's page, or null when the environment lacks the repository, the run id or the check run id
 */
export function jobUrlOf(env: GitHubEnvironment): string | null {
  const run = runUrlOf(env)
  const job = env.HF_JOB_CHECK_RUN_ID
  return run === null || job === undefined || job === '' ? null : `${run}/job/${job}`
}

/**
 * Text from a payload field.
 *
 * @param value - The field
 * @returns The text, or null when the field holds none
 */
function textOf(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

/**
 * The pull request of a `pull_request` event's payload.
 *
 * @param path - The file holding the payload
 * @returns The pull request, or undefined when the payload cannot be read or holds none
 */
function pullRequestOf(path: string | undefined): PayloadPullRequest | undefined {
  if (path === undefined) return undefined
  try {
    return (parse(readFileSync(path, 'utf8')) as PullRequestEvent).pull_request
  } catch {
    return undefined
  }
}

/**
 * The change request a `pull_request` run checks, from the event's payload. The checkout is
 * GitHub's merge of the head into the base, which is what a workflow checks out by default.
 *
 * @param path - The file holding the payload
 * @returns The change run, or null when the payload cannot be read or lacks what is needed
 */
export function changeRunOf(path: string | undefined): ChangeRun | null {
  const pull = pullRequestOf(path)
  const id = typeof pull?.number === 'number' ? String(pull.number) : null
  const head = textOf(pull?.head?.sha)
  const headBranch = textOf(pull?.head?.ref)
  const baseBranch = textOf(pull?.base?.ref)
  if (id === null || head === null || headBranch === null || baseBranch === null) return null
  const headRepository = textOf(pull?.head?.repo?.full_name)
  return {
    id,
    head,
    headBranch,
    baseBranch,
    fork: headRepository === null || headRepository !== textOf(pull?.base?.repo?.full_name),
    labels: (pull?.labels ?? []).flatMap((label) => (typeof label.name === 'string' ? [label.name] : [])),
    checkout: 'merged',
  }
}

/**
 * The title of the pull request a `pull_request` run checks, from the event's payload.
 *
 * @param path - The file holding the payload
 * @returns The title, or null when the payload cannot be read or holds none
 */
export function changeTitleOf(path: string | undefined): string | null {
  return textOf(pullRequestOf(path)?.title)
}

/**
 * The run a job belongs to.
 *
 * @param env - The workflow environment
 * @returns The run, or why it cannot be told
 */
function runOf(env: GitHubEnvironment): CiRun | string {
  const id = textOf(env.GITHUB_RUN_ID)
  if (id === null) return 'the job names no run'
  const event = env.GITHUB_EVENT_NAME ?? ''
  const trigger = TRIGGERS[event] ?? 'other'
  const change = trigger === 'change' ? changeRunOf(env.GITHUB_EVENT_PATH) : null
  if (trigger === 'change' && change === null) return "the pull request's event could not be read"
  const commit = change?.head ?? textOf(env.GITHUB_SHA)
  if (commit === null) return 'the job names no commit'
  const sequence = Number(env.GITHUB_RUN_NUMBER)
  return {
    id,
    attempt: Number(env.GITHUB_RUN_ATTEMPT ?? '1'),
    sequence: isSafeInteger(sequence) && sequence > 0 ? sequence : null,
    url: runUrlOf(env),
    jobUrl: jobUrlOf(env),
    commit,
    ref: change === null ? textOf(env.GITHUB_REF) : null,
    trigger,
    actor: textOf(env.GITHUB_TRIGGERING_ACTOR) ?? textOf(env.GITHUB_ACTOR),
    change,
  }
}

/**
 * A time of the jobs endpoint.
 *
 * @param value - The field, an ISO 8601 time or null
 * @returns Milliseconds since the epoch, or null where the field holds no time
 */
function timeOf(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const time = dateParse(value)
  return isSafeInteger(time) ? time : null
}

/**
 * A job as the contract reads it.
 *
 * @param job - The job as the endpoint lists it
 * @param attempt - The attempt of the run the list is read for
 * @returns Its name, leg, state and outcome, its page, and when it started and ended where it ran in this attempt: a job kept from an
 * earlier attempt ran before this attempt began, by more than an attempt's times may be
 */
export function hostJobOf(job: ListedJob, attempt: number): HostJob {
  const leg = job.name in RUNNERS ? job.name : null
  const own = job.run_attempt === attempt
  const page = {
    url: textOf(job.html_url),
    startedAt: own ? timeOf(job.started_at) : null,
    endedAt: own ? timeOf(job.completed_at) : null,
  }
  if (job.status !== 'completed')
    return { name: job.name, leg, state: job.status === 'in_progress' ? 'running' : 'waiting', outcome: null, ...page }
  const { conclusion } = job
  const outcome = conclusion === 'success' || conclusion === 'cancelled' || conclusion === 'skipped' ? conclusion : 'failure'
  return { name: job.name, leg, state: 'ended', outcome, ...page }
}

/**
 * The jobs of a run through the REST interface.
 *
 * @param env - The workflow environment
 * @param request - The request function
 * @returns The lister, or null when the environment lacks the token, repository or run id
 */
export function githubJobs(env: GitHubEnvironment, request: FetchLike): (() => Promise<readonly HostJob[]>) | null {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository, GITHUB_RUN_ID: run } = env
  if (token === undefined || repository === undefined || run === undefined) return null
  const attempt = Number(env.GITHUB_RUN_ATTEMPT ?? '1')
  const from = async (page: number, listed: readonly HostJob[]): Promise<readonly HostJob[]> => {
    const url = `${apiUrlOf(env)}/repos/${repository}/actions/runs/${run}/jobs?per_page=${PAGE_SIZE}&page=${page}`
    const response = await request(url, { headers: githubHeaders(token) })
    if (!response.ok) throw createError(`listing the run's jobs answered ${response.status}`)
    const body = parse(await response.text()) as JobsPage
    const jobs = [...listed, ...body.jobs.map((job) => hostJobOf(job, attempt))]
    return jobs.length >= body.total_count || body.jobs.length === 0 ? jobs : from(page + 1, jobs)
  }
  return () => from(1, [])
}

/**
 * Starting a run of another workflow on a branch, by its file name without the extension.
 *
 * @param env - The workflow environment
 * @param request - The request function
 * @returns The starter, or null when the environment lacks the token or repository
 */
function startRunOf(env: GitHubEnvironment, request: FetchLike): ((start: StartRunRequest) => Promise<void>) | null {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository } = env
  if (token === undefined || repository === undefined) return null
  return async (start) => {
    const url = `${apiUrlOf(env)}/repos/${repository}/actions/workflows/${encodeURIComponent(`${start.pipeline}.yml`)}/dispatches`
    const response = await request(url, {
      method: 'POST',
      headers: githubHeaders(token),
      body: stringify({ ref: start.branch, inputs: start.inputs }),
    })
    if (!response.ok) throw answeredError('POST', url, response.status)
  }
}

/**
 * Asking the job's identity provider for a token, which only a job granted the permission can.
 *
 * @param env - The workflow environment
 * @param request - The request function
 * @returns The asker, or null when the job may not ask
 */
function workloadTokenOf(env: GitHubEnvironment, request: FetchLike): ((audience: string) => Promise<string>) | null {
  const { ACTIONS_ID_TOKEN_REQUEST_URL: url, ACTIONS_ID_TOKEN_REQUEST_TOKEN: bearer } = env
  if (url === undefined || bearer === undefined) return null
  return async (audience) => {
    const address = `${url}&audience=${encodeURIComponent(audience)}`
    const response = await request(address, { headers: { accept: 'application/json', authorization: `Bearer ${bearer}` } })
    if (!response.ok) throw answeredError('GET', url, response.status)
    const { value } = parse(await response.text()) as IdentityAnswer
    if (typeof value !== 'string') throw answeredError('GET', url, response.status)
    return value
  }
}

/** The CI host of a workflow job: the contract, and what the pipeline reads of the run's event beyond it. */
export interface GitHubHost extends CiHost {
  /** The title of the pull request the run checks, as it was when the run started. Null on any other run and where the event holds none. */
  readonly changeTitle: string | null
}

/**
 * The CI host a job of a GitHub Actions workflow runs on.
 *
 * @param env - The workflow environment
 * @param request - The request function
 * @returns The host, or the reason there is none, as anywhere outside a workflow job
 */
export function githubActions(env: GitHubEnvironment, request: FetchLike): Capability<GitHubHost> {
  if (env.GITHUB_ACTIONS !== 'true') return absent('not a GitHub Actions job')
  const run = runOf(env)
  if (typeof run === 'string') return absent(run)
  const { GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary } = env
  const handOff = (values: Readonly<Record<string, string>>): void => {
    if (output !== undefined)
      appendFileSync(
        output,
        entries(values)
          .map(([name, value]) => `${name}=${value}\n`)
          .join('')
      )
  }
  return present({
    run,
    changeTitle: run.change === null ? null : changeTitleOf(env.GITHUB_EVENT_PATH),
    log: { group, annotation },
    handOff,
    fanOut: (legs: readonly string[]) => {
      const include = legs.map((leg) => {
        const runner = RUNNERS[leg]
        if (runner === undefined) throw createError(`no runner runs the leg ${leg}`)
        return { os: leg, runner }
      })
      handOff({ environments: stringify({ include }) })
    },
    summary: summary === undefined ? null : (markdown: string) => appendFileSync(summary, markdown),
    startRun: startRunOf(env, request),
    workloadToken: workloadTokenOf(env, request),
    jobs: githubJobs(env, request),
    credentialVariables: CREDENTIAL_VARIABLES,
  })
}
