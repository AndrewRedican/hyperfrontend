import type { ServiceClock } from '../service/clock'
import type { HttpError } from '../service/http-error'
import type { HttpFetch, IdentityContext, RemoteDocumentOptions } from './types'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { NEGATIVE_INFINITY } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { entries, freeze, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { httpError } from '../service/http-error'
import { integerProblems, isIntegerBetween, unknownOptionProblems } from '../service/option-checks'
import { readJsonObject } from './encoding'

/** How a document is cached, with every number present. */
export type ResolvedDocumentOptions = Required<RemoteDocumentOptions>

/** What a cache of one remote document is built from. */
export interface RemoteDocumentSource<Document> {
  /** Where the document is fetched: an `https` URL, or `http` on a loopback host. */
  readonly url: string
  /** The code a failed fetch is reported under: `jwks-fetch-failed` or `discovery-failed`. */
  readonly failureCode: string
  /** Turns the JSON object of a 200 answer into the document the cache holds, or `null` to refuse it. It may take time: a key set imports its keys here. */
  readonly accept: (body: Record<string, unknown>) => Document | null | Promise<Document | null>
  /** The five numbers of the cache. */
  readonly options: ResolvedDocumentOptions
  /** How the document is fetched. */
  readonly http: HttpFetch
  /** The clock ages and cooldowns are counted on. */
  readonly clock: ServiceClock
}

/** One document of a provider, fetched when needed and kept while it is good. */
export interface RemoteDocument<Document> {
  /** The document. A request that has a usable one never waits; one that has none waits for the fetch in flight or starts one, and rejects with 503 `identity-unavailable` when there is nothing to wait for or the fetch fails. */
  get(context: IdentityContext): Promise<Document>
  /** Fetches again because the document just read lacked something, then reads once more: it waits for the fetch in flight, or starts one when the cooldown has passed, and resolves with whatever document is then current. */
  refetch(context: IdentityContext): Promise<Document>
}

/** A document and the moment the fetch that brought it was accepted. */
interface Held<Document> {
  /** The document as the acceptor returned it. */
  readonly value: Document
  /** The clock's reading when it was accepted. */
  readonly at: number
}

// note: The defaults of the cache, which a service is not expected to touch.
const DEFAULTS: ResolvedDocumentOptions = /*#__PURE__*/ freeze({
  cooldownMs: 30000,
  refreshMs: 600000,
  maxStaleMs: 86400000,
  timeoutMs: 5000,
  maxBytes: 262144,
})

// note: The five numbers a cache's options may name.
const NUMBERS: readonly string[] = /*#__PURE__*/ freeze(['cooldownMs', 'refreshMs', 'maxStaleMs', 'timeoutMs', 'maxBytes'])

// note: The fixed bounds of the cache's numbers; the lower bounds of `refreshMs` and `maxStaleMs` are the option before each.
const SHORTEST_COOLDOWN = 1000
const LONGEST_COOLDOWN = 3600000
const LONGEST_REFRESH = 86400000
const LONGEST_STALE = 604800000

// note: What a fetch that brought no document is reported with. Fixed text: it holds nothing of the address or of the answer.
const NOT_ACCEPTED = 'identity: a document was not answered with 200 and a JSON object, or was refused'

/**
 * Builds the failure of a request that cannot be given a document.
 *
 * @returns 503 `identity-unavailable`.
 */
function unavailable(): HttpError {
  return httpError(503, 'identity-unavailable')
}

/**
 * Fills in the default of every number of a document cache that was left out. A number set to `undefined` counts as left out.
 *
 * @param options - The options as given, already checked by {@link documentOptionProblems}; none when omitted.
 * @returns The five numbers, frozen.
 *
 * @example Reading the defaults
 * ```typescript
 * resolveDocumentOptions(undefined) // { cooldownMs: 30000, refreshMs: 600000, maxStaleMs: 86400000, timeoutMs: 5000, maxBytes: 262144 }
 * resolveDocumentOptions({ cooldownMs: 1000 }).cooldownMs // 1000
 * resolveDocumentOptions({ cooldownMs: undefined }).cooldownMs // 30000
 * ```
 */
export function resolveDocumentOptions(options: RemoteDocumentOptions | undefined): ResolvedDocumentOptions {
  // why: a member spread as `undefined` would replace its default, where every other option set to `undefined` is taken as left out
  return freeze({ ...DEFAULTS, ...fromEntries(entries(options ?? {}).filter(([, value]) => value !== undefined)) })
}

/**
 * Lists what is wrong with the options of a document cache: each number an integer within its bounds, a refresh no shorter than the cooldown,
 * and a stale limit no shorter than the refresh. A number that was left out takes its default before the three are compared.
 * A member that is none of the five numbers is a problem too, whatever it is set to.
 *
 * @param option - The option the cache's options were given under, such as `keySets` or `documents`.
 * @param value - What the option was given as; `undefined` is no problem.
 * @returns One line per problem, in the order cooldown, refresh, stale limit, timeout, size, then one per member that is no option.
 *
 * @example Refusing a refresh shorter than the cooldown
 * ```typescript
 * documentOptionProblems('keySets', { cooldownMs: 60000, refreshMs: 30000 })
 * // ['"keySets.refreshMs" must be an integer between "keySets.cooldownMs" and 86400000.']
 * documentOptionProblems('keySets', { coolDownMs: 1000 }) // ['"keySets.coolDownMs" is not an option.']
 * documentOptionProblems('keySets', undefined) // []
 * ```
 */
export function documentOptionProblems(option: string, value: unknown): string[] {
  if (value === undefined) {
    return []
  }
  if (typeof value !== 'object' || value === null) {
    return [`"${option}" must be an object.`]
  }
  const { cooldownMs, refreshMs, maxStaleMs, timeoutMs, maxBytes } = resolveDocumentOptions(value)
  // why: a bound that is itself refused is replaced by its own lowest value, so one mistake is one line
  const cooldown = isIntegerBetween(cooldownMs, SHORTEST_COOLDOWN, LONGEST_COOLDOWN) ? cooldownMs : SHORTEST_COOLDOWN
  const refresh = isIntegerBetween(refreshMs, cooldown, LONGEST_REFRESH) ? refreshMs : cooldown
  return [
    ...integerProblems(`${option}.cooldownMs`, cooldownMs, SHORTEST_COOLDOWN, LONGEST_COOLDOWN),
    ...(isIntegerBetween(refreshMs, cooldown, LONGEST_REFRESH)
      ? []
      : [`"${option}.refreshMs" must be an integer between "${option}.cooldownMs" and ${LONGEST_REFRESH}.`]),
    ...(isIntegerBetween(maxStaleMs, refresh, LONGEST_STALE)
      ? []
      : [`"${option}.maxStaleMs" must be an integer between "${option}.refreshMs" and ${LONGEST_STALE}.`]),
    ...integerProblems(`${option}.timeoutMs`, timeoutMs, 100, 30000),
    ...integerProblems(`${option}.maxBytes`, maxBytes, 1024, 1048576),
    ...unknownOptionProblems(value as Record<string, unknown>, NUMBERS, option),
  ]
}

/**
 * Waits for a fetch on behalf of one request, and stops waiting when that request's own signal aborts. The fetch goes on for the others.
 *
 * @param attempt - The fetch in flight, which resolves with whether it brought a document.
 * @param signal - The signal of the request that waits.
 * @returns Whether the fetch brought a document; it rejects with 503 `identity-unavailable` when the signal aborts first.
 */
function waited(attempt: Promise<boolean>, signal: AbortSignal): Promise<boolean> {
  return createPromise<boolean>((resolve, reject) => {
    const onAbort = (): void => reject(unavailable())
    if (signal.aborted) {
      return onAbort()
    }
    signal.addEventListener('abort', onAbort)
    void attempt.then((done) => {
      signal.removeEventListener('abort', onAbort)
      resolve(done)
    })
  })
}

/**
 * Builds the cache of one JSON document a provider serves: a key set, or the discovery document. Nothing is fetched until the first use.
 * A document younger than `refreshMs` is used. One older than that and younger than `maxStaleMs` is used at once, and a fetch is started beside the request
 * when none is in flight and the cooldown has passed. With no document, or one past `maxStaleMs`, a request waits for the fetch in flight, or starts one
 * when the cooldown has passed, and is refused 503 otherwise. One fetch is in flight at a time and every request that waits, waits on the same one.
 * A fetch belongs to no request: it goes on when the request that started it has ended. A failed fetch is reported once, through the context of the request that started it,
 * and a context whose `report` throws changes nothing: the fetch has failed all the same, and no rejection is left without a handler.
 * A document's age counts from the moment its fetch was accepted, the cooldown between the starts of two attempts, and a clock that was set back counts as past every bound.
 *
 * @param source - The address, the acceptor, the numbers, the HTTP function and the clock.
 * @returns The cache.
 *
 * @example Caching a provider's key set
 * ```typescript
 * const keys = remoteDocument({
 *   url: 'https://issuer.example/jwks',
 *   failureCode: 'jwks-fetch-failed',
 *   accept: (body) => (Array.isArray(body['keys']) ? body['keys'] : null),
 *   options: resolveDocumentOptions(undefined),
 *   http: createHttpFetch({ clock }),
 *   clock,
 * })
 * await keys.get(context) // fetches once; the next ten minutes are answered from memory
 * await keys.refetch(context) // for a kid the set did not hold: at most one fetch per cooldown
 * ```
 */
export function remoteDocument<Document>(source: RemoteDocumentSource<Document>): RemoteDocument<Document> {
  const { clock, options } = source
  let held: Held<Document> | null = null
  let inFlight: Promise<boolean> | null = null
  let startedAt = NEGATIVE_INFINITY
  const refuse = (): never => {
    throw createError(NOT_ACCEPTED)
  }
  const fetched = (): Promise<Document> =>
    // why: the call runs inside a promise so that an injected function that throws arrives as a rejection
    createPromise<Awaited<ReturnType<HttpFetch>>>((resolve) =>
      resolve(
        source.http({
          url: source.url,
          method: 'GET',
          headers: { Accept: 'application/json' },
          body: null,
          maxBytes: options.maxBytes,
          timeoutMs: options.timeoutMs,
          signal: null,
        })
      )
    )
      .then((answer) => source.accept((answer.status === 200 ? readJsonObject(answer.body) : null) ?? refuse()))
      .then((document) => document ?? refuse())
  const cooledDown = (now: number): boolean => now - startedAt >= options.cooldownMs || now < startedAt
  const start = (context: IdentityContext): Promise<boolean> => {
    startedAt = clock.now()
    const attempt = fetched().then(
      (value) => {
        inFlight = null
        held = { value, at: clock.now() }
        return true
      },
      (error: unknown) => {
        inFlight = null
        try {
          context.report(source.failureCode, error)
        } catch {
          // why: a fetch may have nobody waiting for it, and a sink that throws must not become a rejection nobody handles
        }
        return false
      }
    )
    inFlight = attempt
    return attempt
  }
  const pending = (context: IdentityContext): Promise<boolean> | null => inFlight ?? (cooledDown(clock.now()) ? start(context) : null)
  const get = async (context: IdentityContext): Promise<Document> => {
    const age = held === null ? -1 : clock.now() - held.at
    if (held !== null && age >= 0 && age < options.maxStaleMs) {
      if (age >= options.refreshMs) {
        pending(context)
      }
      return held.value
    }
    const attempt = pending(context)
    if (attempt === null || !(await waited(attempt, context.signal))) {
      throw unavailable()
    }
    return (held as unknown as Held<Document>).value
  }
  return freeze({
    get,
    refetch: async (context: IdentityContext) => {
      const attempt = pending(context)
      if (attempt !== null) {
        await waited(attempt, context.signal)
      }
      return get(context)
    },
  })
}
