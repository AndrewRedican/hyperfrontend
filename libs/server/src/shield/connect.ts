import type { ServiceClock } from '../service/clock'
import type { ServiceEvent } from '../service/events'
import type { ExclusionCause, ExclusionIndex } from './exclusions'
import type { ExclusionReason } from './reasons'
import type { OffenceReport, Shield } from './shield'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { systemClock } from '../service/clock'
import { emitEvent, errorName } from '../service/events'
import { checkOptions, integerProblems } from '../service/option-checks'
import { compileExclusions, readSnapshot } from './exclusions'
import { defineReasons } from './reasons'
import { createLocalExclusions } from './shield'

/** The headers of an answer, as much of them as the connection reads. */
export interface ShieldAnswerHeaders {
  /**
   * Reads one header.
   *
   * @param name - The header's name, in any case.
   * @returns Its value, or `null` when the answer has none.
   */
  get(name: string): string | null
}

/** An answer of the central shield, as much of it as the connection reads. */
export interface ShieldAnswer {
  /** The status code. */
  readonly status: number
  /** The headers. */
  readonly headers: ShieldAnswerHeaders
  /** Reads the body as text. */
  text(): Promise<string>
}

/** A call to the central shield. */
export interface ShieldCall {
  /** `GET` or `POST`. */
  readonly method: 'GET' | 'POST'
  /** The headers, by lowercase name. */
  readonly headers: Readonly<Record<string, string>>
  /** The body, for a `POST`. */
  readonly body?: string
  /** Aborts the call at its deadline or when the connection closes. */
  readonly signal: AbortSignal
}

/** How a service reaches its central shield. */
export interface ShieldConnectionOptions {
  /** The shield's origin, `http://shield.railway.internal:8080`: an `http` or `https` URL with no path. */
  readonly origin: string
  /** The service's own key, sent as `X-Api-Key`. */
  readonly key: string
  /** The name the service reports offences under: 1 to 64 letters, digits and `-`. */
  readonly service: string
  /** Reasons of the service's own, beside the kernel's; none when omitted. */
  readonly reasons?: readonly ExclusionReason[]
  /** How often the list is asked for, in milliseconds: an integer from 1000 to 3600000; 30000 when omitted. */
  readonly refreshMs?: number
  /** How long an exclusion this process decides itself is held before the central list takes over, in milliseconds: an integer from 1000 to 86400000; 600000 when omitted. */
  readonly holdMs?: number
}

/** Injectable boundaries of a connection. */
export interface ShieldConnectionDeps {
  /** Sends a call; the global `fetch` when omitted. */
  readonly fetch?: (url: string, call: ShieldCall) => Promise<ShieldAnswer>
  /** The clock of the polling, the batching and the deadlines; the system clock when omitted. It must give Unix time in milliseconds. */
  readonly clock?: ServiceClock
  /** Where the connection's faults go: the runner's `report`, so they are logged as the service's other failures. Dropped when omitted. */
  readonly report?: (event: ServiceEvent) => void
}

// note: The names of the options.
const OPTIONS: readonly string[] = freeze(['origin', 'key', 'service', 'reasons', 'refreshMs', 'holdMs'])

// note: A service's name in evidence.
const SERVICE_NAME = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/

// note: How long one call may take, in milliseconds.
const CALL_TIMEOUT_MS = 10000

// note: How long an offence waits for others to share its call, in milliseconds.
const BATCH_WAIT_MS = 1000

// note: The most offences one call carries, and the most held unsent; past that an offence is still held locally but not sent.
const BATCH_SIZE = 100
const MOST_PENDING = 1000

/** One offence as the central shield takes it. */
interface PendingOffence {
  /** The client's address. */
  readonly address: string
  /** The reason found, with its evidence. */
  readonly cause: ExclusionCause
}

/**
 * Tells whether text is an origin: an `http` or `https` URL that names no path, query or fragment and does not end in a slash.
 *
 * @param text - The origin as the options give it.
 * @returns `true` for an origin.
 */
