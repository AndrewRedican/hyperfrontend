import type { QueuedRun, RunTrigger } from '@hyperfrontend/forge/runs'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { dateParse } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'

/** A member of a delivery's JSON body, of any shape until it is checked. */
type Member = Readonly<Record<string, unknown>>

// note: The events that start a workflow run that have a trigger of their own in the run model; any other is `other`.
const TRIGGERS = createMap<unknown, RunTrigger>([
  ['pull_request', 'change'],
  ['push', 'push'],
  ['workflow_dispatch', 'manual'],
  ['schedule', 'schedule'],
])

/**
 * Reads a member below a value of a delivery's body.
 *
 * @param value - Any value of the body.
 * @param path - The names of the members to step through.
 * @returns The member, or `undefined` where a step is no object or has no such member.
 */
function dig(value: unknown, path: readonly string[]): unknown {
  return path.reduce<unknown>(
    (at, name) => (typeof at === 'object' && at !== null && !isArray(at) ? (at as Member)[name] : undefined),
    value
  )
}

/**
 * Reads the change request a workflow run checks: the first of its pull requests whose base is the repository the webhook is for. The host
 * leaves a pull request from a fork out of the list, so a fork's run is queued with no change request; the list may hold a pull request of
 * another repository that shares the head, which is passed over.
 *
 * @param run - The `workflow_run` of the delivery.
 * @param repositoryId - The host's id of the repository, as text.
 * @returns The change request's link, or null.
 */
function changeOf(run: Member, repositoryId: string): QueuedRun['change'] {
  const listed = run['pull_requests']
  const found = isArray(listed) ? listed.find((entry) => String(dig(entry, ['base', 'repo', 'id'])) === repositoryId) : undefined
  return found === undefined
    ? null
    : { id: String(dig(found, ['number'])), title: run['display_title'] as string, branch: run['head_branch'] as string | null }
}

/**
 * Reads the attempt a delivery of a workflow run is about.
 *
 * @param run - The `workflow_run` of the delivery.
 * @param host - The service's name for the CI host that runs it.
 * @returns The attempt, its number as the delivery wrote it, to be checked.
 *
 * @example The attempt of a run's second try
 * ```typescript
 * attemptOf({ id: 8127, run_attempt: 2 }, 'github') // => { host: 'github', run: '8127', attempt: 2 }
 * ```
 */
export function attemptOf(run: Member, host: string): QueuedRun['ref'] {
  return { host, run: String(run['id']), attempt: run['run_attempt'] as number }
}

/**
 * Describes a workflow run the host has queued, in the run model's words, from the `workflow_run` of a `requested` delivery. Nothing is checked
 * here: the result is held to the rule of a queued run before it is stored.
 *
 * @param run - The `workflow_run` of the delivery.
 * @param host - The service's name for the CI host that runs it.
 * @param repositoryId - The host's id of the repository, as text.
 * @returns The run as the list of queued runs holds it.
 *
 * @example A run a pull request queued
 * ```typescript
 * declare const run: Readonly<Record<string, unknown>>
 *
 * queuedRunOf(run, 'github', '1137650466').trigger // => 'change', where run.event is 'pull_request'
 * ```
 */
export function queuedRunOf(run: Member, host: string, repositoryId: string): QueuedRun {
  const actor = dig(run, ['triggering_actor', 'login'])
  return {
    ref: attemptOf(run, host),
    commit: run['head_sha'] as string,
    branch: run['head_branch'] as string | null,
    change: changeOf(run, repositoryId),
    trigger: TRIGGERS.get(run['event']) ?? 'other',
    workflow: run['path'] as string,
    url: run['html_url'] as string | null,
    actor: typeof actor === 'string' ? actor : null,
    // why: `run_started_at` is when this try started, while `created_at` is the first try's
    queuedAt: dateParse(run['run_started_at'] as string),
  }
}
