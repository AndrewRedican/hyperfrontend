import type { FailureEvent, TurnEvent } from '../events'
import type { Lease, ScheduleMemory } from '../schedule-contract'
import type { ScheduleDeps, TurnContext } from '../schedule-options'
import type { HandClock } from './hand-clock'
import { assign } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { handClock } from './hand-clock'

/** A promise a spec settles by hand. Unlike a deferred of the testing library it attaches no handler of its own, so a rejection nobody else handles stays unhandled. */
export interface Pending<Value> {
  /** The promise. */
  readonly promise: Promise<Value>
  /** Resolves it. */
  resolve(value: Value): void
  /** Rejects it. */
  reject(error: unknown): void
}

/** A memory that records its calls and answers what the spec says. */
export interface StubMemory {
  /** The memory handed to the schedule. */
  readonly memory: ScheduleMemory
  /** What a read resolves unless `read` is replaced; a write that resolves replaces it. */
  record: unknown
  /** The name and the signal of every read, in order. */
  readonly reads: [string, AbortSignal][]
  /** The arguments of every write, in order. */
  readonly writes: unknown[][]
  /** Answers a read; replaced by a spec that wants a read to reject, hang or take time. */
  read: (signal: AbortSignal) => Promise<unknown>
  /** Answers a write; replaced by a spec that wants a write to reject, hang or take time. */
  write: (startedAt: number) => Promise<void>
}

/** A lease that records its calls and answers what the spec says. */
export interface StubLease {
  /** The lease handed to the schedule. */
  readonly lease: Lease
  /** Every call, in order: the member's name and then its arguments. */
  readonly calls: unknown[][]
  /** Answers an acquire; `true` unless replaced. */
  acquire: () => Promise<boolean>
  /** Answers a renewal; `true` unless replaced. */
  renew: () => Promise<boolean>
  /** Answers a release; resolves unless replaced. */
  release: () => Promise<void>
}

/** Everything a spec of a schedule drives it with and reads from it. */
export interface ScheduleKit {
  /** The clock the schedule's timers are set on, which is also its wall time. */
  readonly clock: HandClock
  /** What happened, in order: `read`, `write`, `acquire`, `renew`, `release`, `turn` for a call of the kit's turn, `turn:<outcome>` and `failure:<code>` for an event. */
  readonly log: string[]
  /** Every event the sink was given, in order. */
  readonly events: (TurnEvent | FailureEvent)[]
  /** The context of every call of the kit's turn, in order. */
  readonly contexts: TurnContext[]
  /** One pending result per call of the kit's turn, in the same order. */
  readonly runs: Pending<void>[]
  /** A turn that stays in flight until the spec settles its entry of `runs`. */
  readonly turn: (context: TurnContext) => Promise<void>
  /** The stand-in memory. */
  readonly memory: StubMemory
  /** The stand-in lease. */
  readonly lease: StubLease
  /** The boundaries handed to `startSchedule`: the recording sink, the hand clock, its wall time, and a random source that answers 0. */
  readonly deps: ScheduleDeps
  /**
   * Lists the turn events the sink was given.
   *
   * @returns The events of type `turn`, in order.
   */
  turns(): TurnEvent[]
  /**
   * Lists the failure events the sink was given.
   *
   * @returns The events of type `failure`, in order.
   */
  failures(): FailureEvent[]
}

/**
 * Builds a promise a spec settles by hand, with no handler attached to it.
 *
 * @returns The promise and its two ends.
 *
 * @example Rejecting a call nobody waits for any more
 * ```typescript
 * const release = pending<void>()
 * release.reject(new Error('the store is closed'))
 * ```
 */
export function pending<Value>(): Pending<Value> {
  const ends = {} as Pick<Pending<Value>, 'resolve' | 'reject'>
  const promise = createPromise<Value>((resolve, reject) => void assign(ends, { resolve, reject }))
  return { promise, resolve: ends.resolve, reject: ends.reject }
}

/**
 * Builds a promise that never settles: a store that does not answer.
 *
 * @returns The promise.
 *
 * @example A write that hangs
 * ```typescript
 * kit.memory.write = () => never()
 * ```
 */
export function never<Value>(): Promise<Value> {
  return createPromise<Value>(() => undefined)
}

/**
 * Builds the stand-ins a spec of a schedule needs: a hand clock, a recording sink, a turn the spec settles, a memory and a lease.
 *
 * @returns The kit. Its memory holds no record, its lease always answers `true`, and nothing has been called.
 *
 * @example Running one turn of a schedule and reading its event
 * ```typescript
 * const kit = scheduleKit()
 * const schedule = startSchedule({ name: 'work', everyMs: 60000, turn: kit.turn }, kit.deps)
 * await kit.clock.run(0)
 * kit.runs[0].resolve()
 * await flushPromises()
 * kit.turns()[0].outcome // 'completed'
 * await schedule.close()
 * ```
 */
export function scheduleKit(): ScheduleKit {
  const clock = handClock()
  const log: string[] = []
  const events: (TurnEvent | FailureEvent)[] = []
  const contexts: TurnContext[] = []
  const runs: Pending<void>[] = []
  const memory: StubMemory = {
    record: null,
    reads: [],
    writes: [],
    read: () => promiseResolve(memory.record),
    write: (startedAt) => {
      memory.record = startedAt
      return promiseResolve()
    },
    memory: {
      read: (name, signal) => {
        log.push('read')
        memory.reads.push([name, signal])
        return memory.read(signal) as Promise<number | null>
      },
      write: (name, startedAt, replaces) => {
        log.push('write')
        memory.writes.push([name, startedAt, replaces])
        return memory.write(startedAt)
      },
    },
  }
  const lease: StubLease = {
    calls: [],
    acquire: () => promiseResolve(true),
    renew: () => promiseResolve(true),
    release: () => promiseResolve(),
    lease: {
      acquire: (name, ttlMs) => {
        log.push('acquire')
        lease.calls.push(['acquire', name, ttlMs])
        return lease.acquire()
      },
      renew: (name, ttlMs) => {
        log.push('renew')
        lease.calls.push(['renew', name, ttlMs])
        return lease.renew()
      },
      release: (name) => {
        log.push('release')
        lease.calls.push(['release', name])
        return lease.release()
      },
    },
  }
  return {
    clock,
    log,
    events,
    contexts,
    runs,
    memory,
    lease,
    turn: (context) => {
      log.push('turn')
      contexts.push(context)
      const run = pending<void>()
      runs.push(run)
      return run.promise
    },
    deps: {
      clock,
      now: clock.now,
      random: () => 0,
      report: (event) => {
        log.push(event.type === 'turn' ? `turn:${event.outcome}` : `failure:${event.code}`)
        events.push(event)
      },
    },
    turns: () => events.filter((event): event is TurnEvent => event.type === 'turn'),
    failures: () => events.filter((event): event is FailureEvent => event.type === 'failure'),
  }
}
