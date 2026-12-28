import type { DayNumber, Granularity, Period } from './calendar'
import type { Change } from './growth'
import { abs, round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { dayOf } from './calendar'

/** Short month names, for labels that have to fit. */
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Full month names, for a label that names a month alone. */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** The minus sign, which lines up with a plus where a hyphen does not. */
const MINUS = '−'

/** What a period of each granularity is called. */
export const GRANULARITY_NOUNS: Readonly<Record<Granularity, string>> = { day: 'day', week: 'week', month: 'month', quarter: 'quarter' }

/** What each granularity is called on its control. */
export const GRANULARITY_LABELS: Readonly<Record<Granularity, string>> = { day: 'Day', week: 'Week', month: 'Month', quarter: 'Quarter' }

/** What a comparison between two periods of each granularity is called. */
export const OVER_LABELS: Readonly<Record<Granularity, string>> = {
  day: 'Day over day',
  week: 'Week over week',
  month: 'Month over month',
  quarter: 'Quarter over quarter',
}

/**
 * The year, the month from zero and the date a day number stands for.
 *
 * @param day - Days since 1970-01-01
 * @returns The three parts
 */
function parts(day: DayNumber): [number, number, number] {
  const text = dayOf(day)
  return [Number(text.slice(0, 4)), Number(text.slice(5, 7)) - 1, Number(text.slice(8, 10))]
}

/**
 * A day as a reader writes it.
 *
 * @param day - Days since 1970-01-01
 * @param withYear - Whether to write the year
 * @returns `Dec 27, 2026`, or `Dec 27` without the year
 *
 * @example
 * ```typescript
 * dayLabel(dayNumber('2026-12-27')) // 'Dec 27, 2026'
 * dayLabel(dayNumber('2026-12-27'), false) // 'Dec 27'
 * ```
 */
export function dayLabel(day: DayNumber, withYear = true): string {
  const [year, month, date] = parts(day)
  return withYear ? `${SHORT_MONTHS[month]} ${date}, ${year}` : `${SHORT_MONTHS[month]} ${date}`
}

/**
 * A span of days as a reader writes it, repeating no month or year the two ends share.
 *
 * @param from - The first day
 * @param to - The last day
 * @returns `Dec 21 – 27, 2026`, `Nov 30 – Dec 6, 2026` or `Dec 28, 2026 – Jan 3, 2027`
 *
 * @example
 * ```typescript
 * spanLabel(dayNumber('2026-12-21'), dayNumber('2026-12-27')) // 'Dec 21 – 27, 2026'
 * ```
 */
export function spanLabel(from: DayNumber, to: DayNumber): string {
  if (from === to) return dayLabel(from)
  const [fromYear, fromMonth, fromDate] = parts(from)
  const [toYear, toMonth, toDate] = parts(to)
  if (fromYear !== toYear) return `${dayLabel(from)} – ${dayLabel(to)}`
  if (fromMonth !== toMonth) return `${dayLabel(from, false)} – ${dayLabel(to)}`
  return `${SHORT_MONTHS[fromMonth]} ${fromDate} – ${toDate}, ${toYear}`
}

/**
 * What a period is called.
 *
 * @param period - The days the label names
 * @param granularity - The fold it belongs to
 * @returns A day, a span of days, `December 2026` or `Q4 2026`
 *
 * @example
 * ```typescript
 * periodLabel({ start: dayNumber('2026-10-01'), end: dayNumber('2026-12-31') }, 'quarter') // 'Q4 2026'
 * ```
 */
export function periodLabel(period: Period, granularity: Granularity): string {
  const [year, month] = parts(period.start)
  if (granularity === 'month') return `${MONTHS[month]} ${year}`
  if (granularity === 'quarter') return `Q${month / 3 + 1} ${year}`
  return spanLabel(period.start, period.end)
}

/**
 * A period in the few characters a table column or an axis has.
 *
 * @param period - The days the label names
 * @param granularity - The fold it belongs to
 * @returns `Dec 27`, `Dec 21` for the week that starts then, `Dec 2026` or `Q4 2026`
 *
 * @example
 * ```typescript
 * shortPeriodLabel({ start: dayNumber('2026-12-01'), end: dayNumber('2026-12-31') }, 'month') // 'Dec 2026'
 * ```
 */
export function shortPeriodLabel(period: Period, granularity: Granularity): string {
  const [year, month] = parts(period.start)
  if (granularity === 'month') return `${SHORT_MONTHS[month]} ${year}`
  if (granularity === 'quarter') return `Q${month / 3 + 1} ${year}`
  return dayLabel(period.start, false)
}

/**
 * A whole number with a separator every three digits.
 *
 * @param count - The figure
 * @returns The figure written out
 *
 * @example
 * ```typescript
 * formatCount(125175) // '125,175'
 * ```
 */
export function formatCount(count: number): string {
  return new Intl.NumberFormat('en').format(count)
}

/**
 * A figure in the compact form an axis or a tile has room for.
 *
 * @param count - The figure
 * @returns `842`, `3.4K` or `1.2M`
 *
 * @example
 * ```typescript
 * formatCompact(125175) // '125.2K'
 * ```
 */
export function formatCompact(count: number): string {
  return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(count)
}

/**
 * A daily mean, with a decimal only where it is small enough for one to matter.
 *
 * @param mean - Downloads a day, averaged over a span
 * @returns `41.3` below a hundred, `1,235` from there up
 *
 * @example
 * ```typescript
 * formatMean(41.286) // '41.3'
 * ```
 */
export function formatMean(mean: number): string {
  return mean < 100 ? new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(mean) : formatCount(round(mean))
}

/**
 * A share of a whole as a percentage.
 *
 * @param share - The share, from 0 to 1
 * @returns `75%`, or `0.4%` below one percent
 *
 * @example
 * ```typescript
 * formatShare(0.7496) // '75%'
 * ```
 */
export function formatShare(share: number): string {
  const percent = share * 100
  return `${percent > 0 && percent < 1 ? round(percent * 10) / 10 : round(percent)}%`
}

/**
 * A signed whole number: a count gained or lost.
 *
 * @param delta - The change
 * @returns `+84`, `−12` or `0`
 *
 * @example
 * ```typescript
 * formatSigned(-12) // '−12'
 * ```
 */
export function formatSigned(delta: number): string {
  if (delta === 0) return '0'
  return `${delta > 0 ? '+' : MINUS}${formatCount(abs(round(delta)))}`
}

/**
 * A signed percentage: growth as a share of what came before.
 *
 * @param ratio - The change as a share of the earlier figure
 * @returns `+25%`, `−4.1%`, with a decimal below ten percent and a multiple from tenfold up
 *
 * @example
 * ```typescript
 * formatRatio(0.25) // '+25%'
 * formatRatio(12.4) // '+12.4×'
 * ```
 */
export function formatRatio(ratio: number): string {
  const sign = ratio > 0 ? '+' : ratio < 0 ? MINUS : ''
  const size = abs(ratio)
  if (size >= 10) return `${sign}${round(size * 10) / 10}×`
  const percent = size * 100
  return `${sign}${percent < 10 ? round(percent * 10) / 10 : round(percent)}%`
}

/**
 * A change in as few words as say it honestly.
 *
 * A change with a percentage is written as one. A change whose baseline is
 * too small or zero is written as a count, and a change that cannot be stated
 * says why in a word instead of showing a dash a reader has to guess at.
 *
 * @param change - A figure set against the one before it
 * @returns `+25%`, `+8`, `new` or `partial`
 *
 * @example
 * ```typescript
 * changeLabel(compare(150, 120)) // '+25%'
 * changeLabel(compare(12, null)) // 'new'
 * ```
 */
export function changeLabel(change: Change): string {
  if (change.ratio !== null) return formatRatio(change.ratio)
  if (change.absolute !== null) return formatSigned(change.absolute)
  return change.basis === 'no-baseline' ? 'new' : 'partial'
}

/**
 * Which way a change points, for the glyph and the tone beside its figure.
 *
 * @param change - A figure set against the one before it
 * @returns `up`, `down`, `flat` for no movement, or `none` where nothing can be stated
 *
 * @example
 * ```typescript
 * changeDirection(compare(150, 120)) // 'up'
 * ```
 */
export function changeDirection(change: Change): 'up' | 'down' | 'flat' | 'none' {
  if (change.absolute === null) return 'none'
  return change.absolute > 0 ? 'up' : change.absolute < 0 ? 'down' : 'flat'
}

/**
 * A package's name without the scope every package here shares.
 *
 * @param packageName - Full npm package name
 * @returns The name after the scope
 *
 * @example
 * ```typescript
 * shortName('@hyperfrontend/features') // 'features'
 * ```
 */
export function shortName(packageName: string): string {
  return packageName.replace(/^@[^/]+\//, '')
}

/** Why a change carries no percentage, or cannot be stated, in the words a reader needs. */
const BASIS_WORDS: Readonly<Record<Change['basis'], string | null>> = {
  comparable: null,
  'zero-baseline': 'from zero, so no percentage',
  'small-baseline': 'too few before to state a percentage',
  'no-baseline': 'nothing to compare with yet',
  incomplete: 'not counted in full yet',
}

/**
 * What stands behind a change that carries no percentage.
 *
 * @param change - A figure set against the one before it
 * @returns The reason in a few words, or null for a change that is comparable as it stands
 *
 * @example
 * ```typescript
 * basisWords(compare(12, 0)) // 'from zero, so no percentage'
 * ```
 */
export function basisWords(change: Change): string | null {
  return BASIS_WORDS[change.basis]
}
