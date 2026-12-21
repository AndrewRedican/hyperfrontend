import type { EventBody, PayloadReader, RefPaths, RunPaths, RunState } from '../signature/payload'
import type { WebhookBody, WebhookEventType, WebhookHeaders, WebhookReading } from '../webhook'
import { TRIGGERS, triggerOf } from '../rest/ci-run'
import { headerOf } from '../signature/headers'
import { bodyDigestOf, endedOutcomeOf, isObject, isText, readDelivery, refEventOf, runEventOf } from '../signature/payload'
import { verifyForgejoWebhook } from './webhook'

// note: The headers Forgejo names a delivery's type in, its own first and Gitea's where it is absent, as the verifier falls back.
const EVENT_HEADER = 'x-forgejo-event-type'
const GITEA_EVENT_HEADER = 'x-gitea-event-type'

// note: The two families of run events: the current one by a run's status, and the deprecated one by its ending alone.
const WORKFLOW_RUN_PREFIX = 'workflow_run_'
const ACTION_RUN_PREFIX = 'action_run_'
const WORKFLOW_RUN_STATUSES: readonly string[] = ['blocked', 'cancelled', 'failure', 'running', 'skipped', 'success', 'waiting']
const ACTION_RUN_ACTIONS: readonly string[] = ['failure', 'success']

// note: What a workflow run's delivery says happened to it.
const WORKFLOW_RUN_ACTIONS: readonly unknown[] = ['new_run_attempt', 'run_status_changed', 'run_completed']

// note: The statuses of a run that has ended; `running` is running and every other is waiting.
const ENDED: readonly unknown[] = ['success', 'failure', 'cancelled', 'skipped']

// note: Where a push names its repository.
const REPOSITORY: RefPaths = { path: ['repository', 'full_name'], url: ['repository', 'html_url'] }

/**
 * Reads the state of a run from its status.
 *
 * @param reader - The body's reader.
 * @returns The state and the outcome.
 */
function stateOf(reader: PayloadReader): RunState {
  const status = reader.member(['run', 'status'], isText)
  if (ENDED.includes(status)) return { state: 'ended', outcome: endedOutcomeOf(status) }
  return { state: status === 'running' ? 'running' : 'waiting', outcome: null }
}

// note: Where both families' deliveries keep each member of the run.
const RUN: RunPaths = {
  path: ['run', 'repository', 'full_name'],
  url: ['run', 'repository', 'html_url'],
  id: ['run', 'id'],
  name: ['run', 'workflow_id'],
  runUrl: ['run', 'html_url'],
  commit: ['run', 'commit_sha'],
  refName: ['run', 'prettyref'],
  trigger: ['run', 'event'],
  triggerOf: (name) => triggerOf(TRIGGERS, name),
  stateOf,
}

/** What a type Forgejo names is about, and for a run, the family and the status or the ending it names. */
interface ForgejoType {
  /** What the delivery is about. */
  readonly type: WebhookEventType
  /** The family of a run event, or null. */
  readonly family: 'workflow_run' | 'action_run' | null
  /** The status of a `workflow_run_*` type, or the action of an `action_run_*` type; empty for any other. */
  readonly suffix: string
}

/**
 * Reads a type Forgejo names.
 *
 * @param name - The header, as `headerOf` answered it.
 * @returns What it is about.
 */
function typeNamed(name: string | null | undefined): ForgejoType {
  if (name === 'push') return { type: 'ref', family: null, suffix: '' }
  if (typeof name === 'string' && name.startsWith(WORKFLOW_RUN_PREFIX)) {
    const suffix = name.slice(WORKFLOW_RUN_PREFIX.length)
    if (WORKFLOW_RUN_STATUSES.includes(suffix)) return { type: 'run', family: 'workflow_run', suffix }
  }
  if (typeof name === 'string' && name.startsWith(ACTION_RUN_PREFIX)) {
    const suffix = name.slice(ACTION_RUN_PREFIX.length)
    if (ACTION_RUN_ACTIONS.includes(suffix)) return { type: 'run', family: 'action_run', suffix }
  }
  return { type: 'other', family: null, suffix: '' }
}

/**
 * Reads the type header of a Forgejo delivery: `X-Forgejo-Event-Type`, else Gitea's where Forgejo's is absent.
 *
 * @param headers - The request's headers.
 * @returns The header, as `headerOf` answered it.
 */
