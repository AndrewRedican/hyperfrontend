import type { ServiceClock } from './clock'
import type { FailureEvent, TurnEvent } from './events'
import type { ResolvedRetryPolicy, RetryPolicy } from './retry'
import type { Lease, ScheduleMemory } from './schedule-contract'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { random } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { isInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { systemClock } from './clock'
import { resolveRetryPolicy, retryPolicyProblems } from './retry'

/** What a schedule runs, how often, and what it is bounded and remembered by. With a name, an interval and a turn alone it runs one turn at a time, the next counted from the end of the last. */
export interface ScheduleOptions {
  /** Names the schedule in its events, in its memory and in its lease. The rule of a route's name: `^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$`. */
  readonly name: string
  /** The interval, in milliseconds: an integer from 1 to 31622400000. A wait longer than one timer holds is chained. */
  readonly everyMs: number
  /** One turn of the work. A throw or a rejection is a failed turn; the schedule goes on. */
  readonly turn: (context: TurnContext) => void | Promise<void>
  /** The longest a turn may take, in milliseconds: an integer from 1 to 2147483647. No limit when omitted. */
  readonly maxTurnMs?: number
  /** Remembers the last completion across restarts. */
  readonly memory?: ScheduleMemory
  /** A turn runs only in the process that holds the lease. Requires `maxTurnMs` and `memory`. */
  readonly lease?: Lease
  /** How long a lease is taken for: an integer from 3000 to 2147483647; 30000 when omitted. Only with `lease`. */
  readonly leaseTtlMs?: number
  /** Runs a turn that failed or timed out again before the interval has passed. */
  readonly retry?: RetryPolicy
}

/** What a turn receives. Frozen. */
export interface TurnContext {
  /**
   * Aborts when the schedule is ended, when the turn passes `maxTurnMs`, and when its lease is lost. A turn must honour it.
   * Its `reason` is an `Error` named `AbortError` whose message is `schedule-ended`, `turn-timed-out` or `lease-lost`: the first cause, since a signal aborts once.
   */
  readonly signal: AbortSignal
  /**
   * Adds one field to this turn's event; a later value replaces an earlier one. The rule of a request's annotation:
   * a `TypeError` for a name outside `^[a-z][a-z0-9_-]{0,31}$` or a value that is no string, finite number or boolean.
   * Ignored once the event has been emitted, and for the names `schedule`, `outcome`, `ms`, `failures` and `since`.
   */
  annotate(name: string, value: string | number | boolean): void
}

/** Injectable boundaries of a schedule, defaulted for production. */
export interface ScheduleDeps {
  /** Where the events go. A service passes the runner's `report`, or a function that leaves out what is not news. Nothing is reported when omitted. */
  readonly report?: (event: TurnEvent | FailureEvent) => void
  /** Ends the schedule when it aborts, exactly as `close()` does. A service passes the runner's `signal`. */
  readonly signal?: AbortSignal
  /** The timers and the measure of a turn's length. Defaults to the system clock. */
  readonly clock?: ServiceClock
  /** Wall time in milliseconds, for `memory` and for `sinceCompletionMs`. Defaults to `Date.now`. */
  readonly now?: () => number
  /** A number from 0 up to 1, for the jitter of a retry. Defaults to `Math.random`. */
  readonly random?: () => number
}

/** A running schedule. Frozen. */
export interface Schedule {
  /**
   * Whether a completed turn is on record: one of this process, or one read from `memory` and believed, a record that counts as now included.
   * Once `true` it stays `true`. It says a turn completed, not that this process holds what the turn produced.
   */
  completed(): boolean
  /** Whether a turn was given up at its deadline and has not settled. While it is `true` the schedule starts nothing. */
  stalled(): boolean
  /**
   * Ends the schedule: no turn starts, a wait is cut short, the turn in flight is told through its signal.
   * Resolves when that turn has settled or been given up at its deadline, a write to `memory` has finished and a held lease has been released.
   * Beyond the turn's own unwinding that is at most 4 seconds: one write and one release, 2 seconds each.
   * Every call returns the same promise. It never rejects.
   */
  close(): Promise<void>
}

/** The options of a schedule, checked, with every default filled in. Frozen. */
export interface SchedulePlan {
  /** The schedule's name. */
  readonly name: string
  /** The interval, in milliseconds. */
  readonly everyMs: number
  /** One turn of the work. */
  readonly turn: (context: TurnContext) => void | Promise<void>
  /** The longest a turn may take, or `undefined` for no limit. */
  readonly maxTurnMs: number | undefined
  /** What remembers the last completion, or `undefined`. */
  readonly memory: ScheduleMemory | undefined
  /** What keeps the turn in one process, or `undefined`. */
  readonly lease: Lease | undefined
  /** How long the lease is taken for, in milliseconds. */
  readonly leaseTtlMs: number
  /** The retry policy with every field present, or `undefined` for a schedule that never retries. */
  readonly retry: ResolvedRetryPolicy | undefined
}

/** The boundaries of a schedule with every default filled in. Frozen. */
export interface ScheduleBoundaries {
  /** Where the events go, or `undefined` for nowhere. */
  readonly report: ((event: TurnEvent | FailureEvent) => void) | undefined
  /** What ends the schedule when it aborts, or `undefined`. */
  readonly signal: AbortSignal | undefined
  /** The clock every timer of the schedule is set on. */
  readonly clock: ServiceClock
  /** Reads wall time in milliseconds. */
  readonly now: () => number
  /** Draws a number from 0 up to 1. */
  readonly random: () => number
}

/** The longest delay one timer holds, in milliseconds; a longer wait is chained. */
export const LONGEST_TIMER_MS = 2147483647

/** The longest a call to a memory or to a lease may take while the schedule runs, in milliseconds. */
export const RUNNING_CALL_MS = 10000

/** The longest such a call may take once the schedule has ended, in milliseconds, which is also what a call in flight at the end is given at most. */
export const ENDED_CALL_MS = 2000

// note: The longest interval, 366 days: a wait is chained, so the bound is one of sense and not of a timer.
const LONGEST_INTERVAL_MS = 31622400000

// note: The shortest lease, so that a renewal every third of it stays well above one round trip to a store.
const SHORTEST_LEASE_MS = 3000

// note: The lease time of a schedule that names none: long enough to renew, short enough that a dead holder frees the turn within a deploy.
const DEFAULT_LEASE_MS = 30000

// note: A schedule's name reaches the log, a memory's key and a lease's key, so it follows the rule of a route's name.
const SCHEDULE_NAME = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/

/**
 * Tells whether a value is a whole number inside a range.
 *
 * @param value - What an option was given as.
 * @param lowest - The smallest number accepted.
 * @param highest - The largest number accepted.
 * @returns `true` for an integer from `lowest` to `highest`, both included.
 */
function isIntegerBetween(value: unknown, lowest: number, highest: number): boolean {
  return isInteger(value) && (value as number) >= lowest && (value as number) <= highest
}

/**
 * Tells whether a value carries a function under each of the names given.
 *
 * @param value - What an option was given as.
 * @param members - The names a memory or a lease must answer to.
 * @returns `true` for an object or a function whose every named member is a function.
 */
function hasFunctions(value: unknown, members: readonly string[]): boolean {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    members.every((member) => typeof (value as Record<string, unknown>)[member] === 'function')
  )
}

