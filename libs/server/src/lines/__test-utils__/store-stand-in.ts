import type { HandClock } from '../../service/__test-utils__/hand-clock'
import type { ServiceEvent } from '../../service/events'
import type { LinesAnswer, LinesCall, LineSink, ShipLinesOptions } from '../ship'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { handClock } from '../../service/__test-utils__/hand-clock'
import { shipLines } from '../ship'

/** The origin the specs ship to. */
export const ORIGIN = 'http://logs.railway.internal:8080'

/** The key the specs ship with. */
export const KEY = 'k'.repeat(32)

/** One line of a body. */
interface CarriedLine {
  /** The text. */
  readonly line: string
}

/** The body of a call, as much of it as the specs read. */
interface CarriedBody {
  /** The lines it carries. */
  readonly lines: readonly CarriedLine[]
}

/** One call the stand-in received. */
export interface ReceivedCall {
  /** The URL called. */
  readonly url: string
  /** What was sent with it. */
  readonly call: LinesCall
}

/** What the stand-in answers one call with. */
export type Answering = (received: ReceivedCall) => Promise<LinesAnswer>

/** A shipper a spec drives, with the store it calls. */
export interface Shipping {
  /** The sink. */
  readonly sink: LineSink
  /** The clock it runs on. */
  readonly clock: HandClock
  /** Every call the store received, in order. */
  readonly calls: ReceivedCall[]
  /** What the shipper reported. */
  readonly events: ServiceEvent[]
  /**
   * Scripts the answers of the next calls; a call past them is answered 204.
   *
   * @param answers - What answers them, in order.
   */
  next(...answers: readonly Answering[]): void
  /**
   * Reads what each call carried.
   *
   * @returns The text of every line, call by call.
   */
  carried(): string[][]
}

/**
 * Builds an answer of one status.
 *
 * @param status - The status code.
 * @returns What answers a call with it.
 *
 * @example A store that is starting
 * ```typescript
 * shipping.next(answers(503))
 * ```
 */
export const answers =
  (status: number): Answering =>
  async () => ({ status })

/**
 * Answers as a store that cannot be reached.
 *
 * @returns Never: it rejects as `fetch` does.
 *
 * @example A store that is down for one call
 * ```typescript
 * shipping.next(unreachable)
 * ```
 */
export const unreachable: Answering = async () => {
  throw createTypeError('fetch failed')
}

/**
 * Takes a call and answers nothing, until the call is aborted.
 *
 * @param received - The call.
 * @returns A promise that rejects once the call's signal aborts.
 *
 * @example A store that hangs
 * ```typescript
 * shipping.next(silent)
 * ```
 */
export const silent: Answering = (received) =>
  createPromise((_resolve, reject) => {
    received.call.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })
  })

/**
 * Builds a shipper on a hand clock, over a store a spec scripts.
 *
 * @param options - Options that replace the origin, the key, the transport, the clock or the report.
 * @returns The shipper and what is around it.
 *
 * @example One line, shipped after its wait
 * ```typescript
 * const shipping = ship()
 * shipping.sink.write('started port=8080')
 * await shipping.clock.run(1000)
 * shipping.carried() // [['started port=8080']]
 * ```
 */
export function ship(options: Partial<ShipLinesOptions> = {}): Shipping {
  const clock = handClock()
  const calls: ReceivedCall[] = []
  const events: ServiceEvent[] = []
  const scripted: Answering[] = []
  const sink = shipLines({
    origin: ORIGIN,
    key: KEY,
    clock,
    report: (event) => void events.push(event),
    fetch: (url, call) => {
      const received = { url, call }
      calls.push(received)
      return (scripted.shift() ?? answers(204))(received)
    },
    ...options,
  })
  return {
    sink,
    clock,
    calls,
    events,
    next: (...given) => void scripted.push(...given),
    carried: () => calls.map(({ call }) => (parse(call.body) as CarriedBody).lines.map(({ line }) => line)),
  }
}