function typeHeaderOf(headers: WebhookHeaders): string | null | undefined {
  const own = headerOf(headers, EVENT_HEADER)
  return own === undefined ? headerOf(headers, GITEA_EVENT_HEADER) : own
}

/* lint-disable workspace/lib-require-jsdoc-example */
/**
 * Tells what a Forgejo delivery is about from its `X-Forgejo-Event-Type` header alone, which nothing signs.
 *
 * @param headers - The request's headers.
 * @returns `ref`, `run` or `other`; `other` for a missing or a repeated header.
 */
export function forgejoWebhookTypeOf(headers: WebhookHeaders): WebhookEventType {
  return typeNamed(typeHeaderOf(headers)).type
}
/* lint-enable workspace/lib-require-jsdoc-example */

/**
 * Reads the members of a push or a run, the agreement of the header and the body first.
 *
 * @param reader - The body's reader.
 * @param named - What the header says the delivery is about.
 * @returns The members.
 */
function eventOf(reader: PayloadReader, named: ForgejoType): EventBody {
  if (named.family === null) {
    reader.member(['pusher'], isObject)
    return refEventOf(reader, REPOSITORY)
  }
  if (named.family === 'workflow_run') {
    reader.member(['action'], (value) => WORKFLOW_RUN_ACTIONS.includes(value))
    reader.member(['job'], (value) => value === undefined)
    reader.member(['run'], isObject)
    // why: Forgejo names the type by the run's status, so a type that differs from it is a body resent under another label
    reader.member(['run', 'status'], (value) => value === named.suffix)
  } else {
    reader.member(['action'], (value) => value === named.suffix)
    reader.member(['prior_status'], (value) => typeof value === 'string')
    reader.member(['run'], isObject)
  }
  return runEventOf(reader, RUN)
}

/**
 * Verifies a Forgejo delivery, as {@link verifyForgejoWebhook} does, then reads it: a push as a `ref` event, a run of either family,
 * `workflow_run_*` and the deprecated `action_run_*`, as a `run` event, and any other event as `other` without its body being parsed.
 * The type header only chooses which shape is checked, and the body must agree with it: a `workflow_run_*` suffix must be the run's
 * status, and is never read as its outcome. A completed run is sent once in each family, so subscribe to one. The key is the SHA-256 of
 * the body, since a replay sends the same body under a new `X-Forgejo-Delivery`, so two deliveries of the same bytes share it. Gitea's
 * deliveries verify too, and its run events read as `other`. Runs wherever `crypto.subtle` exists.
 *
 * @param headers - The request's headers: a `Headers`, or a record by name in any case, such as Node's.
 * @param body - The body exactly as it arrived, its bytes or its text.
 * @param secret - What the webhook signs with, as set on Forgejo.
 * @returns The event, or the problem: `signature`, `body`, or `event` with the pointer of the first member that failed.
 * @throws {Error} Rejects where the runtime has no `crypto.subtle`, as a browser page outside a secure context.
 *
 * @example A run that failed, from a webhook subscribed to the workflow run events
 * ```typescript
 * import { readForgejoWebhook } from '@hyperfrontend/forge/forgejo'
 *
 * async function receive(request: Request, secret: string): Promise<Response> {
 *   const reading = await readForgejoWebhook(request.headers, new Uint8Array(await request.arrayBuffer()), secret)
 *   if (reading.event === null) return new Response(reading.member ?? reading.problem, { status: reading.problem === 'signature' ? 401 : 422 })
 *   if (reading.event.type === 'run' && reading.event.run.outcome === 'failure') {
 *     console.log(`${reading.event.run.name} failed on ${reading.event.run.refName}`) // => 'ci.yml failed on main'
 *   }
 *   return new Response(null, { status: 204 })
 * }
 * ```
 */
export async function readForgejoWebhook(headers: WebhookHeaders, body: WebhookBody, secret: string): Promise<WebhookReading> {
  const verified = await verifyForgejoWebhook(headers, body, secret)
  const name = typeHeaderOf(headers)
  const named = typeNamed(name)
  return readDelivery(verified, body, {
    kind: 'forgejo',
    name,
    type: named.type,
    key: bodyDigestOf,
    read: (reader) => eventOf(reader, named),
  })
}