/**
 * Checks the options of a schedule and fills in what was omitted, before any timer exists. The options are read once, here:
 * changing the object afterwards changes nothing.
 *
 * @param options - The options as the service gave them, which no compiler need have seen.
 * @returns The options with the lease time and every field of the retry policy present, frozen.
 * @throws {TypeError} One error whose message is `Invalid schedule options:` followed by one line per problem, in the order of the options. No line holds an offending value.
 *
 * @example Reading the defaults of a schedule that set none
 * ```typescript
 * const plan = resolveScheduleOptions({ name: 'collect', everyMs: 3600000, turn: collect })
 * plan.leaseTtlMs // 30000
 * plan.retry // undefined
 * ```
 *
 * @example Every problem arrives in one error
 * ```typescript
 * resolveScheduleOptions({ name: 'nightly backup', everyMs: 0, turn: backup, retry: { attempts: 0 } })
 * // throws TypeError: Invalid schedule options:
 * //   - "name" must be 1 to 64 characters of letters, digits, ".", "_", ":" or "-", starting with a letter or digit.
 * //   - "everyMs" must be an integer between 1 and 31622400000.
 * //   - retry: "attempts" must be an integer between 1 and 100.
 * ```
 */
export function resolveScheduleOptions(options: ScheduleOptions): SchedulePlan {
  const { name, everyMs, turn, maxTurnMs, memory, lease, leaseTtlMs, retry } = options
  const problems: string[] = []
  if (typeof name !== 'string' || !SCHEDULE_NAME.test(name)) {
    problems.push('"name" must be 1 to 64 characters of letters, digits, ".", "_", ":" or "-", starting with a letter or digit.')
  }
  if (!isIntegerBetween(everyMs, 1, LONGEST_INTERVAL_MS)) {
    problems.push(`"everyMs" must be an integer between 1 and ${LONGEST_INTERVAL_MS}.`)
  }
  if (typeof turn !== 'function') {
    problems.push('"turn" must be a function.')
  }
  if (maxTurnMs !== undefined && !isIntegerBetween(maxTurnMs, 1, LONGEST_TIMER_MS)) {
    problems.push(`"maxTurnMs" must be an integer between 1 and ${LONGEST_TIMER_MS}.`)
  }
  if (memory !== undefined && !hasFunctions(memory, ['read', 'write'])) {
    problems.push('"memory" must have the functions "read" and "write".')
  }
  if (lease !== undefined) {
    if (!hasFunctions(lease, ['acquire', 'renew', 'release'])) {
      problems.push('"lease" must have the functions "acquire", "renew" and "release".')
    }
    // why: a turn that hangs while its lease is renewed would hold every replica out for good, and the deadline is where renewals stop
    if (maxTurnMs === undefined) {
      problems.push('"lease" requires "maxTurnMs".')
    }
    // why: without a memory a lease gives exclusion and not one turn per interval
    if (memory === undefined) {
      problems.push('"lease" requires "memory".')
    }
  }
  if (leaseTtlMs !== undefined) {
    if (!isIntegerBetween(leaseTtlMs, SHORTEST_LEASE_MS, LONGEST_TIMER_MS)) {
      problems.push(`"leaseTtlMs" must be an integer between ${SHORTEST_LEASE_MS} and ${LONGEST_TIMER_MS}.`)
    }
    if (lease === undefined) {
      problems.push('"leaseTtlMs" is only allowed with "lease".')
    }
  }
  if (retry !== undefined) {
    retryPolicyProblems(retry).forEach((problem) => problems.push(`retry: ${problem}`))
  }
  if (problems.length > 0) {
    throw createTypeError(['Invalid schedule options:', ...problems.map((problem) => `  - ${problem}`)].join('\n'))
  }
  return freeze({
    name,
    everyMs,
    turn,
    maxTurnMs,
    memory,
    lease,
    leaseTtlMs: leaseTtlMs === undefined ? DEFAULT_LEASE_MS : leaseTtlMs,
    retry: retry === undefined ? undefined : resolveRetryPolicy(retry),
  })
}

/**
 * Fills in the boundaries a schedule was not given: the system clock, the wall clock and the platform's random source.
 *
 * @param deps - The boundaries as given, or `undefined` for none.
 * @returns Every boundary a schedule reads, frozen; the sink and the signal stay `undefined` when omitted.
 *
 * @example Reading the defaults of a schedule that was handed a sink alone
 * ```typescript
 * const boundaries = resolveScheduleDeps({ report: context.report })
 * boundaries.clock === systemClock // true
 * boundaries.now() // the wall time, as Date.now() reads it
 * ```
 */
export function resolveScheduleDeps(deps: ScheduleDeps | undefined): ScheduleBoundaries {
  const { report, signal, clock = systemClock, now = dateNow, random: draw = random } = deps ?? {}
  return freeze({ report, signal, clock, now, random: draw })
}
