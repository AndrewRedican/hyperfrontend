/* lint-disable workspace/lib-require-jsdoc-example */
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'

/**
 * Waits on a timer: the writer's wait before a write is sent again, where no other was given.
 *
 * @param ms - How long to wait, in milliseconds.
 * @returns A promise that resolves once the time has passed.
 */
export function pause(ms: number): Promise<void> {
  return createPromise((resolve) => {
    setTimeout(resolve, ms)
  })
}
