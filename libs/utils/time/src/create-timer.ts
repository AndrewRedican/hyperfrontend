import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { startWait } from './long-wait'

/** Timer interface with pause, resume, and reset capabilities. */
export interface Timer {
  /** Stops the progression of tracked time until further notice. */
  readonly pause: () => void
  /** Reinstates the progression of tracked time. */
  readonly resume: () => void
  /** Starts the wait over, from `newDelay` or the original delay, and runs it, whatever state the timer was in. */
  readonly reset: (newDelay?: number) => void
}

/**
 * Invokes callback function after the designated time has passed, much like a timer.
 * Allows you to pause, resume, or reset the progress of time tracked.
 * The timer is created idle: nothing is scheduled until the first `resume` or `reset`.
 *
 * The delay is waited whole, however long it is: one beyond the 2147483647 milliseconds a single timer holds,
 * about 24.8 days, is spent as a chain of timers, and pausing during any of them banks what is left of the whole delay.
 * A delay that is zero, negative or `NaN` is over on the next turn of the timers, and one of `Infinity` never ends.
 *
 * @param callback - The function to invoke after the delay
 * @param delay - Time in milliseconds to wait until callback is invoked
 * @returns A Timer instance with pause, resume, and reset methods
 *
 * @example Creating pausable timer
 * ```typescript
 * const timer = createTimer(() => {
 *   console.log('Session expired')
 * }, 30_000)
 *
 * timer.resume() // Start the 30-second countdown
 *
 * // User activity detected - pause the timer
 * timer.pause()
 *
 * // User idle again - resume from where we left off
 * timer.resume()
 *
 * // Reset to full 30 seconds on explicit action
 * timer.reset()
 * ```
 */
export function createTimer(callback: () => void, delay: number): Timer {
  let stopWaiting: (() => void) | null = null
  let start: number | null = null
  let remaining: number = delay

  const pause = (): void => {
    if (stopWaiting !== null) {
      stopWaiting()
      const now = dateNow()
      // why: start is always set while a wait is running, so the guard never falls through.
      if (start !== null) {
        remaining -= now - start
      }
      stopWaiting = null
    }
  }

  const resume = (): void => {
    if (stopWaiting === null) {
      start = dateNow()
      stopWaiting = startWait(remaining, () => {
        callback()
        stopWaiting = null
      })
    }
  }

  const reset = (newDelay: number = delay): void => {
    pause()
    remaining = newDelay
    resume()
  }

  return freeze({ pause, resume, reset })
}
