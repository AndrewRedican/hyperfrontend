import type { DayNumber, Granularity, Period } from './calendar'
import type { View } from './geometry'
import type { Release } from './releases'
import type { Bucket, DailySeries, Horizon } from './series'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { bucketize, cumulate, rollingMean } from './series'

/** The key of the series that stands for every package added together. */
export const TOTAL_KEY = 'total'

/**
 * How many periods the trailing average of each granularity covers, the period itself included.
 *
 * A week of days, a month of weeks and a quarter of months: each is the next
 * unit up, which is the span over which a reader expects the finer one to
 * even out. Quarters have no average: four of them is a year, and the page
 * has no fold coarser than a quarter to read it against.
 */
export const MEAN_WINDOWS: Readonly<Record<Granularity, number | null>> = { day: 7, week: 4, month: 3, quarter: null }

/** One series as a chart draws it: its counts folded to the periods in play. */
export interface DrawnSeries {
  /** A package's full name, or {@link TOTAL_KEY} */
  readonly key: string
  /** What the series is called beside its mark */
  readonly label: string
  /** Its colour slot from 0, or null for the neutral a sum and an uncoloured package wear */
  readonly slot: number | null
  /** The daily counts it was folded from */
  readonly daily: DailySeries
  /** What each period held */
  readonly buckets: readonly Bucket[]
  /** The running total at the end of each period */
  readonly cumulative: readonly (number | null)[]
  /** The trailing average of each period, or nothing where the granularity has none */
  readonly mean: readonly (number | null)[]
}

/**
 * Fold a daily series to the periods a chart draws.
 *
 * @param daily - The daily counts
 * @param label - What to call the series
 * @param slot - Its colour slot, or null
 * @param periods - The periods in play, in order
 * @param granularity - The fold the periods are of
 * @param horizon - How far npm has counted, and how far back it may still revise
 * @returns The series, folded
 *
 * @example
 * ```typescript
 * drawSeries(features, 'features', 0, periodsBetween(bounds.from, bounds.to, 'week'), 'week', horizon)
 * ```
 */
export function drawSeries(
  daily: DailySeries,
  label: string,
  slot: number | null,
  periods: readonly Period[],
  granularity: Granularity,
  horizon: Horizon
): DrawnSeries {
  const buckets = bucketize(daily, periods, horizon)
  const window = MEAN_WINDOWS[granularity]
  return {
    key: daily.name,
    label,
    slot,
    daily,
    buckets,
    cumulative: cumulate(daily, periods),
    mean: window === null ? buckets.map(() => null) : rollingMean(buckets, window),
  }
}

/**
 * The first and one past the last period that touch a view.
 *
 * @param periods - The periods in play, in order
 * @param view - The days in view
 * @returns The range of indexes to draw, empty where no period is in view
 *
 * @example
 * ```typescript
 * const [first, end] = periodsInView(periods, view)
 * periods.slice(first, end)
 * ```
 */
export function periodsInView(periods: readonly Period[], view: View): [number, number] {
  let first = 0
  while (first < periods.length && periods[first].end < view.from) first += 1
  let end = periods.length
  while (end > first && periods[end - 1].start > view.to) end -= 1
  return [first, end]
}

/**
 * The period a moment falls in.
 *
 * @param periods - The periods in play, in order and touching
 * @param day - The moment, in days
 * @returns The index of its period, or -1 where it falls outside them all
 *
 * @example
 * ```typescript
 * periodAt(periods, dayAt(pointerX, view, width))
 * ```
 */
export function periodAt(periods: readonly Period[], day: number): number {
  let low = 0
  let high = periods.length - 1
  while (low <= high) {
    const middle = (low + high) >> 1
    if (day < periods[middle].start) high = middle - 1
    else if (day >= periods[middle].end + 1) low = middle + 1
    else return middle
  }
  return -1
}

/**
 * The largest value a set of series reaches over a run of periods, for scaling a value axis.
 *
 * @param series - The series drawn
 * @param first - The first period in view
 * @param end - One past the last period in view
 * @param cumulative - Whether the running totals are drawn instead of what each period held
 * @returns The peak, zero where nothing has a value
 *
 * @example
 * ```typescript
 * peakOf(series, first, end, false) // 5943
 * ```
 */
export function peakOf(series: readonly DrawnSeries[], first: number, end: number, cumulative: boolean): number {
  let peak = 0
  for (const entry of series) {
    for (let index = first; index < end; index += 1) {
      const value = cumulative ? entry.cumulative[index] : entry.buckets[index]?.value
      if (value !== null && value !== undefined) peak = max(peak, value)
    }
  }
  return peak
}

/**
 * The releases that fall in each period, by the period's index.
 *
 * @param releases - The releases, oldest first
 * @param periods - The periods in play, in order and touching
 * @returns The releases of each period that has any
 *
 * @example
 * ```typescript
 * releasesByPeriod(releases, weeks).get(44)?.length // how many versions were published that week
 * ```
 */
export function releasesByPeriod(releases: readonly Release[], periods: readonly Period[]): Map<number, Release[]> {
  const grouped = createMap<number, Release[]>()
  for (const release of releases) {
    const index = periodAt(periods, release.day)
    if (index === -1) continue
    const held = grouped.get(index)
    if (held === undefined) grouped.set(index, [release])
    else held.push(release)
  }
  return grouped
}

/**
 * The days of a view as whole numbers, for anything that counts days.
 *
 * @param view - The days in view, which may start or end part-way through a day
 * @param horizon - How far npm has counted
 * @returns The first and the last whole day in view that npm has counted
 *
 * @example
 * ```typescript
 * countedDays({ from: 10.4, to: 30.2 }, { frontier: 25, revalidationDays: 7 }) // [10, 25]
 * ```
 */
export function countedDays(view: View, horizon: Horizon): [DayNumber, DayNumber] {
  return [max(0, min(view.from, view.to) | 0), min(view.to | 0, horizon.frontier)]
}
