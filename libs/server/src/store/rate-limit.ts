import type { NoContext, ServiceRequest, ServiceResponse, Step, StepContext } from '../service/contract'
import type { KeyValueEntry, KeyValueStore } from './contract'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { ceil, floor, max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { httpError } from '../service/http-error'
import { checkOptions, integerProblems, isIntegerBetween } from '../service/option-checks'
import { bytesText, storeProblem, textBytes } from './helper-support'
import { integerOptionProblem, LONGEST_LIFETIME_MS, routeNameProblem, sha256Hex, tenantProblem } from './rules'
import { isStoreError } from './store-error'

// note: The names of the options, which are all an options object may hold.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['name', 'store', 'limit', 'perMs', 'burst', 'subject', 'whenUnavailable'])

/** Who a request is counted against. */
export interface RateLimitSubject {
  /** The tenant the bucket is kept under. A limit ahead of identity uses the service's own constant. */
  readonly tenant: string
  /** What is limited: a client address, the key of an identity, the key of a credential. 1 to 1024 characters; it is hashed, never stored. */
  readonly key: string
}

/** What a rate limit counts, against whom, and where it keeps its buckets. */
export interface RateLimitOptions<Needs extends object = NoContext> {
  /** Names the limit in its keys and in the event of a refused request. The rule of a route's name: `^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$`. */
  readonly name: string
  /** Where the buckets are kept. A limit is per store: two processes that each hold a memory store each admit `limit`. */
  readonly store: KeyValueStore
  /** How many requests one subject may make per `perMs`: an integer from 1 to 1000000. */
  readonly limit: number
  /** The period `limit` is counted over, in milliseconds: an integer from 1 to 86400000. */
  readonly perMs: number
  /** How many requests one subject may make at once after a pause: an integer from 1 to 1000000; `limit` when omitted. */
  readonly burst?: number
  /**
   * Says who the request is counted against, or `null` to leave it uncounted. The address is the service's to cut: count an IPv4 address as it is and an IPv6 address by its first 64 bits,
   * since a whole IPv6 address is free to an attacker, so a limit keyed by one limits nothing and fills the store. The socket sometimes reports no address, and an empty key is refused.
   */
  readonly subject: (request: ServiceRequest, context: StepContext<Needs>) => RateLimitSubject | null
  /**
   * What a store that cannot be reached does to the request: `refuse` answers 503, `allow` lets it through. `refuse` when omitted.
   * A store that rejects with `store-full` answers 503 under either: a client can fill a bounded store, so a full one is never a reason to stop counting.
   */
  readonly whenUnavailable?: 'refuse' | 'allow'
}

/** Injectable boundaries of a rate limit, defaulted for production. */
export interface RateLimitDeps {
  /** Wall time in milliseconds, for the bucket's arithmetic. Defaults to `Date.now`. */
  readonly now?: () => number
}

/** The numbers of a bucket, checked. */
interface BucketPlan {
  /** The most tokens the bucket holds. */
  readonly capacity: number
  /** How many tokens the bucket gains per `perMs`. */
  readonly limit: number
  /** The period the gain is counted over, in milliseconds. */
  readonly perMs: number
  /** How long an entry lives: the time an empty bucket takes to fill, so an entry that expired and a full bucket are the same thing. */
  readonly ttlMs: number
}

/** A bucket as it stands at one instant. */
interface BucketReading {
  /** The tokens it holds. */
  readonly tokens: number
  /** How long until it holds one token, in milliseconds; meaningful only while it holds less than one. */
  readonly shortMs: number
  /** The time a count made at that instant is written with: the instant, or the stored time when that is later. */
  readonly countedAt: number
}

/** How a store failed a request: `outage` for one that could not be reached, `full` for one that is at its bound. */
type Failed = 'outage' | 'full'

/** What a request that asked for a turn is told: its turn has come, or why it gets none. */
type Passed = 'turn' | Failed | 'left' | 'crowded'

/** Hands a waiting request its turn, or the verdict it shares with the request the store failed. */
type Waiter = (passed: 'turn' | Failed) => void

// note: How many requests of one subject may be deciding or waiting in this process; one more is refused at once.
const MOST_IN_LINE = 1024

// note: How many times one request writes against requests of other processes before it is refused.
const MOST_WRITES = 32

// note: What a request refused without a reading of its bucket is told to wait, in milliseconds.
const CROWDED_RETRY_MS = 1000

// note: The characters a count of tokens is written in: digits, a point, and the exponent of a fraction below a millionth.
const TOKENS_TEXT = /^[0-9.e-]{1,32}$/

// note: The time of a count, in whole milliseconds.
const AT_TEXT = /^[0-9]{1,16}$/

/**
 * Reads a bucket at an instant.
 *
 * @param entry - What the store holds under the bucket's key, or `null` for no entry.
 * @param plan - The numbers of the bucket.
 * @param at - The instant, in whole milliseconds.
 * @returns The tokens the bucket holds then, how long from then until it holds one, and the time a count made then is written with.
 * No entry, and a value of another shape, is a full bucket; an instant before the stored time refills nothing and keeps the stored time.
 */
function bucketAt(entry: KeyValueEntry | null, plan: BucketPlan, at: number): BucketReading {
  // note: The stored state is the tokens as a decimal number, a space, and the time of that count as an integer.
  const [tokensText = '', atText = '', ...more] = entry === null ? [] : bytesText(entry.value).split(' ')
  const counted = TOKENS_TEXT.test(tokensText) ? Number(tokensText) : -1
  // why: a count that is no number compares false with everything, so the test is written to refuse it with the negative ones
  if (!(counted >= 0) || !AT_TEXT.test(atText) || more.length > 0) {
    return { tokens: plan.capacity, shortMs: 0, countedAt: at }
  }
  const storedAt = Number(atText)
  const elapsed = max(0, at - storedAt)
  return {
    // why: the product first and one division, so a whole number of tokens gained is a whole number and not a fraction short of it
    tokens: min(plan.capacity, counted + (elapsed * plan.limit) / plan.perMs),
    // why: counted from the stored state and not from the sum above, so a caller a whole second short of a token is told a whole second
    shortMs: ceil(((1 - counted) * plan.perMs) / plan.limit - elapsed),
    // why: a process whose clock is behind must not move the time back, or each read by one that is ahead would count the difference as time passed
    countedAt: max(at, storedAt),
  }
}

/**
 * Decides one request against its bucket, alone among the requests of this process: reads the bucket, and moves it by compare-and-set when it holds a token.
 * A lost comparison means another process admitted a request of the same subject, so the bucket is read again, 32 writes at most.
 *
 * @param store - Where the bucket is kept.
 * @param tenant - The tenant of the subject.
 * @param key - The key of the bucket.
 * @param plan - The numbers of the bucket.
 * @param now - Reads wall time in milliseconds.
 * @returns `null` for a request that spent a token, else how long the request is told to wait, in milliseconds. It rejects with whatever the store rejected with.
 */
async function decide(store: KeyValueStore, tenant: string, key: string, plan: BucketPlan, now: () => number): Promise<number | null> {
  for (let writes = 0; writes < MOST_WRITES; writes += 1) {
    const entry = await store.get(tenant, key)
    const { tokens, shortMs, countedAt } = bucketAt(entry, plan, floor(now()))
    if (tokens < 1) {
      return shortMs
    }
    const moved = textBytes(`${tokens - 1} ${countedAt}`)
    if ((await store.compareAndSet(tenant, key, entry === null ? null : entry.value, moved, { ttlMs: plan.ttlMs })) === true) {
      return null
    }
  }
  return CROWDED_RETRY_MS
}

/**
 * Computes how long an empty bucket takes to fill, which is how long its entry lives.
 *
 * @param capacity - The most tokens the bucket holds.
 * @param limit - How many tokens the bucket gains per `perMs`.
 * @param perMs - The period, in milliseconds.
 * @returns The time in whole milliseconds, rounded up.
 */
function fillMs(capacity: number, limit: number, perMs: number): number {
  // why: the product first, so the time a bucket takes to fill is exact for every whole number of milliseconds
  return ceil((capacity * perMs) / limit)
}

/**
 * Lists what is wrong with the options of a rate limit, in the order they are documented.
 *
 * @param given - The options as given, which no compiler need have seen.
 * @returns What each check answered; a `null` is an option inside its rule.
 */
function optionProblems(given: Record<string, unknown>): readonly (string | null)[] {
  const { name, store, limit, perMs, burst, subject, whenUnavailable } = given
  const capacity = burst ?? limit
  const sound = isIntegerBetween(limit, 1, 1000000) && isIntegerBetween(perMs, 1, 86400000) && isIntegerBetween(capacity, 1, 1000000)
  return [
    routeNameProblem(name) === null
      ? null
      : '"name" must be 1 to 64 characters of letters, digits, ".", "_", ":" or "-", starting with a letter or digit.',
    storeProblem(store, ['get', 'compareAndSet']),
    ...integerProblems('limit', limit, 1, 1000000),
    ...integerProblems('perMs', perMs, 1, 86400000),
    integerOptionProblem('burst', burst, 1, 1000000),
    typeof subject === 'function' ? null : '"subject" must be a function.',
    whenUnavailable === undefined || whenUnavailable === 'refuse' || whenUnavailable === 'allow'
      ? null
      : '"whenUnavailable" must be "refuse" or "allow".',
    // why: an entry lives as long as its bucket takes to fill, and a store keeps nothing longer than ten years
    sound && fillMs(capacity, limit, perMs) > LONGEST_LIFETIME_MS
      ? `A bucket of "burst" at "limit" per "perMs" must fill within ${LONGEST_LIFETIME_MS} milliseconds.`
      : null,
  ]
}

/**
 * Tells whether a value is a subject a request can be counted against.
 *
 * @param value - What the service's `subject` function returned, which the step has already found not to be `null`.
 * @returns `true` for an object with a tenant inside the rule of a tenant and a key of 1 to 1024 characters.
 */
function isSubject(value: unknown): value is RateLimitSubject {
  if (typeof value !== 'object') {
    return false
  }
  const { tenant, key } = value as Record<string, unknown>
  return tenantProblem(tenant) === null && typeof key === 'string' && key.length >= 1 && key.length <= 1024
}

/**
 * Builds a step that admits at most `limit` requests per `perMs` from one subject, with bursts up to `burst`: a token bucket kept as one entry
 * of a key-value store and moved by compare-and-set. The entry is `rate/<name>/<SHA-256 of the subject's key>`, so nothing of an address or an identity is stored,
 * and it lives as long as an empty bucket takes to fill, so an idle subject costs nothing.
 *
 * Requests of one subject take turns inside a process: each waits for those ahead of it and decides alone, so requests that arrive together never race each other
 * and none is refused while its bucket holds a token. What is left is a race between processes that share a store, which 32 writes bound. With 1024 requests of one subject
 * already deciding or waiting, one more is refused at once. A request whose signal aborts while it waits leaves the line, spends nothing and answers 503.
 * The turns make a slow store a queue: an adapter of a store with a round trip bounds its own calls, because a call that never settles holds its subject's turn.
 *
 * A refused request answers 429 `rate-limited` with `Retry-After`, annotated `limit=<name>`, and spends no token. A request that passes is not annotated and gets no header.
 *
 * A store that rejects with a status of 503, or with anything that is no store error, is an outage: it is reported as `rate-limit-store-failed`,
 * and the request, with every request then waiting on the same subject, answers 503 `rate-limit-unavailable`, or passes annotated `limit-skipped=<name>` under `whenUnavailable: 'allow'`.
 * A store that rejects with `store-full` is reported the same way and answers that 503 to each of them whatever `whenUnavailable` says, since a client can fill a bounded store.
 * A store error of status 500 is a fault of the service or of the file and is thrown on as it is, whatever `whenUnavailable` says.
 *
 * Processes that share a store share the bucket. A bucket's time never moves back: a process whose clock is behind another's refills nothing until its clock has passed the stored time,
 * so the difference between two clocks is counted as time passed at most once, never at each exchange between them.
 *
 * `health` and `readiness` go ahead of this step: behind it, a store outage answers 503 to the liveness probe.
 *
 * @param options - The limit's name, its store, its numbers and who a request is counted against.
 * @param deps - The clock of the bucket's arithmetic, which is `Date.now` when left out.
 * @returns The step. It throws a `TypeError`, which the listener answers 500, when `subject` returns anything but `null` or a tenant and a key inside their rules.
 * @throws {TypeError} `Invalid rateLimit options:` and one line per problem, a bucket that would take more than ten years to fill and a member that is no option among them.
 *
 * @example Ten requests a second per address, ahead of identity
 * ```typescript
 * import { health, startService } from '@hyperfrontend/server'
 * import { memoryKeyValueStore, rateLimit } from '@hyperfrontend/server/store'
 *
 * const perAddress = rateLimit({
 *   name: 'anonymous',
 *   store: memoryKeyValueStore(),
 *   limit: 600,
 *   perMs: 60000,
 *   burst: 20,
 *   subject: (_request, { client }) => ({ tenant: 'my-service', key: client.address === '' ? 'unknown' : client.address }),
 * })
 * const service = await startService({ port: 8080, steps: [health(), perAddress] })
 * // the 21st request of one address inside two seconds answers 429 with Retry-After: 1
 * ```
 *
 * @example A limit on one route that lets requests through while its store is down
 * ```typescript
 * import { guard, jsonResponse, route } from '@hyperfrontend/server'
 * import { memoryKeyValueStore, rateLimit } from '@hyperfrontend/server/store'
 *
 * const reads = rateLimit({
 *   name: 'runs.read',
 *   store: memoryKeyValueStore(),
 *   limit: 120,
 *   perMs: 60000,
 *   whenUnavailable: 'allow',
 *   subject: (request, { client }) => (request.method === 'GET' ? { tenant: 'my-service', key: client.address || 'unknown' } : null),
 * })
 * export const runs = route('GET', '/runs', guard(reads, () => jsonResponse(200, { runs: [] })))
 * ```
 */
export function rateLimit<Needs extends object = NoContext>(options: RateLimitOptions<Needs>, deps: RateLimitDeps = {}): Step<Needs> {
  checkOptions('rateLimit', options, OPTIONS, optionProblems)
  const { name, store, limit, perMs, burst = limit, subject: subjectOf, whenUnavailable = 'refuse' } = options
  const plan: BucketPlan = { capacity: burst, limit, perMs, ttlMs: fillMs(burst, limit, perMs) }
  const now = deps.now ?? dateNow
  // note: Per bucket, the requests of this process that wait behind the one deciding; a bucket nobody is deciding has no entry.
  const lines = createMap<string, Waiter[]>()

  const enter = (bucket: string, signal: AbortSignal): Passed | Promise<Passed> => {
    const line = lines.get(bucket)
    if (line === undefined) {
      lines.set(bucket, [])
      return 'turn'
    }
    if (line.length + 1 >= MOST_IN_LINE) {
      return 'crowded'
    }
    if (signal.aborted) {
      return 'left'
    }
    return createPromise<Passed>((resolve) => {
      const waiter: Waiter = (passed) => {
        // why: a request that was given its turn or its verdict waits no longer, so its signal has nothing left to take it out of
        signal.removeEventListener('abort', abandon)
        resolve(passed)
      }
      const abandon = (): void => {
        line.splice(line.indexOf(waiter), 1)
        resolve('left')
      }
      line.push(waiter)
      signal.addEventListener('abort', abandon, { once: true })
    })
  }
  const leave = (bucket: string, failed: Failed | null): void => {
    const line = lines.get(bucket) as Waiter[]
    if (failed !== null) {
      // why: each request waiting would meet the same failure one call at a time, so all of them are told at once and the line starts again with the next arrival
      lines.delete(bucket)
      line.splice(0).forEach((waiter) => waiter(failed))
      return
    }
    const following = line.shift()
    if (following === undefined) {
      lines.delete(bucket)
    } else {
      following('turn')
    }
  }
  const limited = (context: StepContext<Needs>, retryAfterMs: number): never => {
    context.annotate('limit', name)
    throw httpError(429, 'rate-limited', { 'Retry-After': String(max(1, ceil(retryAfterMs / 1000))) })
  }
  const unavailable = (): never => {
    throw httpError(503, 'rate-limit-unavailable', { 'Retry-After': '1' })
  }
  const uncounted = (failed: Failed, context: StepContext<Needs>, next: () => Promise<ServiceResponse>): Promise<ServiceResponse> => {
    // why: a client can fill a bounded store, so an option that forgives outages must not let a full store switch the limit off
    if (failed === 'full' || whenUnavailable !== 'allow') {
      return unavailable()
    }
    context.annotate('limit-skipped', name)
    return next()
  }

  return async (request, context, next) => {
    const subject: unknown = subjectOf(request, context)
    if (subject === null) {
      return next()
    }
    if (!isSubject(subject)) {
      throw createTypeError(
        'rateLimit: "subject" must return null, or a tenant of 1 to 128 characters from "!" to "~" and a key of 1 to 1024 characters.'
      )
    }
    const key = `rate/${name}/${sha256Hex(subject.key)}`
    // why: a tenant holds no space, so the tenant and the key joined by one name the same bucket only for the same pair
    const bucket = `${subject.tenant} ${key}`
    const passed = await enter(bucket, context.signal)
    if (passed === 'crowded') {
      return limited(context, CROWDED_RETRY_MS)
    }
    if (passed === 'left') {
      // why: the exchange is over, so this answer is seen by nobody: what matters is that a request not counted does not reach the handler
      return unavailable()
    }
    if (passed !== 'turn') {
      return uncounted(passed, context, next)
    }
    let failed: Failed | null = null
    let retryAfterMs: number | null = null
    try {
      retryAfterMs = await decide(store, subject.tenant, key, plan, now)
    } catch (error) {
      // why: a store error of status 500 is a fault of the service or of the file, and an option that forgives outages must not remove the limit for it in silence
      if (isStoreError(error) && error.status === 500) {
        throw error
      }
      failed = isStoreError(error) && error.code === 'store-full' ? 'full' : 'outage'
      context.report('rate-limit-store-failed', error)
    } finally {
      // why: the turn ends when the request is admitted, refused or failed, never later: the handler runs outside it
      leave(bucket, failed)
    }
    if (failed !== null) {
      return uncounted(failed, context, next)
    }
    return retryAfterMs === null ? next() : limited(context, retryAfterMs)
  }
}
