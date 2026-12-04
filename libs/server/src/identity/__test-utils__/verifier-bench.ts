import type { HandClock } from '../../service/__test-utils__/hand-clock'
import type { HttpError } from '../../service/http-error'
import type { ClaimMapper, TokenVerifierOptions } from '../token-verifier'
import type { HttpAnswer, HttpCall, TokenVerdict, TokenVerifier } from '../types'
import type { TestKeyPair } from './keys'
import type { ScriptedFetch } from './scripted-fetch'
import { handClock } from '../../service/__test-utils__/hand-clock'
import { createTokenVerifier } from '../token-verifier'
import { ecPair, rsaPair } from './keys'
import { jsonAnswer, scriptedFetch } from './scripted-fetch'
import { keySet, signToken, tokenTimes } from './tokens'

/** What a spec changes about the verifier a bench builds. */
export interface VerifierBenchOptions {
  /** Replaces the mapping of issuer A. */
  readonly mapClaims?: ClaimMapper
  /** Replaces the clock tolerance of the verifier. */
  readonly clockSkewMs?: number
  /** Replaces the cache numbers of the key sets. */
  readonly keySets?: TokenVerifierOptions['keySets']
  /** Answers every key set fetch in place of the two sound sets. */
  readonly answer?: (call: HttpCall) => HttpAnswer | Promise<HttpAnswer>
}

/** A verifier of two issuers over a scripted provider on a hand clock. */
export interface VerifierBench {
  /** The verifier under test. */
  readonly verifier: TokenVerifier
  /** The clock the verifier reads. */
  readonly clock: HandClock
  /** The scripted provider that serves both key sets. */
  readonly provider: ScriptedFetch
}

/** Issuer A: both algorithms, the audience `reports`, a P-256 key `a1` and an RSA key `r1`. */
export const ISSUER_A = 'https://a.example'

/** Issuer B: ES256 only, the audience `reports-b`, a P-256 key `b1`. Its issuer ends in a slash, as some providers spell theirs. */
export const ISSUER_B = 'https://b.example/'

/** Where issuer A publishes its keys. */
export const JWKS_A = 'https://a.example/jwks'

/** Where issuer B publishes its keys. */
export const JWKS_B = 'https://b.example/jwks'

/** The P-256 pair issuer A publishes as `a1`. */
export const KEY_A: TestKeyPair = ecPair('issuer-a')

/** The P-256 pair issuer B publishes as `b1`. */
export const KEY_B: TestKeyPair = ecPair('issuer-b')

/**
 * Builds the key set issuer A serves: its P-256 key `a1` and the process's RSA key as `r1`.
 *
 * @returns The provider's answer.
 *
 * @example Serving issuer A's keys from a script
 * ```typescript
 * const provider = scriptedFetch([keysOfA()])
 * ```
 */
export function keysOfA(): HttpAnswer {
  return jsonAnswer(
    200,
    keySet([
      { kid: 'a1', pair: KEY_A },
      { kid: 'r1', pair: rsaPair() },
    ])
  )
}

/**
 * Builds a verifier of issuers A and B whose key sets a scripted provider serves, on a hand clock.
 * Issuer A maps a token to the subject of its `sub` in the tenant `acme` with the role `reader`; issuer B to the tenant `b-tenant` with one scope.
 *
 * @param options - What the spec changes; nothing when omitted.
 * @returns The verifier, the clock and the provider.
 *
 * @example Verifying a token of issuer A
 * ```typescript
 * const { verifier, clock } = verifierBench()
 * const verdict = await verifier.verify(tokenOf(clock, { alg: 'ES256', kid: 'a1' }, {}, KEY_A), recordingContext())
 * verdict.ok // true
 * ```
 */
export function verifierBench(options: VerifierBenchOptions = {}): VerifierBench {
  const clock = handClock()
  const answerB = jsonAnswer(200, keySet([{ kid: 'b1', pair: KEY_B }]))
  const provider = scriptedFetch([], options.answer ?? ((call) => (call.url === JWKS_A ? keysOfA() : answerB)))
  const verifier = createTokenVerifier(
    {
      issuers: [
        {
          issuer: ISSUER_A,
          audience: 'reports',
          jwksUri: JWKS_A,
          mapClaims:
            options.mapClaims ?? ((claims) => ({ subject: claims['sub'] as string, tenant: 'acme', roles: ['reader'], scopes: null })),
        },
        {
          issuer: ISSUER_B,
          audience: 'reports-b',
          jwksUri: JWKS_B,
          algorithms: ['ES256'],
          mapClaims: (claims) => ({ subject: claims['sub'] as string, tenant: 'b-tenant', roles: [], scopes: ['reports:read'] }),
        },
      ],
      ...(options.clockSkewMs === undefined ? {} : { clockSkewMs: options.clockSkewMs }),
      ...(options.keySets === undefined ? {} : { keySets: options.keySets }),
    },
    { clock, http: provider.http }
  )
  return { verifier, clock, provider }
}

/**
 * Signs a token of issuer A for the audience `reports`, issued at the clock's reading and good for five minutes.
 *
 * @param clock - The clock the token's times are relative to.
 * @param header - The token's header, written as given.
 * @param claims - Claims that replace the sound ones; one overridden with `undefined` is left out of the token.
 * @param pair - The pair that signs.
 * @returns The compact JWS.
 *
 * @example Signing a token that claims another audience
 * ```typescript
 * const token = tokenOf(clock, { alg: 'ES256', kid: 'a1' }, { aud: 'billing' }, KEY_A)
 * ```
 */
export function tokenOf(
  clock: HandClock,
  header: Readonly<Record<string, unknown>>,
  claims: Readonly<Record<string, unknown>>,
  pair: TestKeyPair
): string {
  return signToken(header, { iss: ISSUER_A, aud: 'reports', sub: 'u-1', ...tokenTimes(clock.now()), ...claims }, pair.privateKey)
}

/**
 * Settles a verification into what a spec asserts on.
 *
 * @param pending - The verification.
 * @returns The verdict's code, `'ok'` for a verified token, or the status and code it rejected with.
 *
 * @example Asserting on a refusal and on an outage alike
 * ```typescript
 * await settled(verifier.verify(expired, context)) // 'token-expired'
 * await settled(verifier.verify(token, context)) // { status: 503, code: 'identity-unavailable' } while the issuer is down
 * ```
 */
export function settled(pending: Promise<TokenVerdict>): Promise<unknown> {
  return pending.then(
    (verdict) => (verdict.ok === false ? verdict.code : 'ok'),
    (error: HttpError) => ({ status: error.status, code: error.code })
  )
}
