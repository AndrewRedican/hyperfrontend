import type { DayNumber, Period } from '../download-analytics/calendar'
import type { DailySeries } from '../download-analytics/series'
import type { Day } from '../npm-downloads/dates'
import type { DaySpan, FirstPartyEvent, FirstPartySource, Ledger } from './model'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { entries, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { dayNumber } from '../download-analytics/calendar'
import { FIRST_PARTY_SOURCES } from './model'
import { RECURRING_SOURCES } from './sources'

/** One package's first-party fetches, a figure a day from the ledger's first day. */
export interface WireOwn {
  /** The package's full name */
  readonly name: string
  /** Fetches a record of the fetch itself shows */
  readonly observed: readonly number[]
  /** Fetches a record of something that fetches implies */
  readonly inferred: readonly number[]
  /** The most the same records allow */
  readonly ceiling: readonly number[]
}

/** What one source has on record, over every package the page shows. */
export interface SourceTotal {
  /** How many events the source recorded */
  readonly events: number
  /** The fetches those events support */
  readonly fetches: number
  /** The most those events allow */
  readonly ceiling: number
}

/** The ledger as the page is handed it: per package and day, with how far each source reaches. */
export interface AttributionWire {
  /** When the ledger was last extended, as an ISO-8601 UTC time */
  readonly collectedAt: string
  /** The day the arrays start on, or null for a ledger with no events */
  readonly start: Day | null
  /** The days each source's records are complete for */
  readonly coverage: Readonly<Record<FirstPartySource, readonly DaySpan[]>>
  /** What each source has on record, before any of it is reconciled against npm's counts */
  readonly sources: Readonly<Record<FirstPartySource, SourceTotal>>
  /** Each package with a fetch on record */
  readonly packages: readonly WireOwn[]
}

/**
 * Folds the ledger's events into a figure a day for each package.
 *
 * An event is counted on the UTC day it happened, which is the day npm counts
 * its fetches on. Events after the last day npm has counted are left out:
 * there is nothing to set them against yet.
 *
 * @param ledger - Every fetch on record, and how far each source reaches
 * @param tracked - The packages the page shows
 * @param frontier - The last day npm has counted
 * @returns The ledger packed for the page
 *
 * @example
 * ```typescript
 * packAttribution(readLedger('data/first-party'), names, '2026-12-27').packages.length
 * ```
 */
export function packAttribution(ledger: Ledger, tracked: readonly string[], frontier: Day): AttributionWire {
  const counted = ledger.events.filter((event: FirstPartyEvent) => event.at.slice(0, 10) <= frontier)
  const { collectedAt, coverage } = ledger.manifest
  const sources = fromEntries(
    FIRST_PARTY_SOURCES.map((source): [FirstPartySource, SourceTotal] => [source, sourceTotal(counted, source, tracked)])
  ) as Record<FirstPartySource, SourceTotal>
  if (counted.length === 0) return { collectedAt, start: null, coverage, sources, packages: [] }
  const start = counted.reduce((first, event) => (event.at.slice(0, 10) < first ? event.at.slice(0, 10) : first), frontier)
  const origin = dayNumber(start)
  const length = dayNumber(frontier) - origin + 1
  const packages: WireOwn[] = []
  for (const name of tracked) {
    const observed = new Array<number>(length).fill(0)
    const inferred = new Array<number>(length).fill(0)
    const ceiling = new Array<number>(length).fill(0)
    let any = false
    for (const event of counted) {
      const fetches = event.fetches[name]
      if (fetches === undefined) continue
      const index = dayNumber(event.at.slice(0, 10)) - origin
      if (event.evidence === 'observed') observed[index] += fetches[0]
      else inferred[index] += fetches[0]
      ceiling[index] += fetches[1]
      any = true
    }
    if (any) packages.push({ name, observed, inferred, ceiling })
  }
  return { collectedAt, start, coverage, sources, packages }
}

/**
 * What one source has on record for the packages the page shows.
 *
 * @param events - The events counted
 * @param source - Which of the records the figures are for
 * @param tracked - The packages the page shows
 * @returns Its events, the fetches they support and the most they allow
 */
function sourceTotal(events: readonly FirstPartyEvent[], source: FirstPartySource, tracked: readonly string[]): SourceTotal {
  let count = 0
  let fetches = 0
  let ceiling = 0
  for (const event of events) {
    if (event.source !== source) continue
    const held = tracked.filter((name) => event.fetches[name] !== undefined)
    if (held.length === 0) continue
    count += 1
    for (const name of held) {
      fetches += event.fetches[name][0]
      ceiling += event.fetches[name][1]
    }
  }
  return { events: count, fetches, ceiling }
}

/** The first-party fetches of a scope, reconciled against npm's counts, a figure a day. */
export interface OwnSeries {
  /** The day the arrays start on */
  readonly start: DayNumber
  /** Fetches on record as observed, never more than npm counted that day */
  readonly observed: readonly number[]
  /** Fetches on record as inferred, never more than what npm counted beyond the observed ones */
  readonly inferred: readonly number[]
  /** The most the records allow, never more than npm counted and never less than the two above together */
  readonly ceiling: readonly number[]
  /** Fetches on record beyond what npm counted that day */
  readonly excess: readonly number[]
}

/**
 * The first-party fetches of some packages, each day held to what npm counted for that package.
 *
 * npm's count is the canonical figure, so the records are reconciled to it
 * and never the other way: a package cannot have been fetched by us more
 * often in a day than it was fetched at all. Where the records say more, the
 * difference is kept apart as excess: a sign that a rule infers too much or
 * that a fetch fell on the other side of midnight, and never something to
 * subtract.
 *
 * @param wire - The packed ledger
 * @param packages - The npm counts of the packages in scope
 * @returns The reconciled figures, or null when the ledger holds nothing for the scope
 *
 * @example
 * ```typescript
 * ownSeries(wire, [features])?.inferred // a figure a day from the ledger's first day
 * ```
 */
export function ownSeries(wire: AttributionWire, packages: readonly DailySeries[]): OwnSeries | null {
  if (wire.start === null) return null
  const start = dayNumber(wire.start)
  const held = wire.packages.filter((own) => packages.some((series) => series.name === own.name))
  if (held.length === 0) return null
  const length = held[0].observed.length
  const observed = new Array<number>(length).fill(0)
  const inferred = new Array<number>(length).fill(0)
  const ceiling = new Array<number>(length).fill(0)
  const excess = new Array<number>(length).fill(0)
  for (const own of held) {
    const series = packages.find((entry) => entry.name === own.name) as DailySeries
    for (let index = 0; index < length; index += 1) {
      const counted = series.counts[start + index - series.start] ?? 0
      const seen = min(own.observed[index], counted)
      const implied = min(own.inferred[index], counted - seen)
      observed[index] += seen
      inferred[index] += implied
      ceiling[index] += min(max(own.ceiling[index], seen + implied), counted)
      excess[index] += own.observed[index] + own.inferred[index] - seen - implied
    }
  }
  return { start, observed, inferred, ceiling, excess }
}

/**
 * The first day any source has records for.
 *
 * @param coverage - The days each source covers
 * @returns The day, or null when no source covers any
 *
 * @example
 * ```typescript
 * coveredFrom({ ci: [['2026-12-08', '2026-12-28']], railway: [['2026-07-05', '2026-12-28']], size: [], local: [] }) // the day number of 2026-07-05
 * ```
 */
export function coveredFrom(coverage: AttributionWire['coverage']): DayNumber | null {
  const starts = FIRST_PARTY_SOURCES.flatMap((source) => coverage[source].map(([from]) => from)).sort()
  return starts.length === 0 ? null : dayNumber(starts[0])
}

/**
 * The last day every source that records by itself has read its records through.
 *
 * A day after it is a day one of those sources has not been read for yet, so
 * nothing is said about it: the ledger is extended by a collection, and npm
 * goes on counting between two of them.
 *
 * @param coverage - The days each source covers
 * @returns The day, or null when none of those sources covers any
 *
 * @example
 * ```typescript
 * coveredThrough({ ci: [['2026-12-08', '2026-12-28']], railway: [['2026-07-05', '2026-12-20']], size: [], local: [] }) // the day number of 2026-12-20
 * ```
 */
export function coveredThrough(coverage: AttributionWire['coverage']): DayNumber | null {
  const ends = RECURRING_SOURCES.flatMap((source) => {
    const last = coverage[source].map((span) => span[1]).sort()
    return last.length === 0 ? [] : [last[last.length - 1]]
  }).sort()
  return ends.length === 0 ? null : dayNumber(ends[0])
}

/** What a span of days holds, set against what is on record as ours. */
export interface Attribution {
  /** npm's count over the days any source covers */
  readonly counted: number
  /** Of those, fetches on record as observed */
  readonly observed: number
  /** Of those, fetches on record as inferred */
  readonly inferred: number
  /** The most the records allow to be ours */
  readonly ceiling: number
  /** What is left of npm's count once the observed and the inferred are taken out */
  readonly remainder: number
  /** npm's count over the days in the span before any record or after the last collection: nothing is known about these */
  readonly unknown: number
  /** Fetches on record beyond what npm counted */
  readonly excess: number
  /** The first covered day in the span, or null when none is covered */
  readonly from: DayNumber | null
  /** The last covered day in the span, or null when none is covered */
  readonly to: DayNumber | null
}

/**
 * Sets a span of npm's counts against what is on record as ours.
 *
 * Days before any source has records, and days after the last collection,
 * are not attributed at all, and their downloads are reported apart as
 * unknown: a day with no record is not a day with no first-party fetch.
 *
 * @param series - npm's counts for the scope
 * @param own - The scope's reconciled first-party fetches, or null
 * @param covered - The first day any source has records for, or null
 * @param from - The first day of the span
 * @param to - The last day of the span
 * @param through - The last day the records were read through, or null to hold every later day as read
 * @returns What the span holds
 *
 * @example
 * ```typescript
 * attributeBetween(sum, own, covered, view.from, view.to).remainder
 * ```
 */
export function attributeBetween(
  series: DailySeries,
  own: OwnSeries | null,
  covered: DayNumber | null,
  from: DayNumber,
  to: DayNumber,
  through: DayNumber | null = null
): Attribution {
  let counted = 0
  let observed = 0
  let inferred = 0
  let ceiling = 0
  let unknown = 0
  let excess = 0
  let first: DayNumber | null = null
  let last: DayNumber | null = null
  for (let day = max(from, series.start), end = min(to, series.start + series.counts.length - 1); day <= end; day += 1) {
    const downloads = series.counts[day - series.start] ?? 0
    if (covered === null || day < covered || (through !== null && day > through)) {
      unknown += downloads
      continue
    }
    first = first ?? day
    last = day
    counted += downloads
    if (own === null || day < own.start) continue
    observed += own.observed[day - own.start] ?? 0
    inferred += own.inferred[day - own.start] ?? 0
    ceiling += own.ceiling[day - own.start] ?? 0
    excess += own.excess[day - own.start] ?? 0
  }
  return { counted, observed, inferred, ceiling, remainder: counted - observed - inferred, unknown, excess, from: first, to: last }
}

/**
 * What is on record as ours in each period, for a chart to mark inside its bars.
 *
 * @param own - The scope's reconciled first-party fetches, or null
 * @param covered - The first day any source has records for, or null
 * @param periods - The periods drawn
 * @param through - The last day the records were read through, or null to hold every later day as read
 * @returns For each period the observed and inferred fetches together, or null for a period wholly before any record or after the last collection
 *
 * @example
 * ```typescript
 * ownByPeriod(own, covered, periods)[0] // null: the first week is before any record
 * ```
 */
export function ownByPeriod(
  own: OwnSeries | null,
  covered: DayNumber | null,
  periods: readonly Period[],
  through: DayNumber | null = null
): (number | null)[] {
  return periods.map((period) => {
    if (covered === null || period.end < covered || (through !== null && period.start > through)) return null
    if (own === null) return 0
    let sum = 0
    // why: a period the first record falls inside is attributed from that day on, as the figures beside the chart are
    for (
      let day = max(period.start, own.start, covered), end = min(period.end, own.start + own.observed.length - 1, through ?? period.end);
      day <= end;
      day += 1
    ) {
      sum += own.observed[day - own.start] + own.inferred[day - own.start]
    }
    return sum
  })
}

/**
 * The days a source covers, as a reader writes them.
 *
 * @param spans - The source's spans
 * @returns Each span's two ends as day numbers
 *
 * @example
 * ```typescript
 * spanDays([['2026-12-08', '2026-12-28']]) // [[20795, 20815]]
 * ```
 */
export function spanDays(spans: readonly DaySpan[]): [DayNumber, DayNumber][] {
  return spans.map(([from, to]) => [dayNumber(from), dayNumber(to)])
}

/**
 * Every package's fetches on record for one day, for a reader auditing a figure.
 *
 * @param ledger - Every fetch on record, of any day
 * @param day - The UTC date the fetches happened on
 * @returns The events of that day
 *
 * @example
 * ```typescript
 * eventsOn(ledger, '2026-12-21').filter((event) => event.source === 'size').length
 * ```
 */
export function eventsOn(ledger: Ledger, day: Day): FirstPartyEvent[] {
  return ledger.events.filter((event) => event.at.slice(0, 10) === day && entries(event.fetches).length > 0)
}
