import type { ServiceClock } from './clock'
import type { Exchange } from './exchange'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

/** The bound a response write is held to. */
export interface WriteLimits {
  /** How long one wait for the client to take bytes may last before the connection is cut, in milliseconds. */
  readonly writeIdleTimeoutMs: number
}

/** One response on its way out, as the writer's functions hand it to each other. */
export interface Writing {
  /** The exchange the response answers. */
  readonly exchange: Exchange
  /** The bound of each wait. */
  readonly limits: WriteLimits
  /** The clock the waits are timed on. */
  readonly clock: ServiceClock
  /** Whether the shutdown of the service closes the connection after this response, asked at the moment a head is written. */
  readonly closing: () => boolean
  /** Whether a head has been written, after which no other status can be sent. */
  headSent: boolean
}

/**
 * Waits for the response to drain or to finish. The wait is bounded on the injected clock and is also ended by the end
 * of the exchange. When the bound passes on a response that held its socket throughout, the client has stopped taking bytes:
 * the outcome is `write-stalled` and the socket is destroyed. While the response is queued behind an earlier one, the bound starts again.
 * So a wait that ends without its event leaves the exchange with an outcome, and that is how its callers tell the two apart.
 *
 * @param writing - The response on its way out.
 * @param event - The event of the response that ends the wait.
 * @returns A promise that resolves when the wait is over: the event arrived, the bound passed, or the exchange ended.
 */
function waitFor(writing: Writing, event: 'drain' | 'finish'): Promise<void> {
  const { exchange, clock, limits } = writing
  const { res } = exchange
  return createPromise<void>((resolve) => {
    let timer: unknown
    let owned = false
    const arm = (): void => {
      owned = res.socket !== null
      timer = clock.setTimeout(onStall, limits.writeIdleTimeoutMs)
    }
    const over = (): void => {
      clock.clearTimeout(timer)
      res.removeListener(event, onEvent)
      resolve()
    }
    const onEvent = (): void => {
      forget()
      over()
    }
    const onStall = (): void => {
      // why: a queued response waits for the server's own earlier handler, and cutting it would destroy the socket under that response; only a client that had the socket for the whole period has stalled
      if (res.socket === null || !owned) {
        arm()
        return
      }
      exchange.settleOutcome('write-stalled')
      exchange.socket.destroy()
      forget()
      over()
    }
    arm()
    res.on(event, onEvent)
    const forget = exchange.onEnd(over)
  })
}

/**
 * Waits for the response to drain after a write it did not take.
 *
 * @param writing - The response on its way out.
 * @returns A promise for `true` when the next write may go out, and for `false` when the write is over.
 *
 * @example Writing slices with backpressure
 * ```typescript
 * if (!res.write(slice) && !(await drained(writing))) return // the client stalled or left: nothing more is written
 * ```
 */
export async function drained(writing: Writing): Promise<boolean> {
  await waitFor(writing, 'drain')
  // why: the exchange can also get its outcome between the drain and this continuation, and nothing is written after that
  return writing.exchange.outcome === null
}

/**
 * Waits for the response to be flushed after its end, and settles the outcome as `sent` when it was.
 *
 * @param writing - The response on its way out.
 *
 * @example Ending a response
 * ```typescript
 * exchange.res.end(lastSlice)
 * await flushed(writing) // the outcome is now `sent`, unless the client stalled or left first
 * ```
 */
export async function flushed(writing: Writing): Promise<void> {
  await waitFor(writing, 'finish')
  // note: a wait that ended without its finish left an outcome behind, and the first cause wins
  writing.exchange.settleOutcome('sent')
}