function isOrigin(text: string): boolean {
  try {
    const url = createURL(text)
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === text
  } catch {
    return false
  }
}

/** An offence the central shield took, and when it answered. */
interface Delivery {
  /** The client's address. */
  readonly address: string
  /** When the shield answered, on the connection's clock. */
  readonly at: number
}

/**
 * Lists what is wrong with a connection's options.
 *
 * @param given - The options as given.
 * @returns One line per problem.
 */
function optionProblems(given: Readonly<Record<string, unknown>>): string[] {
  const origin = given['origin']
  return [
    ...(typeof origin === 'string' && isOrigin(origin)
      ? []
      : ['"origin" must be an http or https URL with no path, query or trailing slash.']),
    ...(typeof given['key'] === 'string' && given['key'].length >= 32 && given['key'].length <= 256
      ? []
      : ['"key" must be 32 to 256 characters.']),
    ...(typeof given['service'] === 'string' && SERVICE_NAME.test(given['service'])
      ? []
      : ['"service" must be 1 to 64 letters, digits and "-".']),
    ...(given['refreshMs'] === undefined ? [] : integerProblems('refreshMs', given['refreshMs'], 1000, 3600000)),
    ...(given['holdMs'] === undefined ? [] : integerProblems('holdMs', given['holdMs'], 1000, 86400000)),
  ]
}

/**
 * Reads the body of a list.
 *
 * @param text - The body as text.
 * @returns The exclusions, or `null` when the body is no JSON or no snapshot.
 */
function readBody(text: string): ReturnType<typeof readSnapshot> {
  try {
    return readSnapshot(parse(text))
  } catch {
    return null
  }
}

/**
 * Connects a service to its central shield. The service asks for the list every `refreshMs` with its ETag and keeps the last list it read
 * while the shield cannot be reached, so the shield being down never takes the service down. An offence its steps report is excluded here at
 * once, by the policy but for at most `holdMs`, and sent to the shield within a second, batched. Once the shield has taken it, the next list
 * carries the shield's decision, and the process lets go of its own hold: what the shield allowed or lifted is not held here any longer. A fault is reported once per run of failures: `shield-unreachable`, `shield-refused` with the status as the cause, or
 * `shield-malformed`.
 *
 * @param options - The origin, the key, the service's name and the timings.
 * @param deps - The transport, the clock and the report sink.
 * @returns The shield, which asks for the list at once.
 * @throws {TypeError} `Invalid connectShield options:` and one line per problem.
 *
 * @example Connecting a service to the shield on its platform's private network
 * ```typescript
 * const shield = connectShield(
 *   { origin: 'http://shield.railway.internal:8080', key: values.shield.SHIELD_KEY.reveal(), service: 'statistics' },
 *   { report: context.report }
 * )
 * // steps: [health(), readiness(), excludedClients(shield), ..., router({...}), tripwire(shield)]
 * ```
 */
