/* lint-disable typescript/no-explicit-any */

/**
 * Creates a wrapper that calls the given function on its first call only, and returns that result to every
 * later call, whatever arguments the later call passes. A first call that throws still counts: the error
 * reaches that caller, and every later call returns `undefined` without trying again. The wrapped function
 * is called with the receiver the wrapper was invoked on, so a method wrapped in place keeps its `this`.
 *
 * @param func - The function to be wrapped for single execution.
 * @returns A wrapped version of the input function that executes once and returns the same result for all subsequent calls.
 *
 * @example Single execution initialization
 * ```typescript
 * const initialize = createRunOnceFunction(() => {
 *   console.log('Initializing...')
 *   return { ready: true }
 * })
 * initialize() // logs 'Initializing...', returns { ready: true }
 * initialize() // returns { ready: true } (no re-initialization)
 * ```
 *
 * @example Memoizing a method you do not own
 * ```typescript
 * // a client from a vendor SDK; loadConfig() reads the endpoint it was constructed with
 * const client = { endpoint: 'https://api.example.com', loadConfig() { return fetch(`${this.endpoint}/config`) } }
 * client.loadConfig = createRunOnceFunction(client.loadConfig)
 * const first = client.loadConfig() // one request, made against the client's own endpoint
 * const again = client.loadConfig() // the same promise, no second request
 * first === again // => true
 * ```
 */
export function createRunOnceFunction<T extends (...args: any[]) => any>(func: T): (...args: Parameters<T>) => ReturnType<T> {
  let hasRun = false
  let result: ReturnType<T>
  return function (this: ThisParameterType<T>, ...args: Parameters<T>): ReturnType<T> {
    if (hasRun) return result
    hasRun = true
    result = func.apply(this, args)
    return result
  }
}
