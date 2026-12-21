import type { WebhookBody, WebhookEventType, WebhookHeaders, WebhookReading } from '../webhook'
import { bodyBytesOf } from '../signature/digest'
import { headerOf } from '../signature/headers'
import {
  accepted,
  BODY_REFUSED,
  bodyDigestOf,
  eventRefused,
  jsonObjectOf,
  memberAt,
  SIGNATURE_REFUSED,
  textHeader,
} from '../signature/payload'
import { checkPushEvent } from './push-event-check'
import { verifyForgeWebhook } from './webhook'

// note: The header Forge names a delivery's event in.
const EVENT_HEADER = 'x-forge-event'

/**
 * Tells what a delivery is about by the name of its event.
 *
 * @param name - The header, as `headerOf` answered it.
 * @returns `ref` for a push or a tag, `other` for anything else: Forge sends no run events.
 */
function typeOfName(name: string | null | undefined): WebhookEventType {
  return name === 'push' || name === 'tag' ? 'ref' : 'other'
}

/* lint-disable workspace/lib-require-jsdoc-example */
/**
 * Tells what a Forge delivery is about from its `X-Forge-Event` header alone, which nothing signs.
 *
 * @param headers - The request's headers.
 * @returns `ref` for `push` and `tag`; `other` for anything else, a missing or a repeated header included.
 */
export function forgeWebhookTypeOf(headers: WebhookHeaders): WebhookEventType {
  return typeOfName(headerOf(headers, EVENT_HEADER))
}
/* lint-enable workspace/lib-require-jsdoc-example */

/**
 * Verifies a Forge delivery, as {@link verifyForgeWebhook} does, then reads it: a push or a tag as a `ref` event, and any other event
 * as `other` without its body being parsed. Forge sends no run events. The body's `event` must equal `X-Forge-Event`, and the whole body
 * must pass {@link checkPushEvent}: Forge's event is versioned, so a member it does not know refuses it, with no member named. The key
 * is the body's `delivery`, the same on every attempt; for `other`, the SHA-256 of the body. Runs wherever `crypto.subtle` exists.
 *
 * @param headers - The request's headers: a `Headers`, or a record by name in any case, such as Node's.
 * @param body - The body exactly as it arrived, its bytes or its text.
 * @param secret - What the hook signs with, its current value or the previous one while a rotation lasts.
 * @returns The event, or the problem: `signature`, `body`, or `event` with `/event`, or with no member where the body is no push event.
 * @throws {Error} Rejects where the runtime has no `crypto.subtle`, as a browser page outside a secure context.
 *
 * @example A branch moved on a Forge instance
 * ```typescript
 * import { readForgeWebhook } from '@hyperfrontend/forge/forge'
 *
 * async function receive(request: Request, secret: string): Promise<Response> {
 *   const reading = await readForgeWebhook(request.headers, new Uint8Array(await request.arrayBuffer()), secret)
 *   if (reading.event === null) return new Response(reading.member ?? reading.problem, { status: reading.problem === 'signature' ? 401 : 422 })
 *   if (reading.event.type === 'ref') console.log(`${reading.event.ref} is at ${reading.event.after}`)
 *   return new Response(null, { status: 204 })
 * }
 * ```
 */
export async function readForgeWebhook(headers: WebhookHeaders, body: WebhookBody, secret: string): Promise<WebhookReading> {
  if (!(await verifyForgeWebhook(headers, body, secret))) return SIGNATURE_REFUSED
  // why: the verifier accepts only a body it could take as bytes
  const bytes = bodyBytesOf(body) as Uint8Array<ArrayBuffer>
  const name = textHeader(headerOf(headers, EVENT_HEADER))
  if (typeOfName(name) === 'other') return accepted({ kind: 'forge', name, delivery: await bodyDigestOf(bytes), type: 'other' })
  const root = jsonObjectOf(bytes)
  if (root === null) return BODY_REFUSED
  if (memberAt(root, ['event']) !== name) return eventRefused('/event')
  const event = checkPushEvent(root)
  if (event === null) return eventRefused(null)
  const { repository, ref, before, after, delivery } = event
  return accepted({
    kind: 'forge',
    name,
    delivery,
    type: 'ref',
    repository: { path: repository.path, url: repository.url },
    ref,
    before,
    after,
  })
}
