import { createHmac, timingSafeEqual } from 'node:crypto'

// note: What a delivery's signature header holds: the scheme, then the digest as 64 lower-case hexadecimal characters.
const SIGNATURE = /^sha256=[0-9a-f]{64}$/

/**
 * Tells whether a delivery was signed with a webhook's secret: its `X-Hub-Signature-256` header is `sha256=` and the HMAC-SHA-256 of the raw
 * body under the secret, in 64 lower-case hexadecimal characters, compared in constant time.
 *
 * @param header - The header as the request carried it: one text, several, or none.
 * @param body - The body, as it arrived.
 * @param secret - The webhook's secret.
 * @returns `true` only for a header of the right shape whose digest is the body's under the secret.
 *
 * @example A delivery signed with the secret, and one signed with another
 * ```typescript
 * import { createHmac } from 'node:crypto'
 *
 * const body = Buffer.from('{"action":"requested"}')
 * const signed = `sha256=${createHmac('sha256', 'a-secret-of-at-least-32-characters').update(body).digest('hex')}`
 *
 * isSignedDelivery(signed, body, 'a-secret-of-at-least-32-characters') // => true
 * isSignedDelivery(signed, body, 'another-secret-of-32-characters!!') // => false
 * ```
 */
export function isSignedDelivery(header: string | readonly string[] | undefined, body: Uint8Array, secret: string): boolean {
  if (typeof header !== 'string' || !SIGNATURE.test(header)) {
    return false
  }
  const expected = createHmac('sha256', secret).update(body).digest()
  return timingSafeEqual(Buffer.from(header.slice('sha256='.length), 'hex'), expected)
}
