import type { Day } from '../npm-downloads/dates'
import { createDate, dateUTC } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { dayToTime, formatDay } from '../npm-downloads/dates'

/** Milliseconds in one calendar day. */
const DAY_MS = 86_400_000

/**
 * A calendar day as a whole number: days since 1970-01-01, UTC.
 *
 * The analysis adds, compares and buckets days constantly, and a number does
 * all three without parsing. The dataset keeps its `YYYY-MM-DD` strings; a
 * day becomes a number where it enters the analysis and a string again where
 * it is shown.
 */
export type DayNumber = number

/** How daily counts are folded into periods. */
export type Granularity = 'day' | 'week' | 'month' | 'quarter'

/** Every granularity, finest first. */
export const GRANULARITIES: readonly Granularity[] = ['day', 'week', 'month', 'quarter']

/** One calendar period: a day, a Monday-to-Sunday week, a month or a quarter. */
export interface Period {
  /** Its first day */
  readonly start: DayNumber
  /** Its last day, inclusive */
  readonly end: DayNumber
}

/**
 * The number of a calendar day.
 *
 * @param day - A `YYYY-MM-DD` day
 * @returns Days since 1970-01-01
 *
 * @example
 * ```typescript
 * dayNumber('1970-01-02') // 1
 * ```
 */
export function dayNumber(day: Day): DayNumber {
  return floor(dayToTime(day) / DAY_MS)
}

/**
 * The calendar day a number stands for.
 *
 * @param value - Days since 1970-01-01
 * @returns The `YYYY-MM-DD` day
 *
 * @example
 * ```typescript
 * dayOf(1) // '1970-01-02'
 * ```
 */
export function dayOf(value: DayNumber): Day {
  return formatDay(value * DAY_MS)
}

/**
 * The year, the month from zero and the date of a day.
 *
 * @param value - Days since 1970-01-01
 * @returns The three parts, in UTC
 */
function partsOf(value: DayNumber): [number, number, number] {
  const date = createDate(value * DAY_MS)
  return [date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()]
}

/**
 * The first day of the period a day falls in.
 *
 * A week starts on Monday and a quarter on the first of January, April, July
 * or October, so every period is one a reader can name.
 *
 * @param day - Any day
 * @param granularity - The fold
 * @returns The period's first day
 *
 * @example
 * ```typescript
 * dayOf(periodStart(dayNumber('2026-09-10'), 'week')) // '2026-09-07'
 * dayOf(periodStart(dayNumber('2026-09-10'), 'quarter')) // '2026-07-01'
 * ```
 */
export function periodStart(day: DayNumber, granularity: Granularity): DayNumber {
  if (granularity === 'day') return day
  // why: day zero, 1970-01-01, was a Thursday, so three days on is the Monday every week is counted from
  if (granularity === 'week') return day - ((((day + 3) % 7) + 7) % 7)
  const [year, month] = partsOf(day)
  return floor(dateUTC(year, granularity === 'month' ? month : month - (month % 3), 1) / DAY_MS)
}

/**
 * The last day of the period that starts on a day.
 *
 * @param start - A period's first day
 * @param granularity - The fold
 * @returns The period's last day, inclusive
 *
 * @example
 * ```typescript
 * dayOf(periodEnd(dayNumber('2026-02-01'), 'month')) // '2026-02-28'
 * ```
 */
export function periodEnd(start: DayNumber, granularity: Granularity): DayNumber {
  if (granularity === 'day') return start
  if (granularity === 'week') return start + 6
  const [year, month] = partsOf(start)
  // why: the first of the month after the period, one day back, is its end whatever its length
  return floor(dateUTC(year, month + (granularity === 'month' ? 1 : 3), 1) / DAY_MS) - 1
}

/**
 * Every period that touches a span of days, in order.
 *
 * Periods are whole: the first may start before the span and the last may end
 * after it, because a week cut at the edge of a view is still that week.
 *
 * @param from - The span's first day
 * @param to - The span's last day
 * @param granularity - The fold
 * @returns The periods, empty when `to` precedes `from`
 *
 * @example
 * ```typescript
 * periodsBetween(dayNumber('2026-09-01'), dayNumber('2026-09-30'), 'month').length // 1
 * ```
 */
export function periodsBetween(from: DayNumber, to: DayNumber, granularity: Granularity): Period[] {
  const periods: Period[] = []
  for (let start = periodStart(from, granularity); start <= to; ) {
    const end = periodEnd(start, granularity)
    periods.push({ start, end })
    start = end + 1
  }
  return periods
}

/**
 * How many days a period spans.
 *
 * @param period - The first and the last day counted, both included
 * @returns Its length in days
 *
 * @example
 * ```typescript
 * periodDays({ start: 10, end: 16 }) // 7
 * ```
 */
export function periodDays(period: Period): number {
  return period.end - period.start + 1
}
