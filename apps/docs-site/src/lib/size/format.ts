import type { SizeHeadline } from './report'
import { abs, round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'

/**
 * The figures of the size pages as text: a size, a share, a change and a day.
 */

/** The decimal units a byte figure is written in. */
const UNITS = ['B', 'kB', 'MB', 'GB'] as const

/** The months a day is written with. */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

/**
 * A size in bytes in decimal units with three significant digits, as npm writes one.
 *
 * @param bytes - A non-negative count
 * @returns The size as text
 *
 * @example
 * ```typescript
 * [999, 52418, 29140327].map(formatSize) // => ['999 B', '52.4 kB', '29.1 MB']
 * ```
 */
export function formatSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`
  let power = 1000
  let index = 1
  while (bytes >= power * 999.5 && index < UNITS.length - 1) {
    power *= 1000
    index += 1
  }
  return `${(bytes / power).toPrecision(3)} ${UNITS[index]}`
}

/**
 * The share one figure is of another, as a whole percentage; a part too small to round to one is written as under one.
 *
 * @param part - The smaller figure
 * @param whole - The figure it is a share of
 * @returns The share, such as `12%`
 *
 * @example
 * ```typescript
 * [formatShare(1, 3), formatShare(1, 400), formatShare(0, 400)] // => ['33%', '<1%', '0%']
 * ```
 */
export function formatShare(part: number, whole: number): string {
  if (part <= 0 || whole <= 0) return '0%'
  const percent = (part / whole) * 100
  return percent < 1 ? '<1%' : `${round(percent)}%`
}

/**
 * The change of a figure from an earlier one, signed, or null where there is nothing to say: no earlier figure, or the same one.
 *
 * @param now - The figure
 * @param before - The earlier figure, or null
 * @param format - How a figure is written
 * @returns The change, such as `+4.78 kB`
 *
 * @example
 * ```typescript
 * [formatChange(1500, 1000, formatSize), formatChange(1000, 1500, formatSize), formatChange(7, 7, formatSize)] // => ['+500 B', '−500 B', null]
 * ```
 */
export function formatChange(now: number, before: number | null, format: (value: number) => string): string | null {
  if (before === null || before === now) return null
  return `${now > before ? '+' : '−'}${format(abs(now - before))}`
}

/**
 * A headline's figure as text: one size, or the smallest entry's to the
 * largest's where a package has several entries that hold code.
 *
 * @param headline - The headline of a report or a listed version
 * @returns The figure as text
 *
 * @example
 * ```typescript
 * headlineText({ kind: 'min', bytes: 326997, smallest: 715 }) // => '715 B – 327 kB'
 * ```
 */
export function headlineText(headline: SizeHeadline): string {
  return headline.smallest === null ? formatSize(headline.bytes) : `${formatSize(headline.smallest)} – ${formatSize(headline.bytes)}`
}

/**
 * A day as the pages write one, read from the date an ISO timestamp opens with.
 *
 * @param iso - An ISO timestamp, or null
 * @returns The day, such as `20 Dec 2026`, or null for a text that opens with no date
 *
 * @example
 * ```typescript
 * formatDay('2026-12-20T00:55:49.815Z') // => '20 Dec 2026'
 * ```
 */
export function formatDay(iso: string | null): string | null {
  const match = iso === null ? null : /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  const month = match === null ? undefined : MONTHS[parseInt(match[2] as string, 10) - 1]
  return match === null || month === undefined ? null : `${parseInt(match[3] as string, 10)} ${month} ${match[1]}`
}
