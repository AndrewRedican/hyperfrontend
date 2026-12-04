import type { KeyRing, Principal } from '../types'
import { createHash, createHmac, hkdfSync } from 'node:crypto'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** The caller every forwarded value of a spec carries unless the spec says otherwise. */
export const FORWARDED_CALLER: Principal = freeze({
  issuer: 'https://issuer.example',
  subject: 'u-1',
  tenant: 'acme',
  roles: freeze(['reader']),
  credential: freeze({ kind: 'bearer', id: 'tok-7f3a', scopes: freeze(['reports:read']), via: null }),
})

/**
 * Derives an assertion id from a label, so the same label gives the same id in every run: 22 characters of the base64url alphabet.
 *
 * @param label - Any text; two labels give two ids.
 * @returns 22 characters that name one assertion.
 *
 * @example Naming two assertions apart
 * ```typescript
 * assertionId('first') !== assertionId('second') // true
 * ```
 */
export function assertionId(label: string): string {
  return createHash('sha256').update(label).digest().subarray(0, 16).toString('base64url')
}

/**
 * Builds the payload of a forwarded principal as a gateway writes it for `POST /reports/7?page=2` towards the service named `reports`,
 * signed at an instant and good for thirty seconds. The credential carries no `via`: the receiver sets it.
 *
 * @param now - The instant of signing, in milliseconds.
 * @param overrides - Members that replace the sound ones; one overridden with `undefined` is left out when the payload is written as JSON.
 * @returns The payload, its members in the order the format writes them.
 *
 * @example Writing a payload that claims another method
 * ```typescript
 * forwardedPayload(clock.now(), { method: 'DELETE' })
 * ```
 */
export function forwardedPayload(now: number, overrides: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  const { issuer, subject, tenant, roles, credential } = FORWARDED_CALLER
  return {
    audience: 'reports',
    id: assertionId('assertion'),
    issuedAt: now,
    expiresAt: now + 30000,
    method: 'POST',
    path: '/reports/7',
    query: 'page=2',
    principal: { issuer, subject, tenant, roles, credential: { kind: credential.kind, id: credential.id, scopes: credential.scopes } },
    ...overrides,
  }
}

/**
 * Signs a header value with `node:crypto`, independently of the code under test: the key is HKDF-SHA-256 over the ring secret with an empty salt
 * and the purpose of the audience, and the code is HMAC-SHA-256 over everything before its dot. Whatever the payload is, the value carries a MAC that verifies,
 * so a spec reaches the checks that come after the MAC with a payload no gateway would write.
 *
 * @param ring - The ring whose secret signs.
 * @param keyId - The id of the ring key that signs, written into the value.
 * @param audience - The service name the key is derived for.
 * @param payload - The payload: a value written as JSON, or bytes written as they are.
 * @returns The value of the `Forwarded-Principal` header.
 *
 * @example Signing a payload with a member too many
 * ```typescript
 * const value = signForwarded(ringOf('k1'), 'k1', 'reports', { ...forwardedPayload(clock.now()), extra: true })
 * ```
 */
export function signForwarded(ring: KeyRing, keyId: string, audience: string, payload: unknown): string {
  const key = Buffer.from(
    hkdfSync('sha256', ring.reveal(keyId) as Uint8Array, Buffer.alloc(0), `hyperfrontend/identity/v1/forwarded/${audience}`, 32)
  )
  const signed = `v1.${keyId}.${(Buffer.isBuffer(payload) ? payload : Buffer.from(stringify(payload))).toString('base64url')}`
  return `${signed}.${createHmac('sha256', key).update(signed).digest('base64url')}`
}
