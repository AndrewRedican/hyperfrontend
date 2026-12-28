import type { DayNumber, Period } from './calendar'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { periodDays } from './calendar'

/**
 * One package's daily counts, or the sum of several packages', as the analysis reads them.
 *
 * The counts are consecutive days from `start`. A day before `start` is a day
 * the package was not on npm, which is not a day of zero downloads, and a day
 * past the last count is a day nothing has been observed for yet. Everything
 * below keeps those two apart from a counted zero.
 */
export interface DailySeries {
  /** What the series is called: a package's full name, or a label for a sum */
  readonly name: string
  /** The day of the first count */
  readonly start: DayNumber
  /** One count a day, consecutive from `start` */
  readonly counts: readonly number[]
}

/** What the counts of one period add up to, and how much of the period they cover. */
export interface Bucket {
  /** The period summed */
  readonly period: Period
  /** The sum of the observed days, or null where the period holds no observed day */
  readonly value: number | null
  /** How many of the period's days were observed */
  readonly observed: number
  /** Whether every day of the period was observed, so the value is the period's whole */
  readonly whole: boolean
  /** Whether the period has not ended as far as npm has counted: the value is a part of what the period will hold */
  readonly open: boolean
  /** Whether the series starts inside the period: the value is all there was, of a package that did not exist for the whole of it */
  readonly leading: boolean
  /** Whether a day of the period is recent enough that npm may still revise it */
  readonly provisional: boolean
}

/** The edges of what has been observed, which decide how a bucket is to be read. */
export interface Horizon {
  /** The newest day npm has finished counting */
  readonly frontier: DayNumber
  /** How many days behind the frontier npm may still revise */
  readonly revalidationDays: number
}

/**
 * The last day a series holds a count for.
 *
 * @param series - One package's daily counts, from its first day
 * @returns The day of its last count, one before `start` for a series of no counts
 *
 * @example
 * ```typescript
 * lastDay({ name: 'a', start: 10, counts: [1, 2, 3] }) // 12
 * ```
 */
export function lastDay(series: DailySeries): DayNumber {
  return series.start + series.counts.length - 1
}

/**
 * The sum of a series over a span of days, counting only the days it holds.
 *
 * @param series - One package's daily counts, from its first day
 * @param from - The span's first day
 * @param to - The span's last day, inclusive
 * @returns The sum, zero where the span holds none of its days
 *
 * @example
 * ```typescript
 * sumBetween({ name: 'a', start: 10, counts: [1, 2, 3] }, 11, 20) // 5
 * ```
 */
export function sumBetween(series: DailySeries, from: DayNumber, to: DayNumber): number {
  let sum = 0
  for (let day = max(from, series.start), end = min(to, lastDay(series)); day <= end; day += 1)
    sum += series.counts[day - series.start] ?? 0
  return sum
}

/**
 * How many days of a span a series holds a count for.
 *
 * @param series - One package's daily counts, from its first day
 * @param from - The span's first day
 * @param to - The span's last day, inclusive
 * @returns The number of observed days
 *
 * @example
 * ```typescript
 * observedBetween({ name: 'a', start: 10, counts: [1, 2, 3] }, 11, 20) // 2
 * ```
 */
export function observedBetween(series: DailySeries, from: DayNumber, to: DayNumber): number {
  return max(0, min(to, lastDay(series)) - max(from, series.start) + 1)
}

/**
 * Sum a series into periods, saying of each how much of it was observed.
 *
 * A period with no observed day has no value, rather than a value of zero: a
 * week before a package was published is not a week nobody downloaded it. A
 * period the counts cover only in part keeps the sum of that part and says
 * why it is partial, so a chart can draw it as incomplete and a comparison can
 * leave it out, and neither reads a week still filling as a week of decline.
 *
 * @param series - The daily counts
 * @param periods - The periods to sum into, in order
 * @param horizon - How far npm has counted, and how far back it may still revise
 * @returns One bucket a period
 *
 * @example
 * ```typescript
 * bucketize({ name: 'a', start: 10, counts: [1, 2, 3] }, [{ start: 10, end: 16 }], { frontier: 12, revalidationDays: 7 })
 * // [{ period: { start: 10, end: 16 }, value: 6, observed: 3, whole: false, open: true, leading: false, provisional: true }]
 * ```
 */
