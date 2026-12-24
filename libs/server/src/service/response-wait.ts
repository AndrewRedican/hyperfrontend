import type { ServiceClock } from './clock'
import type { Exchange } from './exchange'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

/** The bounds a response write is held to. */
export interface WriteLimits {
  /** How long one wait for the client to take bytes may last before the connection is cut, in milliseconds. */
  readonly writeIdleTimeoutMs: number
  /** How long the end of an answer to a request still arriving is held back while the rest of the request is read and dropped, in milliseconds; 0, which holds nothing, when omitted. */
  readonly lingerMs?: number
}

/** What the writer tells the registry of connections about the connection a response goes out on. */
export interface WriterConnection {
  /**
   * Reports whether the shutdown of the service closes the connection after this response, asked at the moment a head is written.
   *
   * @returns `true` when the head must say `Connection: close` for the drain.
   */
  closing(): boolean
  /** Records that the head said `Connection: close`, so no exchange that arrives on the connection afterwards runs a step. */
  mark(): void
  /**
   * Counts the connection as busy while the response's end is held back, after its exchange has ended.
   *
   * @returns A function that releases the hold.
   */
  hold(): () => void
}

/** One response on its way out, as the writer's functions hand it to each other. */
export interface Writing {
  /** The exchange the response answers. */
  readonly exchange: Exchange
  /** The bound of each wait. */
  readonly limits: WriteLimits
  /** The clock the waits are timed on. */
  readonly clock: ServiceClock
  /** The connection the response goes out on, as the registry sees it. */
  readonly connection: WriterConnection
  /** Whether a head has been written, after which no other status can be sent. */
  headSent: boolean
  /** Whether the response's end is held back once its last byte is written: set with the head, for a request still arriving that was asked for its body, under a linger bound above 0. */
  lingers: boolean
}

/**
 * Waits for one signal of the response: an event, or the callback of a write. The wait is bounded on the injected clock and is also ended by the end
 * of the exchange. When the bound passes on a response that held its socket throughout, the client has stopped taking bytes:
 * the outcome is `write-stalled` and the socket is destroyed. While the response is queued behind an earlier one, the bound starts again.
 * So a wait that ends without its signal leaves the exchange with an outcome, and that is how its callers tell the two apart.
 *
 * @param writing - The response on its way out.
 * @param subscribe - Starts listening for the signal, calling its argument when it comes, and returns what stops listening.
 * @returns A promise that resolves when the wait is over: the signal arrived, the bound passed, or the exchange ended.
 */
function waitFor(writing: Writing, subscribe: (signal: () => void) => () => void): Promise<void> {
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
      unsubscribe()
      resolve()
    }
    const onSignal = (): void => {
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
    const unsubscribe = subscribe(onSignal)
    const forget = exchange.onEnd(over)
  })
}

/**
 * Listens for one event of the response.
 *
 * @param writing - The response on its way out.
 * @param event - The event that ends the wait.
 * @returns The subscription {@link waitFor} takes.
 */
function onEvent(writing: Writing, event: 'drain' | 'finish'): (signal: () => void) => () => void {
  const { res } = writing.exchange
  return (signal) => {
    res.on(event, signal)
    return () => void res.removeListener(event, signal)
  }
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
  await waitFor(writing, onEvent(writing, 'drain'))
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
  await waitFor(writing, onEvent(writing, 'finish'))
  // note: a wait that ended without its finish left an outcome behind, and the first cause wins
  writing.exchange.settleOutcome('sent')
}

/**
 * Writes the last chunk of a response without ending it, and waits until the socket has taken it, under the same bound as every wait for the client.
 * A write that fails calls back with its error, and the connection's close that follows ends the exchange, so only a clean callback ends the wait as written.
 *
 * @param writing - The response on its way out.
 * @param chunk - The last bytes of the body, empty when they were all written before.
 * @returns A promise for `true` once the socket took the chunk, and for `false` when the write is over without it.
 *
 * @example Writing the last slice of an answer whose end is held
 * ```typescript
 * if (!(await written(writing, lastSlice))) return // the client stalled or left
 * exchange.complete() // the answer is out: the exchange ends as sent
 * ```
 */
export async function written(writing: Writing, chunk: Uint8Array): Promise<boolean> {
  const { res } = writing.exchange
  let taken = false
  await waitFor(writing, (signal) => {
    let live = true
    res.write(chunk, (error) => {
      if (live && error == null) {
        taken = true
        signal()
      }
    })
    return () => {
      live = false
    }
  })
  return taken && writing.exchange.outcome === null
}
