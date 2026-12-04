import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'

/**
 * Tells an abort signal from anything else a caller may pass in its place, such as the index `Array.prototype.map` hands a callback.
 * It asks for every member `sleep` reads or calls, so an object that lacks one is never treated as a signal.
 *
 * @param value - What was given as the second argument
 * @returns `true` for an object with a boolean `aborted` and the functions `addEventListener` and `removeEventListener`
 */
function isAbortSignal(value: unknown): value is AbortSignal {
  if (typeof value !== 'object' || value === null) return false
  const candidate: Partial<Record<'aborted' | 'addEventListener' | 'removeEventListener', unknown>> = value
  return (
    typeof candidate.aborted === 'boolean' &&
    typeof candidate.addEventListener === 'function' &&
    typeof candidate.removeEventListener === 'function'
  )
}

/**
 * Pauses execution for a specified duration, or for less when a signal aborts.
 * Resolves `true` after the time has passed, or `false` as soon as the signal aborts. Never rejects.
 *
 * A signal that has already aborted resolves `false` at once and sets no timer. Either way out leaves
 * nothing behind: the timer is cleared when the signal cuts the wait, and the listener is removed when
 * the time passes. A second argument that is no abort signal is ignored, and the wait runs its whole time.
 *
 * @param milliseconds - The duration to sleep in milliseconds
 * @param signal - Cuts the wait short when it aborts; no signal when `undefined`
 * @returns A promise of whether the whole duration passed
 *
 * @example Waiting between two turns of a loop until it is asked to stop
 * ```typescript
 * async function poll(signal: AbortSignal) {
 *   while (await sleep(5000, signal)) {
 *     await fetchLatestData()
 *   }
 *   // the signal aborted: a stop is not an error, so nothing is thrown
 * }
 * ```
 */
export function sleep(milliseconds: number, signal: AbortSignal | undefined): Promise<boolean>
/**
 * Pauses execution for a specified duration.
 *
 * @param milliseconds - The duration to sleep in milliseconds
 * @returns A promise that resolves after the specified duration
 *
 * @example Implementing retry backoff
 * ```typescript
 * async function retryWithBackoff(attempt: number) {
 *   const backoffMs = Math.min(1000 * 2 ** attempt, 30_000)
 *   await sleep(backoffMs)
 *   return fetchResource()
 * }
 * ```
 */
export function sleep(milliseconds: number): Promise<void>
/**
 * Pauses execution for a specified duration, or for less when a signal aborts.
 *
 * @param milliseconds - The duration to sleep in milliseconds
 * @param signal - Cuts the wait short when it aborts; anything that is no abort signal is ignored
 * @returns A promise of whether the whole duration passed
 *
 * @example Stopping a wait from outside
 * ```typescript
 * const controller = new AbortController()
 * const waited = sleep(60_000, controller.signal)
 * controller.abort()
 * await waited // => false, at once
 * ```
 */
export function sleep(milliseconds: number, signal?: unknown): Promise<boolean | void> {
  return createPromise<boolean>((resolve) => {
    if (!isAbortSignal(signal)) {
      setTimeout(resolve, milliseconds, true)
      return
    }
    if (signal.aborted) {
      resolve(false)
      return
    }
    const cut = (): void => {
      clearTimeout(timer)
      signal.removeEventListener('abort', cut)
      resolve(false)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cut)
      resolve(true)
    }, milliseconds)
    signal.addEventListener('abort', cut)
  })
}
