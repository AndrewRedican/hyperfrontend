import type { LineSink } from '../lines/ship'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { errorName, formatEvent } from './events'

/** A sink as the runner uses it: whatever the sink does, no call of these throws and no rejection is left without a handler. */
export interface RunSink {
  /**
   * Hands the sink each line of a text the runner wrote to a stream.
   *
   * @param text - One line or a block, each line closed by a line feed.
   */
  take(text: string): void
  /** Asks the sink to send what it holds. Called once, as the runner exits. */
  flush(): void
  /**
   * Calls back once the flush has ended, however it ended.
   *
   * @param done - What waits for it.
   */
  flushed(done: () => void): void
}

/** What opening a sink gave. */
export interface OpenedSink {
  /** The sink, or one that takes nothing. */
  readonly sink: RunSink
  /** The line that says why there is no sink, when there should have been one, else `null`. */
  readonly fault: string | null
}

/** Stands for no sink: it takes nothing, and its flush has always ended. */
export const NO_SINK: RunSink = /*#__PURE__*/ freeze({
  take: () => undefined,
  flush: () => undefined,
  flushed: (done: () => void) => done(),
})

/**
 * Calls the sink's own code and settles with it, whatever it does.
 *
 * @param run - The call.
 * @returns A promise that resolves once the call returned, threw, or the promise it returned settled.
 */
async function contained(run: () => unknown): Promise<void> {
  try {
    await run()
  } catch {
    // why: a sink is the service's code, or a library's, and its failure must never become a fault of the process it writes for
  }
}

/**
 * Gives what a definition's `lines` returned the runner's shape.
 *
 * @param given - What writes and flushes for the service.
 * @returns The sink with every call contained.
 */
function containedSink(given: LineSink): RunSink {
  let flushing: Promise<void> | null = null
  return freeze({
    take: (text: string) => {
      for (const line of text.split(/\r?\n/)) {
        if (line !== '') {
          void contained(() => given.write(line))
        }
      }
    },
    flush: () => {
      flushing = contained(() => given.flush())
    },
    flushed: (done: () => void) => void flushing?.then(done),
  })
}

/**
 * Opens the sink of a service's lines. Whatever goes wrong, the service goes on without one, and says so in one line.
 *
 * @param open - Calls the definition's `lines`.
 * @returns The sink to write to, and the line to print when there is a fault: the function threw, or returned neither a sink nor `null`.
 *
 * @example A function that throws
 * ```typescript
 * const opened = openSink(() => { throw new RangeError('no') })
 * opened.fault // 'failure code=lines-failed name=RangeError\n'
 * opened.sink.take('started\n') // does nothing
 * ```
 */
export function openSink(open: () => LineSink | null): OpenedSink {
  try {
    const given = open()
    if (given === null) {
      return { sink: NO_SINK, fault: null }
    }
    // why: an async function is the natural mistake, and its rejection would otherwise stop the service as an unhandled one
    void contained(() => given)
    if (typeof given.write !== 'function' || typeof given.flush !== 'function') {
      throw createTypeError('lines must return a sink or null')
    }
    return { sink: containedSink(given), fault: null }
  } catch (error) {
    const event = { type: 'failure', code: 'lines-failed', name: errorName(error), method: null, route: null, path: null } as const
    return { sink: NO_SINK, fault: `${formatEvent(event)}\n` }
  }
}
