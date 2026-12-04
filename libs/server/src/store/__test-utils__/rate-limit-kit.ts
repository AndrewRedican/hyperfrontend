import type { RecordingContext } from '../../identity/__test-utils__/requests'
import type { AnyStep } from '../../identity/__test-utils__/steps'
import type { ServiceClock } from '../../service/clock'
import type { ServiceRequest, Step } from '../../service/contract'
import type { KeyValueStore } from '../contract'
import type { RateLimitSubject } from '../rate-limit'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { recordingContext, requestFor } from '../../identity/__test-utils__/requests'
import { drive } from '../../identity/__test-utils__/steps'

/** A store that records every call it is given before it passes the call on. */
export interface WatchedStore {
  /** The store handed to the code under test. */
  readonly store: KeyValueStore
  /** Every call, in order: the member, the tenant and the key. */
  readonly calls: [member: string, tenant: string, key: string][]
  /** Every value a compare-and-set was asked to write, as text, in order. */
  readonly written: string[]
}

/** What one request through a rate limit came to. */
export interface Asked {
  /** The status of the response the kernel's boundary resolved with. */
  readonly status: number
  /** The `Retry-After` header of the response, or `undefined` for a response without one. */
  readonly retryAfter: string | undefined
  /** The context the request ran with, with every annotation and report. */
  readonly context: RecordingContext
}

/**
 * Counts a request against the caller its `x-caller` header names, under the tenant `acme`; a request without the header is left uncounted.
 *
 * @param request - The request under way.
 * @returns The subject, or `null` for a request that names no caller.
 *
 * @example A limit per caller in a spec
 * ```typescript
 * rateLimit({ name: 'runs.write', store, limit: 600, perMs: 60000, subject: byCaller }, { now: clock.now })
 * ```
 */
export function byCaller(request: ServiceRequest): RateLimitSubject | null {
  const caller = request.headers['x-caller']
  return typeof caller === 'string' ? { tenant: 'acme', key: caller } : null
}

/**
 * Sends one request through a rate limit behind the boundary the listener puts around a pipeline, so a refusal arrives rendered and annotated as in a running service.
 *
 * @param step - The rate limit.
 * @param caller - What the `x-caller` header says; no header at all for `null`. `alice` when omitted.
 * @param context - The context to run with; a fresh recording one when omitted.
 * @param reached - Called when the request gets past the limit, before the bare 200 is answered.
 * @returns The status, the `Retry-After` header and the context.
 *
 * @example A request the limit refuses
 * ```typescript
 * const { status, retryAfter, context } = await ask(step)
 * // 429, '1', and context.annotations holds ['limit', 'runs.write']
 * ```
 */
export async function ask(
  step: Step,
  caller: string | null = 'alice',
  context: RecordingContext = recordingContext(),
  reached: () => void = () => undefined
): Promise<Asked> {
  const { response } = await drive(
    [step as AnyStep],
    requestFor('GET', '/runs', caller === null ? {} : { 'x-caller': caller }),
    () => {
      reached()
      return { status: 200, headers: {}, body: null }
    },
    context
  )
  return { status: response.status, retryAfter: response.headers['Retry-After'], context }
}

/**
 * Wraps a store so that a spec can count the calls a helper made and read the keys and values it used.
 *
 * @param inner - The store that answers.
 * @returns The wrapped store with its records.
 *
 * @example Counting the operations of 200 requests
 * ```typescript
 * const watched = watchedStore(memoryKeyValueStore({}, { now: clock.now }))
 * // after the requests: watched.calls.length is 400
 * ```
 */
export function watchedStore(inner: KeyValueStore): WatchedStore {
  const calls: WatchedStore['calls'] = []
  const written: string[] = []
  return {
    calls,
    written,
    store: {
      ...inner,
      get: (tenant, key) => {
        calls.push(['get', tenant, key])
        return inner.get(tenant, key)
      },
      compareAndSet: (tenant, key, expected, next, options) => {
        calls.push(['compareAndSet', tenant, key])
        written.push(next === null ? '' : Buffer.from(next).toString('latin1'))
        return inner.compareAndSet(tenant, key, expected, next, options)
      },
    },
  }
}

/**
 * Wraps a store so that each read and each compare-and-set takes time on a clock a spec moves: a store with a round trip.
 * The call reaches the inner store when its delay has passed, so calls are answered in the order they were made.
 *
 * @param inner - The store that answers.
 * @param clock - The clock the round trip is counted on.
 * @param ms - How long one call takes, in milliseconds.
 * @returns A store that answers as the inner one does, one delay later.
 *
 * @example A store five milliseconds away
 * ```typescript
 * const store = slowStore(memoryKeyValueStore({}, { now: clock.now }), clock, 5)
 * const asked = ask(rateLimit({ name: 'runs.write', store, limit: 600, perMs: 60000, subject: byCaller }, { now: clock.now }))
 * await clock.run(10) // one read and one compare-and-set
 * ```
 */
export function slowStore(inner: KeyValueStore, clock: ServiceClock, ms: number): KeyValueStore {
  const later = <Result>(call: () => Promise<Result>): Promise<Result> =>
    createPromise<void>((resolve) => void clock.setTimeout(resolve, ms)).then(call)
  return {
    ...inner,
    get: (tenant, key) => later(() => inner.get(tenant, key)),
    compareAndSet: (tenant, key, expected, next, options) => later(() => inner.compareAndSet(tenant, key, expected, next, options)),
  }
}
