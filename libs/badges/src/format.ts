import { floor, round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

// note: the metric prefixes of a count, a thousand apart
const PREFIXES = ['k', 'M', 'G', 'T', 'P']

// ref: shields' named colours as its badge-maker 6.0.0 draws them (lib/color.js): red, orange, yellow, yellowgreen, green, brightgreen
const SCALE = { red: '#dd4343', orange: '#ea7233', yellow: '#d8b800', yellowgreen: '#95991a', green: '#67ac09', brightgreen: '#4b0' }

// note: the decimal units of a size, a thousand apart
const UNITS = ['B', 'kB', 'MB', 'GB', 'TB', 'PB']

/**
 * Writes a count as shields writes one: as it is below a thousand, then with a metric prefix, one decimal below ten of the prefix where the
 * decimal is not zero, whole otherwise.
 *
 * @param count - A non-negative safe integer.
 * @returns The count as text.
 *
 * @example Counts of every kind
 * ```typescript
 * [999, 1000, 1200, 12000, 1200000].map(formatCount) // => ['999', '1k', '1.2k', '12k', '1.2M']
 * ```
 */
export function formatCount(count: number): string {
  if (count < 1000) return `${count}`
  let power = 1000
  let index = 0
  while (count >= power * 1000) {
    power *= 1000
    index += 1
  }
  const scaled = count / power
  const tenths = scaled.toFixed(1)
  if (scaled < 10 && !tenths.endsWith('0')) return `${tenths}${PREFIXES[index]}`
  const whole = round(scaled)
  return whole < 1000 ? `${whole}${PREFIXES[index]}` : `1${PREFIXES[index + 1]}`
}

/**
 * Writes a size in bytes in decimal units with three significant digits, as npm and packagephobia write one.
 *
 * @param bytes - A non-negative safe integer.
 * @returns The size as text.
 *
 * @example Sizes of every kind
 * ```typescript
 * [999, 52418, 999600, 29140327].map(formatBytes) // => ['999 B', '52.4 kB', '1.00 MB', '29.1 MB']
 * ```
 */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`
  let power = 1000
  let index = 1
  while (bytes >= power * 999.5) {
    power *= 1000
    index += 1
  }
  return `${(bytes / power).toPrecision(3)} ${UNITS[index]}`
}

/**
 * Writes a share of lines covered, floored to one decimal so that a figure never claims more than was covered: `100%` only when every line
 * is.
 *
 * @param covered - The lines a run executed.
 * @param total - The lines there are; more than zero.
 * @returns The share as text.
 *
 * @example A share short of complete, and a complete one
 * ```typescript
 * [formatCoverage(9839, 10000), formatCoverage(9999, 10000), formatCoverage(7, 7)] // => ['98.3%', '99.9%', '100%']
 * ```
 */
export function formatCoverage(covered: number, total: number): string {
  if (covered === total) return '100%'
  const tenths = floor((covered * 1000) / total)
  return `${floor(tenths / 10)}.${tenths % 10}%`
}

/**
 * The ground of a coverage figure, in shields' colours: red below 50 percent, orange below 80, yellow below 90, yellow-green below 95,
 * green below 100, bright green when every line is covered.
 *
 * @param covered - The lines a run executed.
 * @param total - The lines there are; more than zero.
 * @returns The ground, as a colour.
 *
 * @example A figure in each band
 * ```typescript
 * [coverageGround(49, 100), coverageGround(99, 100), coverageGround(100, 100)] // => ['#dd4343', '#67ac09', '#4b0']
 * ```
 */
export function coverageGround(covered: number, total: number): string {
  if (covered === total) return SCALE.brightgreen
  const share = covered / total
  if (share < 0.5) return SCALE.red
  if (share < 0.8) return SCALE.orange
  if (share < 0.9) return SCALE.yellow
  return share < 0.95 ? SCALE.yellowgreen : SCALE.green
}
