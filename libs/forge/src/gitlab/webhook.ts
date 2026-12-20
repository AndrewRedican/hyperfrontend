import type { WebhookBody, WebhookHeaders, WebhookOptions } from '../webhook'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { abs, floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { isFinite, isSafeInteger, parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { bodyBytesOf, bytesOfBase64, hmacKey, hmacSha256, isSecret, matchesAny, utf8Of } from '../signature/digest'
import { byteStringOf, headerOf } from '../signature/headers'

// note: A signing token is `whsec_` and the key in padded base64, as Standard Webhooks marks a secret and GitLab shows it; with a length that is a multiple of four, this pattern holds padded base64 alone.
const SIGNING_TOKEN_PREFIX = 'whsec_'
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/
const BASE64_QUANTUM = 4

// note: With no `.` in the id and digits alone in the timestamp, the signed text `<id>.<timestamp>.<body>` can be cut in one place only.
const MESSAGE_ID = /^[A-Za-z0-9_-]{1,255}$/
const TIMESTAMP = /^[1-9][0-9]{0,10}$/

// note: An item of webhook-signature is a version, a comma and a signature; a `v1` signature is the 32 bytes of an HMAC-SHA-256 in padded base64.
const ITEM_SEPARATOR = ' '
const V1_PREFIX = 'v1,'
const V1 = /^v1,[A-Za-z0-9+/]{43}=$/

// note: The Standard Webhooks reference library's tolerance, in seconds, either side of the receiver's clock.
const DEFAULT_TOLERANCE_SECONDS = 300
const MS_PER_SECOND = 1000

/** The clock a signed delivery's own time is held to, and how far from it that time may be. */
interface Freshness {
  /** The receiver's clock, in milliseconds since the epoch. */
  readonly now: number
  /** How far, in whole seconds, either way. */
  readonly toleranceSeconds: number
}

/**
 * Verifies a GitLab webhook delivery. The receiver's secret chooses how, never the request. A signing token (GitLab 19.0 and later),
 * passed as GitLab shows it with its `whsec_` prefix, checks `webhook-signature` as Standard Webhooks does: an HMAC-SHA-256 of
 * `webhook-id`, `webhook-timestamp` and the exact body, with the timestamp held to `toleranceSeconds` of `now`. Any other secret is the
 * plain secret token of older instances, compared with `X-Gitlab-Token`; it covers no part of the body. Neither mode reads the other's
 * headers. Every comparison takes constant time over Web Crypto, so it runs wherever `crypto.subtle` exists.
 *
 * @param headers - The request's headers: a `Headers`, or a record by name in any case, such as Node's.
 * @param body - The body exactly as it arrived, its bytes or its text; never a body parsed and serialised again.
 * @param secret - The webhook's signing token, `whsec_` and all, or its secret token, which must not begin with `whsec_`.
 * @param options - The clock and the tolerance a signing token's timestamp is held to; the secret token ignores them.
 * @returns `true` only for a delivery the signing token signed in time, or that carried the secret token; `false` for anything else.
 * @throws {Error} Rejects where the runtime has no `crypto.subtle`, as a browser page outside a secure context.
 *
 * @example A delivery signed with a signing token, at the time it was sent and an hour later
 * ```typescript
 * import { verifyGitlabWebhook } from '@hyperfrontend/forge/gitlab'
 *
 * const headers = {
 *   'webhook-id': 'msg_p5jXN8AQM9LWM0D4loKWxJek',
 *   'webhook-timestamp': '1614265330',
 *   'webhook-signature': 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=',
 * }
 * const signingToken = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw'
 *
 * await verifyGitlabWebhook(headers, '{"test": 2432232314}', signingToken, { now: 1614265330000 }) // => true
 * await verifyGitlabWebhook(headers, '{"test": 2432232314}', signingToken, { now: 1614268930000 }) // => false: an hour old
 * ```
 */
export async function verifyGitlabWebhook(
  headers: WebhookHeaders,
  body: WebhookBody,
  secret: string,
  options?: WebhookOptions
): Promise<boolean> {
  const bytes = bodyBytesOf(body)
  if (!isSecret(secret) || bytes === null) return false
  return secret.startsWith(SIGNING_TOKEN_PREFIX)
    ? signedWithToken(headers, bytes, secret.slice(SIGNING_TOKEN_PREFIX.length), options)
    : sentWithToken(headers, secret)
}

/**
 * Checks a delivery under a signing token, as Standard Webhooks signs one. `X-Gitlab-Token` is never read.
 *
 * @param headers - The request's headers.
 * @param body - The body's bytes.
 * @param key - The signing token after its `whsec_` prefix: the key in base64.
 * @param options - The caller's clock and tolerance, or nothing for the defaults.
 * @returns `true` when one `v1` signature is the delivery's under the key, and its timestamp is fresh.
 */
async function signedWithToken(headers: unknown, body: Uint8Array<ArrayBuffer>, key: string, options: unknown): Promise<boolean> {
  if (key === '' || key.length % BASE64_QUANTUM !== 0 || !BASE64.test(key)) return false
  const id = headerOf(headers, 'webhook-id')
  const timestamp = headerOf(headers, 'webhook-timestamp')
  const signature = headerOf(headers, 'webhook-signature')
  if (typeof id !== 'string' || !MESSAGE_ID.test(id) || typeof timestamp !== 'string' || !TIMESTAMP.test(timestamp)) return false
  const signatures = v1SignaturesOf(signature)
  const freshness = freshnessOf(options)
  if (signatures === null || freshness === null) return false
  if (abs(floor(freshness.now / MS_PER_SECOND) - parseInt(timestamp, 10)) > freshness.toleranceSeconds) return false
  const prefix = utf8Of(`${id}.${timestamp}.`)
  const signed = createUint8Array(prefix.length + body.length)
  signed.set(prefix)
  signed.set(body, prefix.length)
  const digest = await hmacSha256(await hmacKey(bytesOfBase64(key)), signed)
  return matchesAny(
    digest,
    signatures.map((item) => bytesOfBase64(item.slice(V1_PREFIX.length)))
  )
}

/**
 * Reads the `v1` items of `webhook-signature`, skipping those of other versions as the Standard Webhooks library does.
 *
 * @param header - The header, as {@link headerOf} answered it.
 * @returns Each `v1` item, or null where the header is missing or repeated, holds an empty item or a malformed `v1` item, or has none.
 */
function v1SignaturesOf(header: string | null | undefined): readonly string[] | null {
  if (typeof header !== 'string') return null
  const items = header.split(ITEM_SEPARATOR)
  // why: two spaces, or one at an end, leave an empty item, which refuses the whole header
  if (items.includes('')) return null
  const signatures = items.filter((item) => item.startsWith(V1_PREFIX))
  // why: one malformed v1 item refuses the whole header, as one malformed value of Forge's does
  if (signatures.length === 0 || !signatures.every((item) => V1.test(item))) return null
  return signatures
}

/**
 * Reads the caller's clock and tolerance, or the defaults.
 *
 * @param options - What the caller passed as the options.
 * @returns The clock and tolerance, or null for options that are not an object, a clock that is not a finite number, or a tolerance that is not a whole number of seconds.
 */
function freshnessOf(options: unknown): Freshness | null {
  if (options === undefined || options === null) return { now: dateNow(), toleranceSeconds: DEFAULT_TOLERANCE_SECONDS }
  if (typeof options !== 'object') return null
  const { now = dateNow(), toleranceSeconds = DEFAULT_TOLERANCE_SECONDS } = options as WebhookOptions
  if (!isFinite(now) || !isSafeInteger(toleranceSeconds) || toleranceSeconds < 0) return null
  return { now, toleranceSeconds }
}

/**
 * Checks a delivery under a secret token, compared with `X-Gitlab-Token` as the bytes it arrived as. The `webhook-*` headers are never read.
 *
 * @param headers - The request's headers.
 * @param secret - The token the webhook was given, which it sends as it is.
 * @returns `true` when the header carries the secret token.
 */
async function sentWithToken(headers: unknown, secret: string): Promise<boolean> {
  const token = headerOf(headers, 'x-gitlab-token')
  if (typeof token !== 'string' || token === '') return false
  const sent = byteStringOf(token)
  if (sent === null) return false
  return matchesAny(utf8Of(secret), [sent])
}
