import type { ServiceClock } from '../clock'
import { flushPromises } from '@hyperfrontend/testing'

/** A clock a spec moves by hand: the one stand-in every time-driven spec of the kernel uses. */
export interface HandClock extends ServiceClock {
  /** Wall time: starts at 1700000000000. The same reading `ServiceClock.now` gives. */
  now(): number
  /** Moves time forward and runs every timer that falls due, in order of its time and then of its setting, each with `now()` at its own instant. Timers set while it runs are run too when they fall inside the span. Synchronous: it runs no promise callback. */
  advance(ms: number): void
  /** As `advance`, one timer at a time, waiting for every pending promise callback before the next: for code that sets its next timer from a promise. */
  run(ms: number): Promise<void>
  /** Moves `now()` by any amount, forward or back, and runs nothing: a wall clock that was set. */
  shift(ms: number): void
  /** The delays of the timers that are pending, in the order they were set. */
  pending(): readonly number[]
}

/** One timer that has been set and has neither run nor been cleared. */
interface PendingTimer {
  /** The handle `setTimeout` returned, which also orders two timers due at one instant. */
  readonly handle: number
  /** The delay the timer was set with, in milliseconds. */
  readonly delay: number
  /** The time on the clock's own running scale at which the timer falls due. */
  readonly due: number
  /** What the timer runs. */
  readonly callback: () => void
}

// note: The wall time a new clock starts at, a real date above the floor the identity entry asks of a clock.
const START = 1700000000000

/**
 * Builds a clock that stands still until a spec moves it. Timers run on a scale of their own that only `advance` and `run` move,
 * so a `shift` of the wall time neither runs a timer nor delays one, as setting a real wall clock does not.
 *
 * @returns A clock at 1700000000000 with no timer pending.
 *
 * @example Driving a timeout from a spec
 * ```typescript
 * const clock = handClock()
 * const fired: number[] = []
 * clock.setTimeout(() => fired.push(clock.now()), 5000)
 * clock.pending() // => [5000]
 * clock.advance(5000)
 * fired // => [1700000005000]
 * ```
 */
export function handClock(): HandClock {
  let elapsed = 0
  let shifted = 0
  let handles = 0
  let timers: readonly PendingTimer[] = []
  const nextDue = (until: number): PendingTimer | undefined =>
    // how: a stable sort keeps two timers due at one instant in the order they were set
    [...timers].sort((left, right) => left.due - right.due).find((timer) => timer.due <= until)
  const runTimer = (timer: PendingTimer): void => {
    timers = timers.filter((candidate) => candidate !== timer)
    elapsed = timer.due
    timer.callback()
  }
  return {
    now: () => START + elapsed + shifted,
    setTimeout: (callback: () => void, ms: number) => {
      handles += 1
      // why: a delay below zero falls due at once, as a real timer's does, and never moves the scale back
      timers = [...timers, { handle: handles, delay: ms, due: elapsed + (ms > 0 ? ms : 0), callback }]
      return handles
    },
    clearTimeout: (handle: unknown) => {
      timers = timers.filter((timer) => timer.handle !== handle)
    },
    advance: (ms: number) => {
      const until = elapsed + ms
      for (let timer = nextDue(until); timer !== undefined; timer = nextDue(until)) {
        runTimer(timer)
      }
      elapsed = until
    },
    run: async (ms: number) => {
      const until = elapsed + ms
      await flushPromises()
      for (let timer = nextDue(until); timer !== undefined; timer = nextDue(until)) {
        runTimer(timer)
        await flushPromises()
      }
      elapsed = until
    },
    shift: (ms: number) => {
      shifted += ms
    },
    pending: () => timers.map((timer) => timer.delay),
  }
}
