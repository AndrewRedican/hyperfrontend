import type { KeyObject } from 'node:crypto'
import type { TestKeyPair } from './keys'
import { createSign } from 'node:crypto'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** The two times every token of a spec carries, in seconds as a token writes them. */
export interface TokenTimes {
  /** When the token was issued: the clock's reading, in whole seconds. */
  readonly iat: number
  /** When the token expires. */
  readonly exp: number
}

/** One key of a key set made for a spec. */
export interface KeySetEntry {
  /** The key's id, as the set publishes it. */
  readonly kid: string
  /** The pair whose public half is published. */
  readonly pair: TestKeyPair
}

/** What a provider may do to its key set that a reader has to put up with, or refuse. Each switch is off when omitted. */
export interface KeySetOddities {
  /** Adds members no reader knows to every key and to the set itself. */
  readonly unknownMembers?: boolean
  /** Adds an RSA key marked for encryption beside the signing keys. */
  readonly encryptionKey?: boolean
  /** Leaves `alg` out of every key. */
  readonly withoutAlg?: boolean
  /** Leaves `kid` out of every key. */
  readonly withoutKid?: boolean
  /** Writes the modulus of every RSA key with a leading zero byte, which RFC 7518 forbids and some serialisers write. */
  readonly leadingZero?: boolean
  /** Writes the exponent of every RSA key as 1, under which a forged signature verifies. */
  readonly exponentOne?: boolean
}

/**
 * Writes one segment of a compact JWS: the base64url of a value's JSON text.
 *
 * @param value - The header or the claims.
 * @returns The base64url text, without padding.
 *
 * @example Writing a header
 * ```typescript
 * segment({ alg: 'ES256' }) // 'eyJhbGciOiJFUzI1NiJ9'
 * ```
 */
export function segment(value: unknown): string {
  return Buffer.from(stringify(value)).toString('base64url')
}

/**
 * Signs a signing input with `node:crypto`, independently of the code under test.
 *
 * @param algorithm - `RS256` signs with RSASSA-PKCS1-v1_5; `ES256` with ECDSA, the signature written as two integers of 32 bytes.
 * @param input - The signing input: `<header>.<payload>`, each segment as it will be sent.
 * @param key - The private key.
 * @returns The signature segment.
 *
 * @example Signing segments a spec wrote by hand
 * ```typescript
 * const input = `${segment({ alg: 'ES256' })}.${segment({ iss: 'https://issuer.example' })}`
 * const token = `${input}.${signatureOf('ES256', input, ecPair('issuer-a').privateKey)}`
 * ```
 */
export function signatureOf(algorithm: 'RS256' | 'ES256', input: string, key: KeyObject): string {
  const signer = createSign('SHA256').update(input)
  return (algorithm === 'ES256' ? signer.sign({ key, dsaEncoding: 'ieee-p1363' }) : signer.sign(key)).toString('base64url')
}

/**
 * Signs a compact JWS from a header and claims. The algorithm is the header's `alg`: `ES256` signs with ECDSA and anything else with RSA,
 * so a spec can write a header the tier must refuse and still get a token with a real signature.
 *
 * @param header - The protected header, written as it is given.
 * @param claims - The payload, written as it is given.
 * @param key - The private key of a pair from `keys.ts`.
 * @returns The token: three segments joined by dots.
 *
 * @example Signing a token an issuer would mint
 * ```typescript
 * const clock = handClock()
 * const claims = { iss: 'https://issuer.example', aud: 'reports', sub: 'u-1', ...tokenTimes(clock.now()) }
 * const token = signToken({ alg: 'ES256', kid: 'a1', typ: 'JWT' }, claims, ecPair('issuer-a').privateKey)
 * ```
 */
export function signToken(header: Readonly<Record<string, unknown>>, claims: Readonly<Record<string, unknown>>, key: KeyObject): string {
  const input = `${segment(header)}.${segment(claims)}`
  return `${input}.${signatureOf(header['alg'] === 'ES256' ? 'ES256' : 'RS256', input, key)}`
}

