import { createHmac, timingSafeEqual } from 'node:crypto'

export type {
  PushEvent,
  PushEventMirror,
  PushEventPerson,
  PushEventPusher,
  PushEventRepository,
  PushEventUnknown,
} from './push-event-check'
export { checkPushEvent } from './push-event-check'

// note: The prefix of each value of the signature header, as GitHub writes its own.
const SIGNATURE_PREFIX = 'sha256='
// note: What separates two values of the signature header, which holds two while a secret is being rotated.
const SIGNATURE_SEPARATOR = ', '
const SIGNATURE = /^sha256=[0-9a-f]{64}$/

/**
 * Checks the signature of a delivery: the header `X-Forge-Signature-256` holds one or more values `sha256=` and the HMAC-SHA256 of the
 * exact bytes of the body under a secret, in lower-case hexadecimal, separated by a comma and a space. The instance sends two while the
 * hook's secret is being rotated, one under the new value and one under the previous, so the receiver passes a delivery when any value
 * is the body's under the secret it holds. Each comparison takes the same time whatever the value holds.
 *
 * @param body - The body exactly as it arrived: its bytes, or its text decoded as UTF-8.
 * @param header - The value of `X-Forge-Signature-256`, or `undefined` when the request had none.
 * @param secret - The secret the hook was created with.
 * @returns `true` when any value is the body's signature under that secret; `false` when none is, and for a header of another shape.
 *
 * @example A receiver refuses a delivery it cannot verify
 * ```typescript
 * import { verifyPushSignature } from '@hyperfrontend/forge/forge'
 *
 * if (!verifyPushSignature(body, request.headers['x-forge-signature-256'], process.env.FORGE_HOOK_SECRET ?? '')) {
 *   response.statusCode = 401
 * }
 * ```
 */
export function verifyPushSignature(body: string | Uint8Array, header: string | undefined, secret: string): boolean {
  if (header === undefined) return false
  const values = header.split(SIGNATURE_SEPARATOR)
  if (!values.every((value) => SIGNATURE.test(value))) return false
  const expected = createHmac('sha256', secret).update(body).digest()
  let matched = false
  for (const value of values) {
    // why: every value is compared, so the time taken does not say which value matched
    if (timingSafeEqual(expected, Buffer.from(value.slice(SIGNATURE_PREFIX.length), 'hex'))) matched = true
  }
  return matched
}
