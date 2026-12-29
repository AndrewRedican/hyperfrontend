import type { DayNumber } from '../download-analytics/calendar'
import type { DaySpan, FirstPartySource } from './model'
import { dayNumber } from '../download-analytics/calendar'

/** What each source is, as a reader is told. */
export const SOURCE_LABELS: Readonly<Record<FirstPartySource, string>> = {
  railway: 'Hosted demo containers',
  ci: 'Pipeline installs',
  size: 'Size measurements',
  local: 'A development machine',
}

/** What each source's record is a record of, and what is taken from it. */
export const SOURCE_RULES: Readonly<Record<FirstPartySource, string>> = {
  railway:
    'Every demo is served by a container that starts by installing a published package by name and version. The hosting provider lists every deployment it has made; one that started is one fetch, and one that failed may have fetched before it did.',
  ci: "The pipeline records every task of every run. A task that installs dependencies, or a suite that installs a packed package beside released versions of its peers, fetches the published packages its lockfile or the suite names, unless the machine restored them from a cache. Which machines restore what is read from the workflow's own setup.",
  size: 'Each published version is measured once by downloading its tarball. A version the statistics service holds a report for was fetched once; the one run that measured every older version left a log line for each.',
  local: "A package manager's cache records every tarball it stored and when. One development machine's cache is read.",
}

/** The sources that record on their own, run after run, as opposed to one read by hand. */
export const RECURRING_SOURCES: readonly FirstPartySource[] = ['railway', 'ci', 'size']

/**
 * The first day a source has records for.
 *
 * @param spans - The days the source covers
 * @returns The day, or null for a source with no records
 *
 * @example
 * ```typescript
 * recordsFrom([['2026-12-08', '2026-12-28']]) // the day number of 2026-12-08
 * ```
 */
export function recordsFrom(spans: readonly DaySpan[]): DayNumber | null {
  return spans.length === 0 ? null : dayNumber(spans.map(([from]) => from).sort()[0])
}

/**
 * The first day every recurring source has records for.
 *
 * From this day on, what is left of npm's count is what none of the sources
 * can account for. Before it the remainder also holds whatever a source not
 * yet recording fetched.
 *
 * @param coverage - The days each source covers
 * @returns The day, or null while a recurring source has no records at all
 *
 * @example
 * ```typescript
 * everySourceFrom({ ci: [['2026-12-08', '2026-12-28']], railway: [['2026-07-05', '2026-12-28']], size: [['2026-12-08', '2026-12-28']], local: [] })
 * // the day number of 2026-12-08
 * ```
 */
export function everySourceFrom(coverage: Readonly<Record<FirstPartySource, readonly DaySpan[]>>): DayNumber | null {
  let latest: DayNumber | null = null
  for (const source of RECURRING_SOURCES) {
    const from = recordsFrom(coverage[source])
    if (from === null) return null
    latest = latest === null || from > latest ? from : latest
  }
  return latest
}
