import { min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { clearInterval, clearTimeout, setInterval, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'

/**
 * The longest delay one timer holds, in milliseconds: 2^31 - 1, about 24.8 days.
 * A runtime does not wait a longer one out: it fires the timer at once.
 */
export const LONGEST_TIMER_MS = 2147483647

/**
 * Starts a wait of a number of milliseconds, spent timer by timer: a wait longer than one timer holds is a chain of them, each at most the longest one.
 * No clock is read to count it down, so a wall clock that is set neither shortens nor lengthens it.
 *
 * @param milliseconds - How long to wait. Zero, a negative number and `NaN` are one timer of zero; `Infinity` is a chain that never ends
 * @param done - Called once, when the whole time has passed
 * @returns A function that cuts the wait: the pending timer is cleared and `done` is never called. After the wait is over it does nothing
 *
 * @example Waiting 58 days on timers of at most 24.8 days each
 * ```typescript
 * const cut = startWait(5_000_000_000, () => renewTheCertificate())
 * // sets a timer of 2147483647, then another, then one of 705032706
 * cut() // the certificate is never renewed
 * ```
 */
export function startWait(milliseconds: number, done: () => void): () => void {
  // why: a runtime fires a timer of a negative delay or of `NaN` on its next turn, and Node.js warns of each, so both are asked for as the zero they are waited as
  let left = milliseconds > 0 ? milliseconds : 0
  let timer: ReturnType<typeof setTimeout>
  const link = (): void => {
    const span = min(left, LONGEST_TIMER_MS)
    left -= span
    timer = setTimeout(left > 0 ? link : done, span)
  }
  link()
  return () => clearTimeout(timer)
}

/**
 * Starts a tick that repeats every so many milliseconds. An interval one timer holds is the runtime's own; a longer one is a wait
 * started again at every tick, since the runtime would fire it without pause.
 *
 * @param milliseconds - The time between two ticks. `Infinity` never ticks
 * @param tick - Called at every interval, until the repetition is stopped
 * @returns A function that stops the repetition: the pending timer is cleared and `tick` is not called again
 *
 * @example Ticking every 30 days, which no single timer holds
 * ```typescript
 * const stop = startRepeat(2_592_000_000, () => rotateTheLogs())
 * // rotates the logs 30 days from now, and every 30 days after that
 * stop()
 * ```
 */
export function startRepeat(milliseconds: number, tick: () => void): () => void {
  if (!(milliseconds > LONGEST_TIMER_MS)) {
    const timer = setInterval(tick, milliseconds)
    return () => clearInterval(timer)
  }
  let cut: () => void
  const wait = (): void => {
    cut = startWait(milliseconds, () => {
      // why: the next wait starts before the tick runs, so a tick that stops the repetition cuts the wait that follows it
      wait()
      tick()
    })
  }
  wait()
  return () => cut()
}
