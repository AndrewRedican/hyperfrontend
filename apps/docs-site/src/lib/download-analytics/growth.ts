import type { DayNumber } from './calendar'
import type { Bucket, DailySeries } from './series'
import { lastDay, observedBetween, sumBetween } from './series'

/**
 * The smallest earlier figure a percentage is still stated against.
 *
 * Twelve downloads after four is growth of 200% and of eight downloads, and
 * only the second says anything. Below this baseline the change is given as a
 * count alone. The figure is a judgement, not a statistic: a handful of
 * installs by one machine moves a baseline this small by half.
 */
export const MIN_GROWTH_BASELINE = 20

/** Why a change carries no percentage, or no figure at all. */
export type ChangeBasis =
  /** Both figures are whole and the earlier one is large enough to divide by */
  | 'comparable'
  /** The earlier figure is zero, so there is nothing to divide by */
  | 'zero-baseline'
  /** The earlier figure is under {@link MIN_GROWTH_BASELINE}, so a percentage would overstate it */
  | 'small-baseline'
  /** The earlier period was not observed whole, as for a package published during it */
  | 'no-baseline'
  /** The later period was not observed whole, so it cannot be compared yet */
  | 'incomplete'

/** One figure against the figure before it. */
export interface Change {
  /** The later figure, or null where it was not observed whole */
  readonly current: number | null
  /** The earlier figure, or null where it was not observed whole */
  readonly previous: number | null
  /** The later figure less the earlier one, or null where either is missing */
  readonly absolute: number | null
  /** The change as a share of the earlier figure, 0.25 for a quarter more, or null where a percentage would mislead */
  readonly ratio: number | null
  /** Why the ratio, or the change, is or is not stated */
  readonly basis: ChangeBasis
}

/**
 * Set a figure against the one before it.
 *
 * Growth is stated only between two figures of the same kind: two whole
 * periods. Given a missing figure it says which is missing and states
 * nothing else, so a partial period never reads as a fall and a package's
 * first period never reads as infinite growth.
 *
 * @param current - The later figure, or null where it was not observed whole
 * @param previous - The earlier figure, or null where it was not observed whole
 * @returns The change, with why its percentage is or is not given
 *
 * @example
 * ```typescript
 * compare(150, 120) // { current: 150, previous: 120, absolute: 30, ratio: 0.25, basis: 'comparable' }
 * compare(12, 4).basis // 'small-baseline'
 * compare(12, null).basis // 'no-baseline'
 * ```
 */
export function compare(current: number | null, previous: number | null): Change {
  if (current === null) return { current, previous, absolute: null, ratio: null, basis: 'incomplete' }
  if (previous === null) return { current, previous, absolute: null, ratio: null, basis: 'no-baseline' }
  const absolute = current - previous
  if (previous === 0) return { current, previous, absolute, ratio: null, basis: 'zero-baseline' }
  if (previous < MIN_GROWTH_BASELINE) return { current, previous, absolute, ratio: null, basis: 'small-baseline' }
  return { current, previous, absolute, ratio: absolute / previous, basis: 'comparable' }
}

/**
 * The value of a bucket as a comparison may use it.
 *
 * @param bucket - The bucket, or nothing where there is none
 * @returns Its value where the whole period was observed, or null
 */
function wholeValue(bucket: Bucket | undefined): number | null {
  return bucket !== undefined && bucket.whole ? bucket.value : null
}

/**
 * Each period against the period before it: week over week, month over month, quarter over quarter.
 *
 * @param buckets - Consecutive periods of one granularity, in order
 * @returns One change a bucket; the first has no period before it
 *
 * @example
 * ```typescript
 * periodOverPeriod(weeks).at(-2)?.ratio // 0.12, the last whole week against the one before
 * ```
 */
export function periodOverPeriod(buckets: readonly Bucket[]): Change[] {
  return buckets.map((bucket, index) => compare(wholeValue(bucket), wholeValue(buckets[index - 1])))
}

/** A change between two whole periods, with where the later one sits. */
export interface LatestChange {
  /** The later period's place among the periods read */
  index: number
  /** The later period set against the one before it */
  change: Change
}

/**
 * The newest change both of whose periods are whole, with where it sits.
 *
 * The period still filling is skipped, so "this week against last" is always
 * the last two finished weeks.
 *
 * @param buckets - Consecutive periods of one granularity, in order
 * @returns The index of the later period and its change, or null where no two whole periods stand together
 *
 * @example
 * ```typescript
 * latestChange(weeks)?.change.absolute // 84
 * ```
 */
export function latestChange(buckets: readonly Bucket[]): LatestChange | null {
  const changes = periodOverPeriod(buckets)
  for (let index = changes.length - 1; index > 0; index -= 1) {
    const change = changes[index]
    if (change.current !== null && change.previous !== null) return { index, change }
  }
  return null
}

/**
 * The last so-many days against the same number of days before them.
 *
 * A trailing window ends on the frontier, so it is whole wherever the series
 * reaches back far enough. A package first counted inside the window has its
 * whole history in it: that is its figure, and it has nothing before to be
 * compared with. A series that stops short of the frontier has no current
 * figure at all.
 *
 * @param series - The daily counts
 * @param frontier - The newest day npm has finished counting
 * @param days - The length of the window
 * @returns The change between the two windows
 *
 * @example
 * ```typescript
 * trailingChange(series, frontier, 30).ratio // 0.4: the last 30 days against the 30 before
 * ```
 */
export function trailingChange(series: DailySeries, frontier: DayNumber, days: number): Change {
  const from = frontier - days + 1
  const observed = observedBetween(series, from, frontier)
  const reaches = lastDay(series) >= frontier
  const current = reaches && (observed === days || (observed > 0 && series.start > from)) ? sumBetween(series, from, frontier) : null
  const previous = observedBetween(series, from - days, from - 1) === days ? sumBetween(series, from - days, from - 1) : null
  return compare(current, previous)
}

/**
 * The downloads of the last so-many days, whatever part of them the series covers.
 *
 * @param series - The daily counts
 * @param frontier - The newest day npm has finished counting
 * @param days - The length of the window
 * @returns The sum of the observed days in the window
 *
 * @example
 * ```typescript
 * trailingTotal(series, frontier, 30) // 5889
 * ```
 */
export function trailingTotal(series: DailySeries, frontier: DayNumber, days: number): number {
  return sumBetween(series, frontier - days + 1, frontier)
}
