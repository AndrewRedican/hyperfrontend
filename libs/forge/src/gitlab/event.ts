import type { EventBody, PayloadReader, RefPaths, RunPaths, RunState } from '../signature/payload'
import type { WebhookBody, WebhookEventType, WebhookHeaders, WebhookOptions, WebhookReading } from '../webhook'
import { freeze, hasOwn } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { triggerOf } from '../rest/ci-run'
import { headerOf } from '../signature/headers'
import { bodyDigestOf, endedOutcomeOf, isDeliveryKey, isText, readDelivery, refEventOf, runEventOf } from '../signature/payload'
import { SOURCES } from './sources'
import { verifyGitlabWebhook } from './webhook'

// note: The header GitLab names a delivery's event in.
const EVENT_HEADER = 'x-gitlab-event'

// note: What each event GitLab names is about, and the object_kind its body must hold; every other event is `other`.
const EVENTS: Readonly<Record<string, readonly [WebhookEventType, string]>> = /*#__PURE__*/ freeze({
  'Push Hook': ['ref', 'push'],
  'Tag Push Hook': ['ref', 'tag_push'],
  'Pipeline Hook': ['run', 'pipeline'],
})

// note: The statuses of a pipeline that has ended, and of one that is running; every other is waiting.
const ENDED: readonly unknown[] = ['success', 'failed', 'canceled', 'skipped']
const RUNNING: readonly unknown[] = ['running', 'canceling']

// note: Where a push and a pipeline name their project.
const PROJECT: RefPaths = { path: ['project', 'path_with_namespace'], url: ['project', 'web_url'] }

/**
 * Reads the state of a pipeline from its status.
 *
 * @param reader - The body's reader.
 * @returns The state and the outcome.
 */
function stateOf(reader: PayloadReader): RunState {
  const status = reader.member(['object_attributes', 'status'], isText)
  if (ENDED.includes(status)) return { state: 'ended', outcome: endedOutcomeOf(status === 'canceled' ? 'cancelled' : status) }
  return { state: RUNNING.includes(status) ? 'running' : 'waiting', outcome: null }
}

// note: Where a pipeline's delivery keeps each member.
const PIPELINE: RunPaths = {
  ...PROJECT,
  id: ['object_attributes', 'id'],
  name: ['object_attributes', 'name'],
  runUrl: ['object_attributes', 'url'],
  commit: ['object_attributes', 'sha'],
  refName: ['object_attributes', 'ref'],
  trigger: ['object_attributes', 'source'],
  triggerOf: (name) => triggerOf(SOURCES, name),
  stateOf,
}

/**
 * Reads what an event GitLab names is about.
 *
 * @param name - The header, as `headerOf` answered it.
 * @returns The type and the object_kind its body must hold, or null for an event that is `other`.
 */
function eventNamed(name: string | null | undefined): readonly [WebhookEventType, string] | null {
  return typeof name === 'string' && hasOwn(EVENTS, name) ? (EVENTS[name] as readonly [WebhookEventType, string]) : null
}

/* lint-disable workspace/lib-require-jsdoc-example */
/**
 * Tells what a GitLab delivery is about from its `X-Gitlab-Event` header alone, which nothing signs.
 *
 * @param headers - The request's headers.
 * @returns `ref`, `run` or `other`; `other` for a missing or a repeated header.
 */
export function gitlabWebhookTypeOf(headers: WebhookHeaders): WebhookEventType {
  return eventNamed(headerOf(headers, EVENT_HEADER))?.[0] ?? 'other'
}
/* lint-enable workspace/lib-require-jsdoc-example */

/**
 * Reads the key of a GitLab delivery: `webhook-id`, the same on every retry, else `Idempotency-Key`, which holds the same value on older
 * instances, else the SHA-256 of the body.
 *
 * @param headers - The request's headers.
 * @param bytes - The body's bytes.
 * @returns A text the same on every redelivery of the delivery.
 */
async function keyOf(headers: WebhookHeaders, bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const id = headerOf(headers, 'webhook-id')
  if (isDeliveryKey(id)) return id
  const idempotency = headerOf(headers, 'idempotency-key')
  return isDeliveryKey(idempotency) ? idempotency : bodyDigestOf(bytes)
}

/**
 * Reads the members of a push, a tag push or a pipeline, the agreement of the header and the body's `object_kind` first.
 *
 * @param reader - The body's reader.
 * @param type - What the header says the delivery is about.
 * @param kind - The `object_kind` the header asks of the body.
 * @returns The members.
 */
function eventOf(reader: PayloadReader, type: WebhookEventType, kind: string): EventBody {
  reader.member(['object_kind'], (value) => value === kind)
  return type === 'ref' ? refEventOf(reader, PROJECT) : runEventOf(reader, PIPELINE)
}

/**
 * Verifies a GitLab delivery, as {@link verifyGitlabWebhook} does, then reads it: a push or a tag push as a `ref` event, a pipeline as
 * a `run` event, and any other event as `other` without its body being parsed. The header only chooses which shape is checked, and the
 * body's `object_kind` must agree with it. The key is `webhook-id`, else `Idempotency-Key`, else the SHA-256 of the body. Under the
 * plain secret token of older instances the verifier vouches for no part of the body, so whoever saw one delivery can produce any
 * reading: configure a signing token. Runs wherever `crypto.subtle` exists.
 *
 * @param headers - The request's headers: a `Headers`, or a record by name in any case, such as Node's.
 * @param body - The body exactly as it arrived, its bytes or its text.
 * @param secret - The webhook's signing token, `whsec_` and all, or its secret token.
 * @param options - The clock and the tolerance a signing token's timestamp is held to.
 * @returns The event, or the problem: `signature`, `body`, or `event` with the pointer of the first member that failed.
 * @throws {Error} Rejects where the runtime has no `crypto.subtle`, as a browser page outside a secure context.
 *
 * @example A pipeline that failed, keyed by the delivery's id
 * ```typescript
 * import { readGitlabWebhook } from '@hyperfrontend/forge/gitlab'
 *
 * async function receive(request: Request, signingToken: string): Promise<Response> {
 *   const reading = await readGitlabWebhook(request.headers, new Uint8Array(await request.arrayBuffer()), signingToken)
 *   if (reading.event === null) return new Response(reading.member ?? reading.problem, { status: reading.problem === 'signature' ? 401 : 422 })
 *   if (reading.event.type === 'run' && reading.event.run.outcome === 'failure') {
 *     console.log(`pipeline ${reading.event.run.id} failed; delivery ${reading.event.delivery}`)
 *   }
 *   return new Response(null, { status: 204 })
 * }
 * ```
 */
export async function readGitlabWebhook(
  headers: WebhookHeaders,
  body: WebhookBody,
  secret: string,
  options?: WebhookOptions
): Promise<WebhookReading> {
  const verified = await verifyGitlabWebhook(headers, body, secret, options)
  const name = headerOf(headers, EVENT_HEADER)
  const [type, kind] = eventNamed(name) ?? ['other', '']
  return readDelivery(verified, body, {
    kind: 'gitlab',
    name,
    type,
    key: (bytes) => keyOf(headers, bytes),
    read: (reader) => eventOf(reader, type, kind),
  })
}