/**
 * Gives the times of a token relative to a clock's reading, so that a spec moves the clock and not the token.
 *
 * @param nowMs - The clock's reading, in milliseconds.
 * @param lifetimeSeconds - How long the token is good for; 300 when omitted.
 * @returns `iat` at the reading and `exp` a lifetime later, both in whole seconds.
 *
 * @example Minting a token that is good for five minutes on the hand clock
 * ```typescript
 * tokenTimes(1700000000000) // { iat: 1700000000, exp: 1700000300 }
 * ```
 */
export function tokenTimes(nowMs: number, lifetimeSeconds = 300): TokenTimes {
  const iat = floor(nowMs / 1000)
  return { iat, exp: iat + lifetimeSeconds }
}

/**
 * Builds a key set from parts, as the JSON value a provider would serve, with the oddities a spec switches on.
 * Each key is published with its `kid`, `use: 'sig'` and the `alg` of its type unless a switch says otherwise.
 *
 * @param entries - The keys, in the order they are listed.
 * @param oddities - What the provider does that a reader has to put up with, or refuse; nothing when omitted.
 * @returns The set: an object whose `keys` is the list.
 *
 * @example Serving a key set with a sloppy modulus
 * ```typescript
 * const keys = keySet([{ kid: 'r1', pair: rsaPair() }], { leadingZero: true, withoutAlg: true })
 * const provider = scriptedFetch([jsonAnswer(200, keys)])
 * ```
 */
export function keySet(entries: readonly KeySetEntry[], oddities: KeySetOddities = {}): Record<string, unknown> {
  const keys: Record<string, unknown>[] = entries.map(({ kid, pair }) => {
    const { jwk } = pair
    const members: Record<string, unknown> =
      jwk.kty === 'RSA'
        ? {
            kty: 'RSA',
            n:
              oddities.leadingZero === true
                ? Buffer.concat([Buffer.alloc(1), Buffer.from(jwk.n, 'base64url')]).toString('base64url')
                : jwk.n,
            e: oddities.exponentOne === true ? 'AQ' : jwk.e,
          }
        : { ...jwk }
    return {
      ...members,
      ...(oddities.withoutKid === true ? {} : { kid }),
      use: 'sig',
      ...(oddities.withoutAlg === true ? {} : { alg: jwk.kty === 'RSA' ? 'RS256' : 'ES256' }),
      ...(oddities.unknownMembers === true ? { x5t: 'unknown', cloud_instance_name: 'example.test' } : {}),
    }
  })
  const encryption = entries.find(({ pair }) => pair.jwk.kty === 'RSA')?.pair.jwk
  return {
    keys: [
      ...keys,
      ...(oddities.encryptionKey === true && encryption !== undefined
        ? [{ ...encryption, kid: 'enc-1', use: 'enc', alg: 'RSA-OAEP' }]
        : []),
    ],
    ...(oddities.unknownMembers === true ? { next_update: 'never' } : {}),
  }
}

/**
 * Builds a discovery document from parts, as the JSON value a provider would serve: the issuer, the three endpoints under it,
 * and the members that say what the provider supports. A member overridden with `undefined` is left out when the document is written as JSON.
 *
 * @param issuer - The provider's issuer; the endpoints are `/authorize`, `/token` and `/jwks` under it.
 * @param overrides - Members that replace the sound ones, or add ones no reader knows.
 * @returns The members a provider would serve, ready to be written as JSON.
 *
 * @example Serving a document that names no token endpoint
 * ```typescript
 * const document = discoveryDocument('https://issuer.example', { token_endpoint: undefined, service_documentation: 'https://issuer.example/docs' })
 * const provider = scriptedFetch([jsonAnswer(200, document)])
 * ```
 */
export function discoveryDocument(issuer: string, overrides: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  const base = issuer.endsWith('/') ? issuer.slice(0, -1) : issuer
  return {
    issuer,
    authorization_endpoint: `${base}/authorize`,
    token_endpoint: `${base}/token`,
    jwks_uri: `${base}/jwks`,
    response_types_supported: ['code'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256', 'ES256'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['client_secret_basic'],
    authorization_response_iss_parameter_supported: true,
    ...overrides,
  }
}
