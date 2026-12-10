import type { HttpAnswer, HttpCall, HttpFetch } from '@hyperfrontend/server/identity'
import { generateKeyPairSync, sign } from 'node:crypto'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { createURL, createURLSearchParams } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

/** A sign-in a spec arranges: who the issuer says signed in. */
export interface PendingSignIn {
  /** The nonce the relying party asked for. */
  readonly nonce: string
  /** The claims of the id token beside `iss`, `aud`, the times and the nonce. */
  readonly claims: Readonly<Record<string, unknown>>
}

/** OpenID Connect issuers in the process: each publishes a discovery document and a key set and signs id tokens with `node:crypto`. */
export interface StandInIssuers {
  /** The transport the identity tier is handed. */
  readonly http: HttpFetch
  /** Arranges what the token endpoint answers for a code. */
  arrange(code: string, pending: PendingSignIn): void
}

/** A key pair of P-256 the issuers sign with. */
const KEYS = generateKeyPairSync('ec', { namedCurve: 'P-256' })

/**
 * Encodes a JSON segment of a token.
 *
 * @param value - A header or the claims.
 * @returns Its base64url text.
 */
function segment(value: unknown): string {
  return Buffer.from(stringify(value)).toString('base64url')
}

/**
 * Answers JSON.
 *
 * @param value - The body.
 * @returns The answer.
 */
function json(value: unknown): HttpAnswer {
  return { status: 200, body: Buffer.from(stringify(value)) }
}

/**
 * Builds issuers in the process, on a clock a spec gives.
 *
 * @param now - Wall time in milliseconds, which the tokens' times are written in.
 * @returns The issuers, which answer for any issuer URL.
 *
 * @example Signing a person in through a stand-in
 * ```typescript
 * const issuers = standInIssuers(() => clock.now)
 * const forge = await startForge({ dataDir, options: { identity: { http: issuers.http } } })
 * ```
 */
export function standInIssuers(now: () => number): StandInIssuers {
  const pending = createMap<string, PendingSignIn>()
  const http: HttpFetch = async (call: HttpCall) => {
    const url = createURL(call.url)
    const issuer = url.origin
    if (url.pathname === '/.well-known/openid-configuration') {
      return json({
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['ES256'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['client_secret_basic', 'none'],
      })
    }
    if (url.pathname === '/jwks')
      return json({ keys: [{ ...KEYS.publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig', alg: 'ES256' }] })
    const form = createURLSearchParams(call.body ?? '')
    const arranged = pending.get(form.get('code') ?? '')
    if (arranged === undefined) throw createError('the stand-in issuer has no sign-in arranged for this code')
    const basic = Buffer.from((call.headers['Authorization'] ?? '').slice('Basic '.length), 'base64').toString()
    const clientId = form.get('client_id') ?? decodeURIComponent(basic.slice(0, basic.indexOf(':')))
    const iat = floor(now() / 1000)
    const input = `${segment({ alg: 'ES256', kid: 'k1', typ: 'JWT' })}.${segment({ iss: issuer, aud: clientId, iat, exp: iat + 300, nonce: arranged.nonce, ...arranged.claims })}`
    const signature = sign('sha256', Buffer.from(input), { key: KEYS.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')
    return json({ access_token: 'access', token_type: 'Bearer', expires_in: 300, id_token: `${input}.${signature}` })
  }
  return {
    http,
    arrange: (code, arranged) => {
      pending.set(code, arranged)
    },
  }
}
