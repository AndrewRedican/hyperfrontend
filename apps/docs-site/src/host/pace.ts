import { STATE_POLL_MS } from './run-state/client'

/** When the run-state service is read next. */
export interface PollPace {
  /** When the next read starts, in epoch milliseconds */
  at: number
  /** The interval between two reads, in milliseconds */
  everyMs: number
}

/**
 * When the service is read next: a fixed interval after the read before it settled, so a slow answer is never abandoned for a new request.
 *
 * @param settledAt - When the read before it answered or failed
 * @returns The next read's time and the interval behind it
 */
export function paceAfter(settledAt: number): PollPace {
  return { at: settledAt + STATE_POLL_MS, everyMs: STATE_POLL_MS }
}
