import type { HandClock } from '../../service/__test-utils__/hand-clock'
import type { ServiceRequest } from '../../service/contract'
import type { HttpError } from '../../service/http-error'
import type { IdentityProviderOptions } from '../provider'
import type { HttpAnswer, HttpCall, IdentityContext, IdentityProvider } from '../types'
import type { TestKeyPair } from './keys'
import type { MemoryStore } from './memory-store'
import type { ScriptedFetch } from './scripted-fetch'
import type { KeySetEntry } from './tokens'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createURL, createURLSearchParams } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { handClock } from '../../service/__test-utils__/hand-clock'
import { createIdentityProvider } from '../provider'
import { ecPair } from './keys'
import { memoryStore } from './memory-store'
import { recordingContext, requestFor } from './requests'
import { ringOf } from './rings'
import { jsonAnswer, scriptedFetch } from './scripted-fetch'
import { cookiePair } from './sessions'
import { discoveryDocument, keySet, signToken, tokenTimes } from './tokens'

/** How a bench differs from a sound provider and a sound relying party. */
export interface ProviderBenchOptions {
  /** Options of the relying party that replace the sound ones. */
  readonly provider?: Partial<IdentityProviderOptions>
  /** Members that replace those of the sound discovery document. */
  readonly discovery?: Readonly<Record<string, unknown>>
  /** The keys the provider publishes; its one P-256 key under `p1` when omitted. */
  readonly keys?: readonly KeySetEntry[]
  /** Claims that replace those of the sound id token; a claim overridden with `undefined` is left out. */
  readonly claims?: Readonly<Record<string, unknown>>
  /** Header members that replace those of the sound id token. */
  readonly header?: Readonly<Record<string, unknown>>
  /** The pair the id token is signed with; the provider's own when omitted. */
  readonly signer?: TestKeyPair
  /** Answers the token request in place of the sound answer, which it is handed the id token of. */
  readonly token?: (call: HttpCall, idToken: string) => HttpAnswer | Promise<HttpAnswer>
  /** `true` hands the bench's memory store to the relying party, which makes a flow single use. */
  readonly store?: boolean
  /** The clock everything reads; a fresh hand clock when omitted. */
  readonly clock?: HandClock
}

/** A sign-in that was begun, as a browser and the provider hold it. */
export interface Begun {
  /** The address the browser was sent to. */
  readonly url: URL
  /** The complete line that set the flow cookie. */
  readonly line: string
  /** The `cookie` header a browser sends the flow back in: the name and the value of its line. */
  readonly cookie: string
  /** The state the address carries. */
  readonly state: string
  /** The nonce the address carries. */
  readonly nonce: string
}

/** A relying party on a hand clock and a scripted provider. */
export interface ProviderBench {
  /** The clock the relying party and the store read. */
  readonly clock: HandClock
  /** The store, handed to the relying party only when the bench was built with `store: true`. */
  readonly store: MemoryStore
  /** The scripted provider: it serves the discovery document, the key set and the token endpoint. */
  readonly fetch: ScriptedFetch
  /** The relying party under test. */
  readonly provider: IdentityProvider
  /** Begins a sign-in and reads what the browser and the provider were told. */
  begin(returnTo?: string, context?: IdentityContext): Promise<Begun>
  /** Builds the callback request of a sign-in: `code=code-1`, the state and the issuer, each replaceable; `null` leaves a parameter out and a list repeats it. The provider then answers the token request with this sign-in's nonce. */
  answer(begun: Begun, query?: Readonly<Record<string, string | readonly string[] | null>>, cookie?: string | null): ServiceRequest
  /** The calls made to the token endpoint so far. */
  tokenCalls(): HttpCall[]
}

/** The issuer of the bench's provider. */
export const ISSUER = 'https://idp.example'

/** The client id the bench's relying party is registered under. */
export const CLIENT_ID = 'reports'

/** The redirect address of the bench's relying party. */
export const REDIRECT_URI = 'https://app.example/auth/callback'

/** A client secret that needs encoding in a form and in a Basic credential. */
export const CLIENT_SECRET = 'bench secret/+:%1'

/** The pair the bench's provider signs id tokens with, published under the key id `p1`. */
export const PROVIDER_KEY: TestKeyPair = ecPair('provider-bench')

