import type { KeyObject } from 'node:crypto'
import type { HttpFetch } from '@hyperfrontend/server/identity'
import { createSign, generateKeyPairSync } from 'node:crypto'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'

/** A stand-in for a CI host's issuer of workload tokens: it signs what a spec asks for, and publishes the key it signs with. */
export interface StandInIssuer {
  /** The `iss` of every token it signs. */
  readonly issuer: string
  /** Where its key set is asked for. */
  readonly jwksUri: string
  /** Signs a token with the claims given, issued at the clock's reading and good for the seconds given, five minutes unless said, or as the claims say. */
  sign(claims: Readonly<Record<string, unknown>>, lifetimeSeconds?: number): string
}

/** The stand-in issuers of a spec, with the HTTP function that answers for all of them. */
export interface StandInIssuers {
  /** Makes one more issuer. */
  create(origin: string): StandInIssuer
  /** Answers the key set of each issuer made, and 404 for any other address. */
  readonly http: HttpFetch
}

/**
 * Writes one segment of a compact JWS.
 *
 * @param value - The header or the claims.
 * @returns The base64url of the value's JSON text.
 */
function segment(value: unknown): string {
  return Buffer.from(stringify(value)).toString('base64url')
}

/**
 * Makes stand-ins for the issuers of workload tokens: each signs with a key pair of its own, made for the spec's process and written nowhere.
 *
 * @param now - The clock a token's times are read from.
 * @returns The issuers, and the HTTP function a token verifier reaches them through.
 */
export function standInIssuers(now: () => number): StandInIssuers {
  const keySets: Record<string, string> = {}
  return {
    create: (origin) => {
      const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
      const jwksUri = `${origin}/keys`
      keySets[jwksUri] = stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'ES256', use: 'sig' }] })
      return {
        issuer: origin,
        jwksUri,
        sign: (claims, lifetimeSeconds = 300) => {
          const iat = floor(now() / 1000)
          const input = `${segment({ alg: 'ES256', kid: 'k1', typ: 'JWT' })}.${segment({ iss: origin, iat, exp: iat + lifetimeSeconds, ...claims })}`
          const key: KeyObject = privateKey
          return `${input}.${createSign('SHA256').update(input).sign({ key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`
        },
      }
    },
    http: (call) => {
      const body = keySets[call.url]
      return promiseResolve(
        body === undefined ? { status: 404, body: createUint8Array(0) } : { status: 200, body: createUint8Array(Buffer.from(body)) }
      )
    },
  }
}
