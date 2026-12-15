import type { TurnContext } from '@hyperfrontend/server'
import type { LineStore } from '@hyperfrontend/server/store'
import type { LogsSettings } from '../settings'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { createPromise, promiseRace } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

/** What a trim works with. */
export interface TrimOptions {
  /** The lines. */
  readonly lines: LineStore
  /** The settings, for how much is kept and how many writers share it. */
  readonly settings: LogsSettings
  /** The clock, in milliseconds since the epoch. */
  readonly now: () => number
}

// note: A day, in milliseconds.
const DAY_MS = 86400000

/**
 * Waits for a turn to be told to stop.
 *
 * @param signal - The turn's signal.
 * @returns A promise that resolves once it aborts.
 */
function told(signal: AbortSignal): Promise<void> {
  return createPromise((resolve) => {
    if (signal.aborted) resolve()
    signal.addEventListener('abort', () => resolve(), { once: true })
  })
}

/**
 * Builds the turn that forgets: the lines older than the days the settings keep, and, where more lines are left than the settings keep,
 * each writer's oldest beyond its equal share. A writer that floods therefore pushes out its own history and nobody else's.
 * A turn told to stop ends at once, while the store may still be removing. The next turn then waits for that removal instead of starting
 * one beside it, so two never run at once, and the store's close ends the last.
 *
 * @param options - The lines, the settings and the clock.
 * @returns The turn of the schedule.
 *
 * @example
 * ```typescript
 * startSchedule({ name: 'trim', everyMs: 300000, turn: trimTurn({ lines, settings, now }) }, { signal, report })
 * ```
 */
export function trimTurn(options: TrimOptions): (turn: Pick<TurnContext, 'signal'>) => Promise<void> {
  const { retention, callers } = options.settings
  const share = floor(retention.lines / callers.filter((caller) => caller.role === 'writer').length)
  // how: the removal the store has not finished, which outlives the turn that began it when that turn was told to stop
  let underWay: Promise<number> | undefined
  return async ({ signal }) => {
    underWay ??= options.lines
      .trim({ olderThan: options.now() - retention.days * DAY_MS, most: retention.lines, share })
      .finally(() => (underWay = undefined))
    await promiseRace([underWay, told(signal)])
  }
}