/** The line that clears the flow cookie of a relying party built with the defaults. */
export const FLOW_CLEARED = '__Host-sign-in=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax'

/**
 * Builds a relying party over a scripted provider that publishes a sound discovery document and key set and answers every token request with a sound id token,
 * each of which a spec can bend.
 *
 * @param options - How the bench differs from the sound one.
 * @returns The relying party with its clock, its store and its scripted provider.
 *
 * @example Completing a sign-in whose id token carries another nonce
 * ```typescript
 * const bench = providerBench({ claims: { nonce: 'AAAAAAAAAAAAAAAAAAAAAA' } })
 * const begun = await bench.begin('/reports')
 * await failureOf(bench.provider.complete(bench.answer(begun), recordingContext()))
 * ```
 */
export function providerBench(options: ProviderBenchOptions = {}): ProviderBench {
  const clock = options.clock ?? handClock()
  const store = memoryStore(clock)
  const issuer = options.provider?.issuer ?? ISSUER
  const clientId = options.provider?.clientId ?? CLIENT_ID
  let nonce = ''
  const fetch = scriptedFetch([], (call) => {
    if (call.url.endsWith('/.well-known/openid-configuration')) {
      return jsonAnswer(200, discoveryDocument(issuer, options.discovery))
    }
    if (call.url.endsWith('/jwks')) {
      return jsonAnswer(200, keySet(options.keys ?? [{ kid: 'p1', pair: PROVIDER_KEY }]))
    }
    const idToken = signToken(
      { alg: 'ES256', kid: 'p1', typ: 'JWT', ...options.header },
      { iss: issuer, sub: 'u-1', aud: clientId, ...tokenTimes(clock.now()), nonce, ...options.claims },
      (options.signer ?? PROVIDER_KEY).privateKey
    )
    return options.token === undefined
      ? jsonAnswer(200, { access_token: 'access-1', token_type: 'Bearer', expires_in: 300, id_token: idToken })
      : options.token(call, idToken)
  })
  const provider = createIdentityProvider(
    {
      issuer,
      clientId,
      clientSecret: { reveal: () => CLIENT_SECRET },
      redirectUri: REDIRECT_URI,
      keys: ringOf('k1'),
      ...(options.store === true ? { store } : {}),
      ...options.provider,
    },
    { clock, http: fetch.http }
  )
  return {
    clock,
    store,
    fetch,
    provider,
    begin: async (returnTo?: string, context: IdentityContext = recordingContext()) => {
      const begun = await provider.begin(returnTo === undefined ? {} : { returnTo }, context)
      const url = createURL(begun.url)
      const line = begun.cookies[0] as string
      return {
        url,
        line,
        cookie: cookiePair(line),
        state: url.searchParams.get('state') as string,
        nonce: url.searchParams.get('nonce') as string,
      }
    },
    answer: (
      begun: Begun,
      query: Readonly<Record<string, string | readonly string[] | null>> = {},
      cookie: string | null = begun.cookie
    ) => {
      nonce = begun.nonce
      const parameters = createURLSearchParams()
      for (const [name, value] of entries({ code: 'code-1', state: begun.state, iss: issuer, ...query })) {
        for (const entry of value === null ? [] : typeof value === 'string' ? [value] : value) {
          parameters.append(name, entry)
        }
      }
      return requestFor('GET', `/auth/callback?${parameters.toString()}`, cookie === null ? {} : { cookie })
    },
    tokenCalls: () => fetch.calls.filter((call) => call.method === 'POST'),
  }
}

/**
 * Settles what a relying party did with a request into what a spec asserts on.
 *
 * @param pending - The pending `begin` or `complete`.
 * @returns `resolved`, or the status and the code of the failure with the `Set-Cookie` header it carries, `null` when it carries none.
 *
 * @example Asserting that a refusal clears nothing
 * ```typescript
 * await failureOf(bench.provider.complete(request, recordingContext())) // { status: 400, code: 'sign-in-state-mismatch', cookie: null }
 * ```
 */
export function failureOf(pending: Promise<unknown>): Promise<unknown> {
  return pending.then(
    () => 'resolved',
    (error: HttpError) => ({ status: error.status, code: error.code, cookie: error.headers?.['Set-Cookie'] ?? null })
  )
}
