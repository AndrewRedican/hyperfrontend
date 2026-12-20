import type { WebhookBody, WebhookHeaders } from '../webhook'
import { bodyBytesOf, isSecret, signedWithHex } from '../signature/digest'
import { headerOf } from '../signature/headers'

// note: What X-Hub-Signature-256 holds: the scheme, then the digest as 64 lower-case hexadecimal characters.
const SIGNATURE = /^sha256=[0-9a-f]{64}$/
const SIGNATURE_PREFIX = 'sha256='

/**
 * Verifies a GitHub webhook delivery: its `X-Hub-Signature-256` header is `sha256=` and the HMAC-SHA-256 of the exact body under the
 * webhook's secret, in lower-case hexadecimal, compared in constant time over Web Crypto. Runs wherever `crypto.subtle` exists.
 *
 * @param headers - The request's headers: a `Headers`, or a record by name in any case, such as Node's.
 * @param body - The body exactly as it arrived, its bytes or its text; never a body parsed and serialised again.
 * @param secret - What the webhook signs with, as set on GitHub.
 * @returns `true` only for a delivery the secret signed; `false` for anything else, an empty secret and a missing, repeated or malformed header included.
 * @throws {Error} Rejects where the runtime has no `crypto.subtle`, as a browser page outside a secure context.
 *
 * @example GitHub's published test delivery, and the same under another secret
 * ```typescript
 * import { verifyGithubWebhook } from '@hyperfrontend/forge/github'
 *
 * const headers = { 'X-Hub-Signature-256': 'sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17' }
 *
 * await verifyGithubWebhook(headers, 'Hello, World!', "It's a Secret to Everybody") // => true
 * await verifyGithubWebhook(headers, 'Hello, World!', 'another secret') // => false
 * ```
 */
export async function verifyGithubWebhook(headers: WebhookHeaders, body: WebhookBody, secret: string): Promise<boolean> {
  const bytes = bodyBytesOf(body)
  const header = headerOf(headers, 'x-hub-signature-256')
  if (!isSecret(secret) || bytes === null || typeof header !== 'string' || !SIGNATURE.test(header)) return false
  return signedWithHex(bytes, secret, [header.slice(SIGNATURE_PREFIX.length)])
}
