import type { ServiceClock } from './clock'
import { createError, createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { defineProperties, freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { LONGEST_TIMER_MS } from './clock'
import { duration } from './events'
import { ENDED_CALL_MS, RUNNING_CALL_MS } from './schedule-options'

/** A call that answered in time. */
export interface Answered<Value> {
  /** The mark of a call that resolved. */
  readonly ok: true
  /** What the call resolved. */
  readonly value: Value
}

/** A call that rejected, threw or ran out of time. */
export interface Unanswered {
  /** The mark of a call that gave no value. */
  readonly ok: false
  /** What the call threw or rejected with, or an error named `TimeoutError` for a call that ran out of time. */
  readonly error: unknown
}

/** How a bounded call ended. It is tested with `ok === true` and `ok === false`. */
export type Settled<Value> = Answered<Value> | Unanswered

/** The calls a schedule makes to a memory and to a lease, each bounded on the clock. */
export interface CallBounds {
  /**
   * Starts one call and bounds the wait for it: 10 seconds while the schedule runs, 2 seconds once it has ended.
   * A throw, a rejection and a call that ran out of time all arrive as a failure, and an answer that arrives after that is dropped, a late rejection included.
   *
   * @param run - Makes the call, with a signal that aborts when the call runs out of time or is abandoned.
   * @param done - Called once with how the call ended, unless the call was abandoned first.
   * @returns A function that abandons the call: its timers are cleared, its signal aborts, and `done` is never called.
   */
  call<Value>(run: (signal: AbortSignal) => Value | Promise<Value>, done: (answer: Settled<Value>) => void): () => void
  /** Marks the schedule as ended: every call in flight is given 2 more seconds at most, and every later call 2 seconds. */
  end(): void
}

/** A record too far ahead to believe, and the reading of the clock at which this process first read it. */
export interface StandingRecord {
  /** The value that was read. */
  readonly value: number
  /** When that value was first read, on the injected clock. */
  readonly since: number
}

/** What a schedule makes of a record it read. */
export interface Belief {
  /** The start of the last completed turn as the schedule believes it, in wall milliseconds, or `null` for no record. */
  readonly record: number | null
  /** The record too far ahead that is standing, or `null` when the value read is none. */
  readonly standing: StandingRecord | null
  /** Whether the value read is a record too far ahead that this process has not read before, which is reported once. */
  readonly news: boolean
}

/**
 * Starts a wait of a fixed number of milliseconds, spent timer by timer: a wait longer than one timer holds is a chain of them.
 * The clock is never read to count it down, so a wall clock that is set neither shortens nor lengthens it.
 *
 * @param clock - The clock the timers are set on.
 * @param ms - How long to wait, in whole milliseconds; 0 is one timer of 0.
 * @param done - Called once, when the whole time has passed.
 * @returns A function that cuts the wait: the pending timer is cleared and `done` is never called. After the wait is over it does nothing.
 *
 * @example Waiting 58 days on timers of at most 24.8 days each
 * ```typescript
 * const cut = startWait(systemClock, 5000000000, () => runTheTurn())
 * // sets a timer of 2147483647, then another, then one of 705032706
 * cut() // the turn never runs
 * ```
 */
export function startWait(clock: ServiceClock, ms: number, done: () => void): () => void {
  let left = ms
  let timer: unknown
  const link = (): void => {
    const span = min(left, LONGEST_TIMER_MS)
    left -= span
    timer = clock.setTimeout(left === 0 ? done : link, span)
  }
  link()
  return () => clock.clearTimeout(timer)
}

/**
 * Builds the error a call that ran out of time counts as rejected with.
 *
 * @returns An error named `TimeoutError`, whose message is fixed.
 */
function timeoutError(): Error {
  return defineProperties(createError('schedule-call-timed-out'), { name: { value: 'TimeoutError' } })
}

/**
 * Builds the bounds of a schedule's calls to its memory and to its lease. Every call is made inside a promise, so a throw and a rejection
 * arrive the same way and both always have a handler: a call that settles late, or after it was abandoned, can never become an unhandled rejection.
 *
 * @param clock - The clock the bounds are timed on.
 * @returns The bounds, frozen.
 *
 * @example Bounding a write, and shrinking its bound when the schedule ends
 * ```typescript
 * const calls = createCallBounds(systemClock)
 * calls.call(
 *   () => memory.write('backup', startedAt, null),
 *   (answer) => {
 *     if (answer.ok === false) reportFailure('schedule-memory-write', answer.error)
 *   }
 * )
 * calls.end() // the write is now given 2 more seconds at most
 * ```
 */
export function createCallBounds(clock: ServiceClock): CallBounds {
  const shorteners = createSet<() => void>()
  let ended = false
  return freeze({
    call: <Value>(run: (signal: AbortSignal) => Value | Promise<Value>, done: (answer: Settled<Value>) => void): (() => void) => {
      const controller = new AbortController()
      const timers: unknown[] = []
      let open = true
      const bound = (ms: number): void => {
        timers.push(
          clock.setTimeout(() => {
            controller.abort()
            settle({ ok: false, error: timeoutError() })
          }, ms)
        )
      }
      const shorten = (): void => bound(ENDED_CALL_MS)
      const close = (): void => {
        open = false
        shorteners.delete(shorten)
        timers.forEach((timer) => clock.clearTimeout(timer))
      }
      const settle = (answer: Settled<Value>): void => {
        // why: an answer after the bound, or after the call was abandoned, belongs to nobody
        if (open) {
          close()
          done(answer)
        }
      }
      bound(ended ? ENDED_CALL_MS : RUNNING_CALL_MS)
      shorteners.add(shorten)
      // why: the call runs inside a promise so that a throw and a rejection arrive the same way, and so that both always have a handler
      createPromise<Value>((resolve) => resolve(run(controller.signal))).then(
        (value) => settle({ ok: true, value }),
        (error: unknown) => settle({ ok: false, error })
      )
      return () => {
        close()
        controller.abort()
      }
    },
    end: (): void => {
      ended = true
      shorteners.forEach((shorten) => shorten())
    },
  })
}

/**
 * Refuses what a memory answered when it is neither a time in wall milliseconds nor `null`, so that such an answer counts as a read that failed.
 *
 * @param value - What a read resolved.
 * @returns The value, when it is `null` or a non-negative safe integer.
 * @throws {TypeError} For anything else, with a fixed message that holds nothing of the value.
 *
 * @example Telling a record from an answer that is none
 * ```typescript
 * checkRecord(null) // null
 * checkRecord(1700000000000) // 1700000000000
 * checkRecord('1700000000000') // throws TypeError: schedule: a memory must answer null or a non-negative safe integer.
 * ```
 */
export function checkRecord(value: unknown): number | null {
  if (value !== null && !(isSafeInteger(value) && (value as number) >= 0)) {
    throw createTypeError('schedule: a memory must answer null or a non-negative safe integer.')
  }
  return value as number | null
}

/**
 * Picks the later of two records, either of which may be absent: a believed value never moves the record back behind a turn the process completed itself.
 *
 * @param own - The start of the last turn this process completed, or `null`.
 * @param believed - What the last read made of the memory's record, or `null`.
 * @returns The later of the two, the one that is present, or `null` when neither is.
 *
 * @example Keeping a completion of this process over an older record
 * ```typescript
 * laterRecord(1700000060000, 1700000000000) // 1700000060000
 * laterRecord(null, 1700000000000) // 1700000000000
 * laterRecord(null, null) // null
 * ```
 */
export function laterRecord(own: number | null, believed: number | null): number | null {
  if (own === null || believed === null) {
    return own === null ? believed : own
  }
  return max(own, believed)
}

/**
 * Decides what a schedule believes of a record it read. A record in the past is believed. One up to an interval ahead is clock skew between
 * two replicas and counts as now. One further ahead is not believed: without a lease it counts as no record at once, and with a lease it counts
 * as now until this process has read that same value for a whole interval, so that two replicas whose clocks disagree do not answer each other's
 * records with a turn each. A value that changes starts the count again.
 *
 * @param value - What the read resolved: a time in wall milliseconds, or `null`.
 * @param wallNow - The wall time of the read, in milliseconds.
 * @param everyMs - The schedule's interval.
 * @param leased - Whether the schedule runs under a lease, and so reads its memory at every cycle.
 * @param standing - The record too far ahead that was standing before this read, or `null`.
 * @param clockNow - The reading of the injected clock at the read, which the standing time is counted on.
 * @returns The record as believed, what stands after this read, and whether there is a record too far ahead to report.
 *
 * @example The three bands of a record, for a schedule that runs every hour without a lease
 * ```typescript
 * believe(now - 5000, now, 3600000, false, null, 0).record // now - 5000
 * believe(now + 5000, now, 3600000, false, null, 0).record // now
 * believe(now + 7200000, now, 3600000, false, null, 0) // { record: null, standing: { value: now + 7200000, since: 0 }, news: true }
 * ```
 */
export function believe(
  value: number | null,
  wallNow: number,
  everyMs: number,
  leased: boolean,
  standing: StandingRecord | null,
  clockNow: number
): Belief {
  if (value === null || value <= wallNow + everyMs) {
    return { record: value === null ? null : min(value, wallNow), standing: null, news: false }
  }
  const news = standing === null || standing.value !== value
  const stands = news ? { value, since: clockNow } : standing
  // why: one process that reads once, at start, must not wait an interval for a record it would read again at every restart
  const overruled = !leased || duration(stands.since, clockNow) >= everyMs
  return { record: overruled ? null : wallNow, standing: stands, news }
}
