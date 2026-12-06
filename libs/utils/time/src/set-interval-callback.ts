import { startRepeat } from './long-wait'

/**
 * Creates a repeating interval that invokes a callback function at regular intervals.
 *
 * An interval beyond the 2147483647 milliseconds a single timer holds, about 24.8 days, is waited whole before every
 * invocation, as a chain of timers, and one of `Infinity` never invokes the callback. An interval that is zero, negative
 * or `NaN` is the shortest the runtime allows, as it is for `setInterval`.
 *
 * @param callback - The function to invoke at each interval
 * @param interval - Time in milliseconds between each callback invocation
 * @returns A cleanup function that stops the interval when called
 *
 * @example Setting interval with cleanup
 * ```typescript
 * const stopPolling = setIntervalCallback(() => {
 *   fetchLatestData()
 * }, 5000)
 *
 * // Later: clean up when component unmounts
 * stopPolling()
 * ```
 */
export function setIntervalCallback(callback: () => void, interval: number): () => void {
  return startRepeat(interval, callback)
}