export function bucketize(series: DailySeries, periods: readonly Period[], horizon: Horizon): Bucket[] {
  return periods.map((period) => {
    const observed = observedBetween(series, period.start, period.end)
    return {
      period,
      value: observed === 0 ? null : sumBetween(series, period.start, period.end),
      observed,
      whole: observed === periodDays(period),
      open: period.end > horizon.frontier,
      leading: period.start < series.start && period.end >= series.start,
      provisional: period.end > horizon.frontier - horizon.revalidationDays,
    }
  })
}

/**
 * The running total of a series at the end of each period.
 *
 * The total counts from the series' first day, not from the first period
 * given, so a view of the last three months still shows where the total
 * stood when they began. A period before the series starts has no value, and
 * a period past its last count repeats no figure it has not observed.
 *
 * @param series - The daily counts
 * @param periods - The periods, in order
 * @returns The total through each period's last observed day, or null where the period holds no observed day
 *
 * @example
 * ```typescript
 * cumulate({ name: 'a', start: 10, counts: [1, 2, 3] }, [{ start: 10, end: 10 }, { start: 11, end: 12 }]) // [1, 6]
 * ```
 */
export function cumulate(series: DailySeries, periods: readonly Period[]): (number | null)[] {
  const totals: (number | null)[] = []
  let running = 0
  let next = series.start
  for (const period of periods) {
    const until = min(period.end, lastDay(series))
    for (; next <= until; next += 1) running += series.counts[next - series.start] ?? 0
    totals.push(observedBetween(series, period.start, period.end) === 0 ? null : running)
  }
  return totals
}

/**
 * Add several series into one, day by day.
 *
 * A day counts the packages that existed on it: the sum starts with the first
 * of them and ends with the last day any of them was observed. This is a sum
 * of package downloads and nothing more refined; a package that depends on
 * another is counted for both.
 *
 * @param name - What to call the sum
 * @param parts - The series to add
 * @returns The sum, of no counts when there is nothing to add
 *
 * @example
 * ```typescript
 * sumSeries('both', [{ name: 'a', start: 10, counts: [1, 2] }, { name: 'b', start: 11, counts: [5, 5] }])
 * // { name: 'both', start: 10, counts: [1, 7, 5] }
 * ```
 */
export function sumSeries(name: string, parts: readonly DailySeries[]): DailySeries {
  const held = parts.filter((part) => part.counts.length > 0)
  if (held.length === 0) return { name, start: 0, counts: [] }
  const start = held.reduce((first, part) => min(first, part.start), held[0].start)
  const end = held.reduce((last, part) => max(last, lastDay(part)), lastDay(held[0]))
  const counts = new Array<number>(end - start + 1).fill(0)
  for (const part of held) {
    part.counts.forEach((count, index) => {
      counts[part.start - start + index] += count
    })
  }
  return { name, start, counts }
}

/**
 * The trailing mean of a run of buckets: each value averaged with the ones before it.
 *
 * A mean is given only where every bucket of its window is whole. A window
 * that reaches a partial or an unobserved period has no mean, since an average
 * over a week still filling would bend the line down at its end for no reason
 * but the calendar.
 *
 * @param buckets - The buckets, in order
 * @param window - How many buckets a mean covers, the bucket itself included
 * @returns One mean a bucket, null where its window is not whole
 *
 * @example
 * ```typescript
 * rollingMean(buckets, 4) // [null, null, null, 120.5, 131, ...]
 * ```
 */
export function rollingMean(buckets: readonly Bucket[], window: number): (number | null)[] {
  return buckets.map((_, index) => {
    if (index + 1 < window) return null
    let sum = 0
    for (let offset = 0; offset < window; offset += 1) {
      const bucket = buckets[index - offset]
      if (!bucket.whole || bucket.value === null) return null
      sum += bucket.value
    }
    return sum / window
  })
}