export function connectShield(options: ShieldConnectionOptions, deps?: ShieldConnectionDeps): Shield {
  checkOptions('connectShield', options, OPTIONS, optionProblems)
  const catalog = defineReasons(options.reasons)
  const clock = deps?.clock ?? systemClock
  const send = deps?.fetch ?? ((url: string, call: ShieldCall) => fetch(url, call))
  const local = createLocalExclusions({
    service: options.service,
    catalog,
    now: () => clock.now(),
    holdMs: options.holdMs ?? 600000,
    kin: () => false,
  })
  let remote: ExclusionIndex = compileExclusions([])
  let etag: string | null = null
  let failing = false
  let closed = false
  let refreshTimer: unknown = null
  let batchTimer: unknown = null
  let pending: PendingOffence[] = []
  // how: each address whose offence the shield took, with when it answered: a list asked for later carries the shield's decision on it
  let delivered: Delivery[] = []
  const inFlight = createSet<Promise<void>>()

  const fault = (code: string, error: unknown, cause?: string): void => {
    if (!failing) {
      failing = true
      emitEvent(deps?.report, {
        type: 'failure',
        code,
        name: errorName(error),
        method: null,
        route: null,
        path: null,
        ...(cause === undefined ? {} : { cause }),
      })
    }
  }

  const call = async (method: 'GET' | 'POST', path: string, headers: Record<string, string>, body?: string): Promise<ShieldAnswer> => {
    const controller = new AbortController()
    const timer = clock.setTimeout(() => controller.abort(), CALL_TIMEOUT_MS)
    try {
      return await send(`${options.origin}${path}`, {
        method,
        headers: { 'x-api-key': options.key, ...headers },
        ...(body === undefined ? {} : { body }),
        signal: controller.signal,
      })
    } finally {
      clock.clearTimeout(timer)
    }
  }

  const track = (work: Promise<void>): void => {
    inFlight.add(work)
    void work.finally(() => inFlight.delete(work))
  }

  // why: once a list asked for after the shield took an offence has arrived, the shield has decided, whether it excluded, allowed or lifted, so the process lets go of its own hold
  const settle = (askedAt: number): void => {
    delivered.filter((delivery) => delivery.at < askedAt).forEach((delivery) => local.release(delivery.address))
    delivered = delivered.filter((delivery) => delivery.at >= askedAt)
    failing = false
  }

  const refresh = async (): Promise<void> => {
    const askedAt = clock.now()
    try {
      const answer = await call('GET', '/v1/exclusions', {
        accept: 'application/json',
        ...(etag === null ? {} : { 'if-none-match': etag }),
      })
      if (answer.status === 304) {
        settle(askedAt)
        return
      }
      if (answer.status !== 200) {
        fault('shield-refused', createError(`shield answered ${answer.status}`), `status-${answer.status}`)
        return
      }
      const exclusions = readBody(await answer.text())
      if (exclusions === null) {
        fault('shield-malformed', createError('shield answered no snapshot'))
        return
      }
      remote = compileExclusions(exclusions)
      etag = answer.headers.get('etag')
      settle(askedAt)
    } catch (error) {
      fault('shield-unreachable', error)
    }
  }

  const scheduleRefresh = (): void => {
    if (closed) {
      return
    }
    refreshTimer = clock.setTimeout(() => {
      refreshTimer = null
      const work = refresh().then(scheduleRefresh)
      track(work)
    }, options.refreshMs ?? 30000)
  }

  const flush = async (): Promise<void> => {
    while (pending.length > 0) {
      const batch = pending.slice(0, BATCH_SIZE)
      pending = pending.slice(BATCH_SIZE)
      const body = stringify({
        offences: batch.map(({ address, cause }) => ({ address, code: cause.code, at: cause.at, evidence: cause.evidence })),
      })
      try {
        const answer = await call('POST', '/v1/offences', { 'content-type': 'application/json' }, body)
        if (answer.status >= 300) {
          fault('shield-refused', createError(`shield answered ${answer.status}`), `status-${answer.status}`)
        } else {
          const at = clock.now()
          delivered = [...delivered, ...batch.map(({ address }) => ({ address, at }))]
        }
      } catch (error) {
        fault('shield-unreachable', error)
      }
    }
  }

  track(refresh().then(scheduleRefresh))

  return freeze({
    service: options.service,
    catalog,
    find: (address: string) => local.find(address) ?? remote.find(address, clock.now()),
    report: (offence: OffenceReport): void => {
      const cause = local.add(offence)
      if (cause === null || closed || pending.length >= MOST_PENDING) {
        return
      }
      pending.push({ address: offence.address, cause })
      if (batchTimer === null) {
        batchTimer = clock.setTimeout(() => {
          batchTimer = null
          track(flush())
        }, BATCH_WAIT_MS)
      }
    },
    close: async (): Promise<void> => {
      if (closed) {
        return
      }
      closed = true
      for (const timer of [refreshTimer, batchTimer]) {
        if (timer !== null) {
          clock.clearTimeout(timer)
        }
      }
      await promiseAll([...inFlight])
      await flush()
    },
  })
}
