import type { WebhookBody, WebhookHeaders } from '../webhook'
import { bodyBytesOf, isSecret, signedWithHex } from '../signature/digest'
import { headerOf } from '../signature/headers'

// note: What X-Forgejo-Signature and X-Gitea-Signature hold: the digest as 64 lower-case hexadecimal characters, with no scheme before it.
const SIGNATURE = /^[0-9a-f]{64}$/

/**
 * Verifies a Forgejo webhook delivery: its `X-Forgejo-Signature` header is the HMAC-SHA-256 of the exact body under the webhook's secret,
 * in lower-case hexadecimal, compared in constant time over Web Crypto. Gitea's `X-Gitea-Signature` is read only when Forgejo's header is
 * absent, never in place of one that is present. Runs wherever `crypto.subtle` exists.
 *
 * @param headers - The request's headers: a `Headers`, or a record by name in any case, such as Node's.
 * @param body - The body exactly as it arrived, its bytes or its text; never a body parsed and serialised again.
 * @param secret - What the webhook signs with, as set on Forgejo.
 * @returns `true` only for a delivery the secret signed; `false` for anything else, an empty secret and a missing, repeated or malformed header included.
 * @throws {Error} Rejects where the runtime has no `crypto.subtle`, as a browser page outside a secure context.
 *
 * @example A delivery from Gitea, which sends only X-Gitea-Signature
 * ```typescript
 * import { verifyForgejoWebhook } from '@hyperfrontend/forge/forgejo'
 *
 * const headers = { 'x-gitea-signature': '757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17' }
 *
 * await verifyForgejoWebhook(headers, 'Hello, World!', "It's a Secret to Everybody") // => true
 * ```
 */
export async function verifyForgejoWebhook(headers: WebhookHeaders, body: WebhookBody, secret: string): Promise<boolean> {
  const bytes = bodyBytesOf(body)
  const own = headerOf(headers, 'x-forgejo-signature')
  // why: only an absent header falls back; one that is present, even empty or repeated, is the one judged
  const header = own === undefined ? headerOf(headers, 'x-gitea-signature') : own
  if (!isSecret(secret) || bytes === null || typeof header !== 'string' || !SIGNATURE.test(header)) return false
  return signedWithHex(bytes, secret, [header])
}
