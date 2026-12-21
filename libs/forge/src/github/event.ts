import type { EventBody, PayloadReader, RefPaths, RunPaths, RunState } from '../signature/payload'
import type { WebhookBody, WebhookEventType, WebhookHeaders, WebhookReading } from '../webhook'
import { TRIGGERS, triggerOf } from '../rest/ci-run'
import { headerOf } from '../signature/headers'
import { bodyDigestOf, endedOutcomeOf, isObject, isText, readDelivery, refEventOf, runEventOf } from '../signature/payload'
import { verifyGithubWebhook } from './webhook'

// note: The header GitHub names a delivery's event in.
const EVENT_HEADER = 'x-github-event'

// note: What a workflow run's delivery says happened to it.
const RUN_ACTIONS: readonly unknown[] = ['requested', 'in_progress', 'completed']

// note: Where a push names its repository.
const REPOSITORY: RefPaths = { path: ['repository', 'full_name'], url: ['repository', 'html_url'] }

/**
 * Reads the state of a workflow run: its status, then the conclusion of one that completed.
 *
 * @param reader - The body's reader.
 * @returns The state and the outcome.
 */
function stateOf(reader: PayloadReader): RunState {
  const status = reader.member(['workflow_run', 'status'], isText)
  if (status !== 'completed') return { state: status === 'in_progress' ? 'running' : 'waiting', outcome: null }
  return { state: 'ended', outcome: endedOutcomeOf(reader.member(['workflow_run', 'conclusion'], isText)) }
}

// note: Where a workflow run's delivery keeps each member.
const RUN: RunPaths = {
  ...REPOSITORY,
  id: ['workflow_run', 'id'],
  name: ['workflow_run', 'name'],
  runUrl: ['workflow_run', 'html_url'],
  commit: ['workflow_run', 'head_sha'],
  refName: ['workflow_run', 'head_branch'],
  trigger: ['workflow_run', 'event'],
  triggerOf: (name) => triggerOf(TRIGGERS, name),
  stateOf,
}

/**
 * Tells what a delivery is about by the name of its event.
 *
 * @param name - The header, as `headerOf` answered it.
 * @returns `ref` for a push, `run` for a workflow run, `other` for anything else.
 */
function typeOfName(name: string | null | undefined): WebhookEventType {
  return name === 'push' ? 'ref' : name === 'workflow_run' ? 'run' : 'other'
}

/* lint-disable workspace/lib-require-jsdoc-example */
/**
 * Tells what a GitHub delivery is about from its `X-GitHub-Event` header alone, which nothing signs.
 *
 * @param headers - The request's headers.
 * @returns `ref`, `run` or `other`; `other` for a missing or a repeated header.
 */
export function githubWebhookTypeOf(headers: WebhookHeaders): WebhookEventType {
  return typeOfName(headerOf(headers, EVENT_HEADER))
}
/* lint-enable workspace/lib-require-jsdoc-example */

/**
 * Reads the members of a push or a workflow run, the agreement of the header and the body first.
 *
 * @param reader - The body's reader.
 * @param type - What the header says the delivery is about.
 * @returns The members.
 */
function eventOf(reader: PayloadReader, type: WebhookEventType): EventBody {
  if (type === 'ref') {
    reader.member(['pusher'], isObject)
    return refEventOf(reader, REPOSITORY)
  }
  reader.member(['action'], (value) => RUN_ACTIONS.includes(value))
  reader.member(['workflow'], isObject)
  reader.member(['deployment'], (value) => value === undefined)
  reader.member(['workflow_run'], isObject)
  return runEventOf(reader, RUN)
}

/**
 * Verifies a GitHub delivery, then reads it: a push as a `ref` event, a workflow run as a `run` event, and any other event as `other`
 * without its body being parsed. The header only chooses which shape is checked, and the body must agree with it: a push has a
 * `pusher`, and a workflow run's delivery an `action` of its own, a `workflow` and no `deployment`. The key is the SHA-256 of the body,
 * since `X-GitHub-Delivery` is outside the signature, so two deliveries of the same bytes share it. Runs wherever `crypto.subtle` exists.
 *
 * @param headers - The request's headers: a `Headers`, or a record by name in any case, such as Node's.
 * @param body - The body exactly as it arrived, its bytes or its text.
 * @param secret - What the webhook signs with, as set on GitHub.
 * @returns The event, or the problem: `signature`, `body`, or `event` with the pointer of the first member that failed.
 * @throws {Error} Rejects where the runtime has no `crypto.subtle`, as a browser page outside a secure context.
 *
 * @example A failed run on a branch, from a webhook that sends workflow runs
 * ```typescript
 * import { readGithubWebhook } from '@hyperfrontend/forge/github'
 *
 * async function receive(request: Request, secret: string): Promise<Response> {
 *   const reading = await readGithubWebhook(request.headers, new Uint8Array(await request.arrayBuffer()), secret)
 *   if (reading.event === null) return new Response(reading.member ?? reading.problem, { status: reading.problem === 'signature' ? 401 : 422 })
 *   if (reading.event.type === 'run' && reading.event.run.outcome === 'failure') {
 *     console.log(`${reading.event.repository.path}: ${reading.event.run.name} failed on ${reading.event.run.refName}`)
 *   }
 *   return new Response(null, { status: 204 })
 * }
 * ```
 */
export async function readGithubWebhook(headers: WebhookHeaders, body: WebhookBody, secret: string): Promise<WebhookReading> {
  const verified = await verifyGithubWebhook(headers, body, secret)
  const name = headerOf(headers, EVENT_HEADER)
  const type = typeOfName(name)
  return readDelivery(verified, body, { kind: 'github', name, type, key: bodyDigestOf, read: (reader) => eventOf(reader, type) })
}
