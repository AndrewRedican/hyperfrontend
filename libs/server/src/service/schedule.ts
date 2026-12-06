import type { TurnOutcome } from './events'
import type { ResolvedRetryPolicy } from './retry'
import type { ScheduleMemory } from './schedule-contract'
import type { Schedule, ScheduleDeps, ScheduleOptions } from './schedule-options'
import type { Turn } from './schedule-turn'
import type { Settled, StandingRecord } from './schedule-wait'
import { createError, createRangeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { emitEvent, errorName, failureCause } from './events'
import { retryDelayMs } from './retry'
import { holdLease, nothing, unleased } from './schedule-lease'
import { resolveScheduleDeps, resolveScheduleOptions } from './schedule-options'
import { startTurn } from './schedule-turn'
import { believe, checkRecord, createCallBounds, laterRecord, startWait } from './schedule-wait'

/** How one turn ended, and when it had started. */
interface TurnEnd {
  /** The turn's outcome. */
  readonly outcome: TurnOutcome
  /** The wall time at which the turn started, in milliseconds. */
  readonly startedAt: number
}

/** How a sequence, one turn and its retries, ended: with a completed turn, with its attempts spent, or with its lease lost. */
type SequenceEnd = 'completed' | 'spent' | 'lost'

/**
 * Starts a schedule and returns before anything runs: the first turn starts on a timer of the clock. One turn runs at a time, and the next
 * is counted from the end of the last. A deadline bounds a turn, a memory makes the interval survive a restart, a lease, which needs both,
 * keeps the turn in one process, and a retry runs a failed turn again sooner than the interval. A turn is told to stop through its signal
 * and never stopped: the schedule waits for it. A schedule installs nothing on the process and reads no environment; on the system clock
 * its pending timer holds the process open until it is closed, as a listener does.
 *
 * @param options - The name, the interval and the turn, and optionally the deadline, the memory, the lease and the retry.
 * @param deps - The event sink, the signal that ends the schedule, the clock, the wall time and the random source; silence, no signal and the system's own when omitted.
 * @returns The running schedule, frozen: whether a turn has completed, whether one is stalled, and the close.
 * @throws {TypeError} `Invalid schedule options:` and one line per problem, in the order of the options, then one per member that is no option, of the options or of the retry policy.
 *
 * @example Running a turn every hour beside a service, and ending it first when the service is asked to stop
 * ```typescript
 * import { defineService, startSchedule } from '@hyperfrontend/server'
 * import { defineEnvironment } from '@hyperfrontend/server/environment'
 *
 * declare function collect(signal: AbortSignal): Promise<number>
 *
 * export const service = defineService({
 *   environment: defineEnvironment({}),
 *   start: (values, context) => {
 *     const schedule = startSchedule(
 *       {
 *         name: 'collect',
 *         everyMs: 3600000,
 *         maxTurnMs: 600000,
 *         turn: async ({ signal, annotate }) => annotate('packages', await collect(signal)),
 *       },
 *       { report: context.report, signal: context.signal }
 *     )
 *     return { close: () => schedule.close() }
 *   },
 * })
 * // turn schedule=collect outcome=completed ms=4310 failures=0 packages=28
 * // turn schedule=collect outcome=failed ms=212 failures=1 since=3600210 failure=TypeError
 * ```
 *
 * @example Every invalid option arrives in one error, before any timer is set
 * ```typescript
 * import { startSchedule } from '@hyperfrontend/server'
 *
 * startSchedule({ name: 'nightly backup', everyMs: 0, turn: () => undefined })
 * // throws TypeError: Invalid schedule options:
 * //   - "name" must be 1 to 64 characters of letters, digits, ".", "_", ":" or "-", starting with a letter or digit.
 * //   - "everyMs" must be an integer between 1 and 31622400000.
 * ```
 *
 * @example Driving a schedule from a spec, on a clock the spec advances
 * ```typescript
 * import type { ServiceClock, TurnEvent } from '@hyperfrontend/server'
 * import { startSchedule } from '@hyperfrontend/server'
 *
 * const timers: (() => void)[] = []
 * const clock: ServiceClock = { now: () => 0, setTimeout: (callback) => timers.push(callback), clearTimeout: () => undefined }
 * const turns: TurnEvent[] = []
 * const schedule = startSchedule(
 *   { name: 'work', everyMs: 60000, turn: () => undefined },
 *   { clock, now: clock.now, report: (event) => void (event.type === 'turn' && turns.push(event)) }
 * )
 * timers[0]() // the first turn starts; once it has settled, turns[0].outcome is 'completed' and schedule.completed() is true
 * await schedule.close()
 * ```
 */
export function startSchedule(options: ScheduleOptions, deps?: ScheduleDeps): Schedule {
  const { name, everyMs, turn, maxTurnMs, memory, lease, leaseTtlMs, retry } = resolveScheduleOptions(options)
  const { report, signal, clock, now, random } = resolveScheduleDeps(deps)
  const calls = createCallBounds(clock)
  // note: What a step of the cycle rejects with once the schedule has ended; it unwinds the cycle and never leaves this function.
  const mark = createError('schedule-ended')
  const attempts = retry === undefined ? 1 : retry.attempts
  let ended = false
  let completed = false
  let failures = 0
  let own: number | null = null
  let record: number | null = null
  let known: number | null = null
  let standing: StandingRecord | null = null
  let current: Turn | null = null
  let abandon: (() => void) | null = null
  let wake: () => void = nothing

  const fail = (code: string, error: unknown): void =>
    emitEvent(
      report,
      freeze({
        type: 'failure',
        code,
        name: errorName(error),
        method: null,
        route: null,
        path: null,
        schedule: name,
        ...failureCause(error),
      })
    )

  const holder =
    lease === undefined
      ? unleased
      : holdLease({
          lease,
          name,
          ttlMs: leaseTtlMs,
          clock,
          calls,
          fail,
          lost: () => {
            // how: a turn in flight gets its outcome at this moment, and the wait of a retry is cut so that its sequence ends
            current?.loseLease()
            wake()
          },
        })

  // how: the cycle waits on one thing at a time, so one slot holds what the end of the schedule abandons
  const stage = <Value>(begin: (settle: (value: Value) => void) => () => void): Promise<Value> =>
    createPromise<Value>((resolve, reject) => {
      if (ended) {
        reject(mark)
        return
      }
      const cancel = begin((value) => {
        abandon = null
        resolve(value)
      })
      abandon = () => {
        cancel()
        reject(mark)
      }
    })

  const wait = (ms: number): Promise<void> =>
    stage<void>((settle) => {
      const over = (): void => {
        wake = nothing
        settle()
      }
      const cancel = startWait(clock, ms, over)
      wake = () => {
        cancel()
        over()
      }
      return cancel
    })

  const read = (): Promise<Settled<number | null>> =>
    stage<Settled<number | null>>((settle) =>
      calls.call((aborts) => promiseResolve((memory as ScheduleMemory).read(name, aborts)).then(checkRecord), settle)
    )

  const acquire = (): Promise<boolean> =>
    stage<boolean>((settle) => {
      void holder.acquire().then(settle)
      return nothing
    })

  const dueIn = async (): Promise<number | null> => {
    const answer = await read()
    if (answer.ok === false) {
      fail('schedule-memory-read', answer.error)
      return null
    }
    const wall = now()
    const belief = believe(answer.value, wall, everyMs, lease !== undefined, standing, clock.now())
    known = answer.value
    standing = belief.standing
    if (belief.news) {
      fail('schedule-memory-ahead', createRangeError('schedule: the record is more than an interval ahead.'))
    }
    completed = completed || belief.record !== null
    // why: a believed value never moves the record back behind a turn this process completed itself
    record = laterRecord(own, belief.record)
    return record === null ? 0 : max(0, record + everyMs - wall)
  }

  const count = (outcome: TurnOutcome, startedAt: number): number => {
    if (outcome === 'completed') {
      failures = 0
      completed = true
      own = startedAt
      record = startedAt
    } else if (outcome === 'failed' || outcome === 'timed-out') {
      failures += 1
    }
    return failures
  }

  const runTurn = (): Promise<TurnEnd> =>
    createPromise<TurnEnd>((resolve, reject) => {
      if (ended) {
        reject(mark)
        return
      }
      const startedAt = now()
      const giveUp = (): void => {
        // why: a turn given up at its deadline may still be running, so its lease is left to run out by itself
        holder.forget()
        reject(mark)
      }
      current = startTurn({
        name,
        turn,
        maxTurnMs,
        clock,
        sinceCompletionMs: record === null ? null : max(0, startedAt - record),
        ended: () => ended,
        count: (outcome) => count(outcome, startedAt),
        emit: (event) => emitEvent(report, event),
        overdue: () => {
          holder.rest()
          abandon = giveUp
          if (ended) {
            giveUp()
          }
        },
        settled: (outcome) => {
          current = null
          abandon = null
          resolve({ outcome, startedAt })
        },
      })
    })

  const remember = (startedAt: number): Promise<void> =>
    createPromise<void>((resolve) => {
      if (memory === undefined) {
        resolve()
        return
      }
      calls.call(
        () => memory.write(name, startedAt, known),
        (answer) => {
          if (answer.ok === true) {
            known = startedAt
          } else {
            fail('schedule-memory-write', answer.error)
          }
          resolve()
        }
      )
    })

  // how: one turn of a sequence resolves with how the sequence ended, or with null once the wait of its retry has passed
  const attemptTurn = async (attempt: number): Promise<SequenceEnd | null> => {
    const { outcome, startedAt } = await runTurn()
    if (outcome === 'completed') {
      await remember(startedAt)
      return holder.held() ? 'completed' : 'lost'
    }
    if (!holder.held()) {
      return 'lost'
    }
    if ((outcome !== 'failed' && outcome !== 'timed-out') || attempt >= attempts) {
      return 'spent'
    }
    // why: renewals stopped at the deadline, so a turn that timed out asks for its lease again before the wait of its retry
    if (outcome === 'timed-out' && !(await acquire())) {
      return 'lost'
    }
    await wait(min(everyMs, retryDelayMs(retry as ResolvedRetryPolicy, attempt, random)))
    return holder.held() ? null : 'lost'
  }

  const sequence = async (): Promise<SequenceEnd> => {
    let ending: SequenceEnd | null = null
    for (let attempt = 1; ending === null; attempt += 1) {
      ending = await attemptTurn(attempt)
    }
    return ending
  }

  // how: whatever ends the work, the end of the schedule included, a lease still held is given up before anything else happens
  const holding = async <Value>(run: () => Promise<Value>): Promise<Value> => {
    try {
      return await run()
    } finally {
      await holder.release()
    }
  }

  const plain = async (): Promise<never> => {
    await wait(0)
    // why: without a lease one process reads its own record once, at start, and a read that failed runs the turn
    const first = memory === undefined ? 0 : ((await dueIn()) ?? 0)
    if (first > 0) {
      await wait(first)
    }
    for (;;) {
      const ending = await holding(sequence)
      // how: with a memory the interval is counted from the start of a completed turn, as it is after a restart, and otherwise from the end of the turn
      await wait(ending === 'completed' && memory !== undefined ? max(0, (record as number) + everyMs - now()) : everyMs)
    }
  }

  const heldPass = async (): Promise<number> => {
    // why: another replica may have completed a turn between the first read and the acquire
    const due = await dueIn()
    if (!holder.held() || due === null) {
      return leaseTtlMs
    }
    if (due > 0) {
      return 0
    }
    const ending = await sequence()
    if (ending === 'lost') {
      return leaseTtlMs
    }
    return ending === 'completed' ? 0 : everyMs
  }

  const leasedPass = async (): Promise<number> => {
    const due = await dueIn()
    // why: with several replicas a read that failed runs nothing, or each would run a turn as the lease came free
    if (due === null) {
      return leaseTtlMs
    }
    if (due > 0) {
      await wait(due)
    }
    return (await acquire()) ? holding(heldPass) : leaseTtlMs
  }

  const leased = async (): Promise<never> => {
    await wait(0)
    for (;;) {
      const pause = await leasedPass()
      if (pause > 0) {
        await wait(pause)
      }
    }
  }

  const end = (): void => {
    if (ended) {
      return
    }
    ended = true
    signal?.removeEventListener('abort', end)
    calls.end()
    holder.end()
    current?.stop()
    abandon?.()
  }

  const closing = createPromise<void>((resolve) => {
    signal?.addEventListener('abort', end)
    // why: an abort listener added to a signal that has already aborted never runs, so such a schedule is ended from birth
    if (signal?.aborted === true) {
      end()
    }
    // how: the cycle only ever ends by rejecting with the mark, from the step the end abandoned or the first one asked for after it
    // why: an acquire answered in the very tick of the end is abandoned with its lease taken, so whatever is still held is given up here
    void (lease === undefined ? plain : leased)()
      .then(undefined, () => holder.release())
      .then(() => resolve())
  })

  return freeze({
    completed: (): boolean => completed,
    stalled: (): boolean => current?.stalled() === true,
    close: (): Promise<void> => {
      end()
      return closing
    },
  })
}
