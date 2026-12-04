import type { ServiceClock } from '../../service/clock'
import type { FailureEvent, TurnEvent } from '../../service/events'
import type { TurnContext } from '../../service/schedule-options'
import type { Database } from './database'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { kept } from './database'
import { handBackLeases, markDeadLeases } from './jobs-sqlite'

/** Where the sweep and the reaper report: the sink a service gave, behind the filter that leaves out what is not news. */
export type MaintenanceReport = (event: TurnEvent | FailureEvent) => void

/** The name of the schedule that removes expired key-value entries. */
export const SWEEP_SCHEDULE = 'store-sweep'

/** The name of the schedule that returns run-out leases, marks spent jobs dead and removes dead jobs past their retention. */
export const REAPER_SCHEDULE = 'store-reaper'

/** How many rows one batch of a maintenance turn deletes at most, so that no statement holds the write lock for long. */
export const BATCH_ROWS = 500

/** How many batches one maintenance turn runs at most; what is left waits for the next turn. */
export const MOST_BATCHES = 1000

const SWEEP = `DELETE FROM kv WHERE (tenant, key) IN (SELECT tenant, key FROM kv WHERE expires_at IS NOT NULL AND expires_at <= ?1 LIMIT ${BATCH_ROWS})`

const PURGE = `DELETE FROM jobs WHERE seq IN (SELECT seq FROM jobs WHERE ended_at IS NOT NULL AND ended_at <= ?1 LIMIT ${BATCH_ROWS})`

/**
 * Waits one timer of 0 milliseconds on the injected clock, so that requests are served between two batches. An abort of the signal ends the wait at once
 * and leaves no timer on the clock.
 *
 * @param clock - The clock the timer is set on.
 * @param signal - The turn's signal.
 * @returns A promise that resolves when the timer fires or the signal aborts.
 */
function yieldToOthers(clock: ServiceClock, signal: AbortSignal): Promise<void> {
  return createPromise<void>((resolve) => {
    const cut = (): void => {
      clock.clearTimeout(timer)
      resolve()
    }
    const timer = clock.setTimeout(() => {
      signal.removeEventListener('abort', cut)
      resolve()
    }, 0)
    signal.addEventListener('abort', cut, { once: true })
  })
}

/**
 * Runs a deleting statement in batches: again and again until a batch deletes fewer rows than a full one, the signal aborts, or the most batches
 * of one turn have run. Each batch is one statement and one transaction, and between two batches one timer of 0 milliseconds passes on the clock.
 *
 * @param deleteBatch - Deletes at most one batch of rows and answers how many it deleted.
 * @param signal - The turn's signal; an abort ends the loop between two batches.
 * @param clock - The clock the timer between two batches is set on.
 * @returns How many rows were deleted in all.
 *
 * @example Deleting what expired, 500 rows at a time
 * ```typescript
 * const swept = await inBatches(() => database.run('DELETE FROM kv WHERE expires_at <= ?1', database.now()), signal, clock)
 * ```
 */
export async function inBatches(deleteBatch: () => number, signal: AbortSignal, clock: ServiceClock): Promise<number> {
  let deleted = 0
  for (let batches = 1, more = true; more; batches += 1) {
    const rows = deleteBatch()
    deleted += rows
    more = rows >= BATCH_ROWS && batches < MOST_BATCHES
    if (more) {
      await yieldToOthers(clock, signal)
      more = !signal.aborted
    }
  }
  return deleted
}

/**
 * Builds the turn of the expiry sweep: it deletes the key-value entries that have expired, in batches, and annotates `swept` with how many.
 * A turn changes disk use and never an answer, since an expired entry reads as absent whether or not it was swept.
 *
 * @param database - The open database.
 * @param clock - The clock the timer between two batches is set on.
 * @returns The turn, for a schedule.
 *
 * @example The sweep as a schedule
 * ```typescript
 * import { startSchedule } from '@hyperfrontend/server'
 *
 * const sweep = startSchedule({ name: SWEEP_SCHEDULE, everyMs: 60000, turn: sweepTurn(database, clock) }, { clock })
 * ```
 */
export function sweepTurn(database: Database, clock: ServiceClock): (context: TurnContext) => Promise<void> {
  return async ({ signal, annotate }) => {
    const at = database.now()
    annotate('swept', await inBatches(() => database.run(SWEEP, at), signal, clock))
  }
}

/**
 * Builds the turn of the job reaper. In one write transaction it marks dead the jobs whose lease ran out on their last attempt and hands back
 * the others whose lease ran out; then it deletes, in batches, the dead jobs older than their retention. It annotates `dead`, `released` and `purged`.
 *
 * @param database - The open database.
 * @param clock - The clock the timer between two batches is set on.
 * @param deadRetentionMs - How long a dead job's row is kept, in milliseconds.
 * @returns The turn, for a schedule.
 *
 * @example The reaper as a schedule
 * ```typescript
 * import { startSchedule } from '@hyperfrontend/server'
 *
 * const reaper = startSchedule({ name: REAPER_SCHEDULE, everyMs: 60000, turn: reaperTurn(database, clock, 604800000) }, { clock })
 * ```
 */
export function reaperTurn(database: Database, clock: ServiceClock, deadRetentionMs: number): (context: TurnContext) => Promise<void> {
  return async ({ signal, annotate }) => {
    const at = database.now()
    const [dead, released] = database.transaction(() => {
      const marked = markDeadLeases(database, at)
      return kept([marked, handBackLeases(database, at)])
    })
    annotate('dead', dead)
    annotate('released', released)
    annotate('purged', await inBatches(() => database.run(PURGE, at - deadRetentionMs), signal, clock))
  }
}

/**
 * Puts the filter of the maintenance schedules in front of a service's sink. What passes: every failure event, a turn that did not complete,
 * and a reaper's turn that marked a job dead, since a job that died without a worker to say so is news. A completed turn is not.
 *
 * @param report - The sink a service gave, or `undefined` for none.
 * @returns The filtered sink, or `undefined` when nothing is reported.
 *
 * @example Reporting the maintenance of the stores to a service's sink
 * ```typescript
 * const report = maintenanceReport(context.report)
 * // a completed sweep is dropped; `turn schedule=store-reaper outcome=completed ... dead=1` is passed on
 * ```
 */
export function maintenanceReport(report: MaintenanceReport | undefined): MaintenanceReport | undefined {
  if (report === undefined) {
    return undefined
  }
  return (event) => {
    const news =
      event.type === 'failure' ||
      event.outcome !== 'completed' ||
      (event.schedule === REAPER_SCHEDULE && (event.annotations['dead'] as number) > 0)
    if (news) {
      report(event)
    }
  }
}
