/**
 * Ctrl-C during the part of `hf push` that runs after the push. The credential helper Git starts
 * leads a process group of its own off Windows, so the terminal's signal does not reach it: the
 * signal is caught, what is in flight is given up on, and the signal is raised again so the
 * process ends as it would have.
 *
 * @module change-requests/interrupt
 */

/** What is asked of the process: to be told of Ctrl-C, to stop being told, and to raise it again. */
export interface InterruptHost {
  /** Calls the listener once, on the next Ctrl-C. */
  readonly once: (listener: () => void) => void
  /** Stops calling the listener. */
  readonly off: (listener: () => void) => void
  /** Raises Ctrl-C again, once nothing listens for it. */
  readonly raise: () => void
}

/** The running process, as an interrupt host. */
export const PROCESS_INTERRUPTS: InterruptHost = {
  once: (listener) => void process.once('SIGINT', listener),
  off: (listener) => void process.off('SIGINT', listener),
  raise: () => void process.kill(process.pid, 'SIGINT'),
}

/**
 * Runs work that is given up on at Ctrl-C: the signal it is handed is aborted, then Ctrl-C is
 * raised again, so the process still ends by it.
 *
 * @param work - The work, handed the signal that Ctrl-C aborts
 * @param host - How Ctrl-C is heard and raised again
 * @returns What the work answered
 *
 * @example Giving the credential lookup up at Ctrl-C
 * ```typescript
 * const code = await untilInterrupted((signal) => openAfterPush({ ...context, credential: (origin) => credentialOf(root, origin, { signal }) }))
 * // => the exit code; at Ctrl-C the helper is ended and the process ends by the signal
 * ```
 */
export async function untilInterrupted<T>(work: (signal: AbortSignal) => Promise<T>, host: InterruptHost = PROCESS_INTERRUPTS): Promise<T> {
  const given = new AbortController()
  const interrupt = (): void => {
    given.abort()
    host.raise()
  }
  host.once(interrupt)
  try {
    return await work(given.signal)
  } finally {
    host.off(interrupt)
  }
}
