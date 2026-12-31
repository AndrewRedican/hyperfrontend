import type { TurnContext } from '@hyperfrontend/server'
import type { RetentionSettings } from '../settings'
import type { Records } from './records'

/** What the retention turn works with. */
export interface RetentionOptions {
  /** The records. */
  readonly records: Records
  /** How long each kind is kept. */
  readonly retention: RetentionSettings
  /** The clock, in milliseconds since the epoch. */
  readonly now: () => number
}

/** The most records of each kind one turn removes or changes, so a turn stays short and the next one carries on. */
export const MOST_TRIMMED = 2000

// note: A day, in milliseconds.
const DAY_MS = 86400000

/**
 * Builds the turn that forgets: the ratings and the reports past their days, and the contact address of every report past the contact's
 * days, which keeps the report without it. Each count it removed or changed is annotated on the turn's line, so the operator's log shows
 * the policy being applied without any record's content.
 *
 * @param options - The records, the retention and the clock.
 * @returns The turn of the schedule.
 *
 * @example
 * ```typescript
 * startSchedule({ name: 'retention', everyMs: 3600000, turn: retentionTurn({ records, retention, now }) }, { signal, report })
 * // turn schedule=retention outcome=completed ms=12 failures=0 ratings=0 reports=3 contacts=1
 * ```
 */
export function retentionTurn(options: RetentionOptions): (turn: Pick<TurnContext, 'signal' | 'annotate'>) => Promise<void> {
  const { records, retention, now } = options
  return async ({ signal, annotate }) => {
    const at = now()
    const trimmed = await records.trim(
      {
        ratings: at - retention.ratingsDays * DAY_MS,
        reports: at - retention.reportsDays * DAY_MS,
        contacts: at - retention.contactDays * DAY_MS,
      },
      MOST_TRIMMED,
      signal
    )
    annotate('ratings', trimmed.ratings)
    annotate('reports', trimmed.reports)
    annotate('contacts', trimmed.contacts)
  }
}
