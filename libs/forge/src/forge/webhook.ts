import type { WebhookBody, WebhookHeaders } from '../webhook'
import { bodyBytesOf, isSecret, signedWithHex } from '../signature/digest'
import { headerOf } from '../signature/headers'

// note: Each value of X-Forge-Signature-256: the scheme, then the digest as 64 lower-case hexadecimal characters; the values are joined by a comma and a space.
const SIGNATURE = /^sha256=[0-9a-f]{64}$/
const SIGNATURE_PREFIX = 'sha256='
const SIGNATURE_SEPARATOR = ', '

/**
 * Verifies a Forge webhook delivery: each value of its `X-Forge-Signature-256` header is `sha256=` and the HMAC-SHA-256 of the exact body
 * under one of the hook's secrets, in lower-case hexadecimal, and the delivery passes when one value is the body's under the secret given.
 * Every value is compared in constant time over Web Crypto, so it runs wherever `crypto.subtle` exists.
 *
 * @param headers - The request's headers: a `Headers`, or a record by name in any case, such as Node's.
 * @param body - The body exactly as it arrived, its bytes or its text; never a body parsed and serialised again.
 * @param secret - What the hook signs with, its current value or the previous one while a rotation lasts.
 * @returns `true` only for a delivery the secret signed; `false` for anything else, an empty secret and a missing header or any malformed value included.
 * @throws {Error} Rejects where the runtime has no `crypto.subtle`, as a browser page outside a secure context.
 *
 * @example A delivery while the hook's secret is being rotated passes under either secret
 * ```typescript
 * import { verifyForgeWebhook } from '@hyperfrontend/forge/forge'
 *
 * const headers = {
 *   'x-forge-signature-256':
 *     'sha256=1a0f25ecf96087134c883a2f5f8e16cd10274620deebf01ac478bf6ecd61446d, sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17',
 * }
 *
 * await verifyForgeWebhook(headers, 'Hello, World!', "It's a Secret to Everybody") // => true
 * await verifyForgeWebhook(headers, 'Hello, World!', 'another secret, rotated out') // => true
 * ```
 */
export async function verifyForgeWebhook(headers: WebhookHeaders, body: WebhookBody, secret: string): Promise<boolean> {
  const bytes = bodyBytesOf(body)
  const header = headerOf(headers, 'x-forge-signature-256')
  if (!isSecret(secret) || bytes === null || typeof header !== 'string') return false
  const values = header.split(SIGNATURE_SEPARATOR)
  // why: one malformed value refuses the whole header, as verifyPushSignature does
  if (!values.every((value) => SIGNATURE.test(value))) return false
  return signedWithHex(
    bytes,
    secret,
    values.map((value) => value.slice(SIGNATURE_PREFIX.length))
  )
}
