import type { ServiceClock } from '../service/clock'
import type { VerifyKey } from './jwk'
import type { ReadJws } from './jws'
import type { ResolvedDocumentOptions } from './remote-document'
import type { HttpFetch, IdentityContext, TokenAlgorithm } from './types'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { signatureVerifies } from './crypto'
import { utf8Bytes } from './encoding'
import { readVerifyKey } from './jwk'
import { remoteDocument } from './remote-document'

/** The keys of one provider that were kept: at least one. */
export type KeySet = readonly VerifyKey[]

/** What the keys of one provider are fetched with. */
export interface KeySourceOptions {
  /** Where the key set is fetched: an `https` URL, or `http` on a loopback host. */
  readonly url: string
  /** The five numbers of the cache. */
  readonly options: ResolvedDocumentOptions
  /** How the key set is fetched. */
  readonly http: HttpFetch
  /** The clock ages and cooldowns are counted on. */
  readonly clock: ServiceClock
}

/** The keys of one provider, fetched when needed and kept while they are good. */
export interface KeySource {
  /** The one key that answers a token of this algorithm and key id, or `null` when none or more than one does. Rejects with 503 `identity-unavailable` when there is no key set to look in. */
  find(algorithm: TokenAlgorithm, kid: string | undefined, context: IdentityContext): Promise<CryptoKey | null>
}

// note: The most entries a key set may list. A longer one is refused whole, not cut.
const MOST_KEYS = 64

/**
 * Accepts or refuses the body of a key set: a JSON object whose `keys` is an array of at most 64 entries, of which at least one is kept.
 * An entry that fails a rule is skipped and the rest of the set is used, so an encryption key or a key of a type the tier does not verify beside the signing keys is no failure.
 * A set with no entry kept is refused, which makes its fetch a failed one: the keys held before stay in use.
 *
 * @param body - The parsed body of the provider's answer.
 * @returns The kept keys, frozen, or `null` for a body that is no key set or holds no usable key.
 *
 * @example Reading the key set of a provider
 * ```typescript
 * const kept = await acceptKeySet({ keys: [{ kty: 'RSA', n, e: 'AQAB', kid: 'r1', use: 'sig' }, { kty: 'RSA', n, e: 'AQAB', kid: 'enc-1', use: 'enc' }] })
 * kept?.map((key) => key.kid) // ['r1']
 * await acceptKeySet({ keys: [] }) // null
 * ```
 */
export async function acceptKeySet(body: Readonly<Record<string, unknown>>): Promise<KeySet | null> {
  const { keys } = body
  if (!isArray(keys) || keys.length > MOST_KEYS) {
    return null
  }
  const kept = (await promiseAll(keys.map((entry: unknown) => readVerifyKey(entry)))).filter((key): key is VerifyKey => key !== null)
  return kept.length === 0 ? null : freeze(kept)
}

/**
 * Chooses the key that answers a token. A key fits when its type is the token's algorithm and its `kid` equals the token's;
 * a token without a `kid` is answered only when exactly one key of that type is in the set. Two keys that fit are no key: a provider that lists one `kid` twice has said nothing about which one signed.
 *
 * @param keys - The keys of the token's issuer.
 * @param algorithm - The token's `alg`.
 * @param kid - The token's `kid`, or `undefined` when it names none.
 * @returns The one key that fits, or `null`.
 *
 * @example Choosing by key id and by type alone
 * ```typescript
 * chooseKey(kept, 'RS256', 'r1') // the key whose kid is r1, when it is an RSA key and no other RSA key shares the id
 * chooseKey(kept, 'ES256', undefined) // the set's only P-256 key, or null when it has none or several
 * ```
 */
export function chooseKey(keys: KeySet, algorithm: TokenAlgorithm, kid: string | undefined): CryptoKey | null {
  const fitting = keys.filter((key) => key.algorithm === algorithm && (kid === undefined || key.kid === kid))
  return fitting.length === 1 ? (fitting[0] as VerifyKey).key : null
}

/**
 * Builds the keys of one provider on a cached key set. The set is fetched on first use, used while it is fresh, and refreshed beside the requests it serves.
 * A token that names a `kid` the set lacks makes the set be fetched once more, since a provider that rotated its keys publishes the new one before it signs with it:
 * the request waits for the fetch in flight, or starts one when the cooldown has passed, and then looks once more in whatever set is current.
 * That is at most one fetch per cooldown however many tokens carry an unknown `kid`, and a token without a `kid` never causes one.
 *
 * @param source - The address, the numbers of the cache, the HTTP function and the clock.
 * @returns The keys.
 *
 * @example Finding the key a token names
 * ```typescript
 * const keys = keySource({ url: 'https://issuer.example/jwks', options: resolveDocumentOptions(undefined), http, clock })
 * const key = await keys.find('ES256', 'a1', context) // null when the issuer publishes no P-256 key under a1, after one more fetch at most
 * ```
 */
export function keySource(source: KeySourceOptions): KeySource {
  const document = remoteDocument<KeySet>({ ...source, failureCode: 'jwks-fetch-failed', accept: acceptKeySet })
  return freeze({
    find: async (algorithm: TokenAlgorithm, kid: string | undefined, context: IdentityContext) => {
      const key = chooseKey(await document.get(context), algorithm, kid)
      return key !== null || kid === undefined ? key : chooseKey(await document.refetch(context), algorithm, kid)
    },
  })
}

/**
 * Checks the signature of a token against its issuer's keys: the key set must yield exactly one key for the token's `kid` and `alg`,
 * and the signature must verify over the ASCII bytes of the signing input exactly as it was sent.
 *
 * @param keys - The keys of the token's issuer.
 * @param jws - The token as read, its claims not yet believed.
 * @param context - The context a failed fetch is reported through, whose signal ends this request's wait.
 * @returns `'token-key-unknown'`, `'token-signature'`, or `null` for a signature that verifies. Rejects with 503 `identity-unavailable` when there is no key set to look in.
 *
 * @example Believing the claims of a token only once its signature has verified
 * ```typescript
 * const jws = readJws(token, 8192, ['jwt', 'at+jwt'])
 * if (jws.ok === true && (await signatureRefusal(keys, jws, context)) === null) {
 *   // jws.claims were signed by a key the issuer publishes
 * }
 * ```
 */
export async function signatureRefusal(keys: KeySource, jws: ReadJws, context: IdentityContext): Promise<string | null> {
  const key = await keys.find(jws.algorithm, jws.kid, context)
  if (key === null) {
    return 'token-key-unknown'
  }
  return (await signatureVerifies(key, jws.signature, utf8Bytes(jws.signingInput))) ? null : 'token-signature'
}
