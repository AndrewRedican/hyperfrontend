import type { DayNumber } from './calendar'
import { ceil, floor, log10, max, min, pow, round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { periodsBetween } from './calendar'
import { dayLabel, shortPeriodLabel } from './format'

/** The days a chart shows, as a span that may start and end part-way through a day while it is dragged. */
export interface View {
  /** The first day in view */
  readonly from: number
  /** The last day in view, inclusive */
  readonly to: number
}

/** The fewest days a view may be zoomed down to. */
export const MIN_VIEW_DAYS = 7

/** One tick of a value axis. */
export interface ValueTick {
  /** The value the tick stands for */
  readonly value: number
  /** Where it sits, in pixels from the top of the plot */
  readonly y: number
}

/** A value axis: where its top stands and the ticks beneath it. */
export interface ValueAxis {
  /** The value at the top of the plot */
  readonly ceiling: number
  /** The ticks, from zero up */
  readonly ticks: readonly ValueTick[]
}

/** One tick of a time axis. */
export interface TimeTick {
  /** The day the tick stands on */
  readonly day: DayNumber
  /** Where it sits, in pixels from the left of the plot */
  readonly x: number
  /** What it says */
  readonly label: string
}

/** A point of a line, in pixels. */
export interface Point {
  /** From the left of the plot */
  readonly x: number
  /** From the top of the plot */
  readonly y: number
}

/**
 * Where a moment sits along the plot.
 *
 * A day occupies the width from its own position to the next day's, so the
 * last day in view ends exactly at the plot's right edge.
 *
 * @param day - The moment, in days; a whole number is the start of that day
 * @param view - The days in view
 * @param width - The plot's width in pixels
 * @returns Pixels from the left of the plot
 *
 * @example
 * ```typescript
 * xOf(15, { from: 10, to: 19 }, 500) // 250
 * ```
 */
export function xOf(day: number, view: View, width: number): number {
  return ((day - view.from) / (view.to - view.from + 1)) * width
}

/**
 * The moment a position along the plot stands for.
 *
 * @param x - Pixels from the left of the plot
 * @param view - The days in view
 * @param width - The plot's width in pixels
 * @returns The moment, in days
 *
 * @example
 * ```typescript
 * dayAt(250, { from: 10, to: 19 }, 500) // 15
 * ```
 */
export function dayAt(x: number, view: View, width: number): number {
  return view.from + (x / width) * (view.to - view.from + 1)
}

/**
 * Hold a view inside the days there is data for, keeping its length where it can.
 *
 * @param view - The view asked for
 * @param bounds - The first and the last day a view may show
 * @returns The view, moved back inside the bounds and no shorter than {@link MIN_VIEW_DAYS} where the bounds allow
 *
 * @example
 * ```typescript
 * clampView({ from: -5, to: 20 }, { from: 0, to: 100 }) // { from: 0, to: 25 }
 * ```
 */
export function clampView(view: View, bounds: View): View {
  const whole = bounds.to - bounds.from
  const length = min(max(view.to - view.from, min(MIN_VIEW_DAYS - 1, whole)), whole)
  const from = min(max(view.from, bounds.from), bounds.to - length)
  return { from, to: from + length }
}

/**
 * Zoom a view about a fixed moment, as a wheel or a pinch does.
 *
 * @param view - The current view
 * @param anchor - The moment that stays where it is, in days
 * @param factor - How much longer the view becomes: under one zooms in, over one zooms out
 * @param bounds - The first and the last day a view may show
 * @returns The zoomed view, held inside the bounds
 *
 * @example
 * ```typescript
 * zoomView({ from: 0, to: 99 }, 50, 0.5, { from: 0, to: 99 }) // { from: 25, to: 74.5 }
 * ```
 */
export function zoomView(view: View, anchor: number, factor: number, bounds: View): View {
  const from = anchor - (anchor - view.from) * factor
  const to = anchor + (view.to + 1 - anchor) * factor - 1
  return clampView({ from, to }, bounds)
}

/**
 * Move a view sideways by a number of days.
 *
 * @param view - The current view
 * @param days - How far to move it, later when positive
 * @param bounds - The first and the last day a view may show
 * @returns The moved view, stopped at the bounds
 *
 * @example
 * ```typescript
 * panView({ from: 10, to: 19 }, 100, { from: 0, to: 50 }) // { from: 41, to: 50 }
 * ```
 */
export function panView(view: View, days: number, bounds: View): View {
  return clampView({ from: view.from + days, to: view.to + days }, bounds)
}

/**
 * A step between ticks that a person would choose: one, two or five times a power of ten.
 *
 * @param span - The range the ticks cover
 * @param count - How many steps are wanted, roughly
 * @returns The step, never under one
 */
function niceStep(span: number, count: number): number {
  const raw = span / max(1, count)
  if (raw <= 1) return 1
  const magnitude = pow(10, floor(log10(raw)))
  const scaled = raw / magnitude
  return (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10) * magnitude
}

/**
 * Lay out a value axis from zero to a round figure above the largest value.
 *
 * Downloads are counts, so the axis starts at zero and every tick is a whole
 * number; a peak of three gets ticks at 0 to 3, not at halves.
 *
 * @param peak - The largest value drawn
 * @param height - The plot's height in pixels
 * @param count - How many steps are wanted above zero, roughly
 * @returns The ceiling and the ticks
 *
 * @example
 * ```typescript
 * valueAxis(84, 200, 5).ticks.map((tick) => tick.value) // [0, 20, 40, 60, 80, 100]
 * ```
 */
export function valueAxis(peak: number, height: number, count: number): ValueAxis {
  const step = niceStep(max(peak, 1), count)
  const ceiling = max(step, ceil(peak / step) * step)
  const ticks: ValueTick[] = []
  for (let value = 0; value <= ceiling; value += step) ticks.push({ value, y: height - (value / ceiling) * height })
  return { ceiling, ticks }
}

/** The fewest pixels two labels of a time axis may sit apart. */
const TIME_TICK_GAP = 72

/**
 * Lay out a time axis: ticks on the days a reader counts by, as many as fit.
 *
 * The unit steps up with the span, from days through Mondays and the first of
 * each month to the first of each quarter and of each year, and a unit too
 * dense for the width is thinned to every second, third or sixth of its
 * ticks. A year is written on the first tick and wherever it changes.
 *
 * @param view - The days in view
 * @param width - The plot's width in pixels
 * @returns The ticks inside the view, left to right
 *
 * @example
 * ```typescript
 * timeAxis({ from: dayNumber('2026-01-01'), to: dayNumber('2026-12-31') }, 720).map((tick) => tick.label)
 * // ['Jan 2026', 'Mar', 'May', 'Jul', 'Sep', 'Nov']
 * ```
 */
export function timeAxis(view: View, width: number): TimeTick[] {
  const span = view.to - view.from + 1
  const room = max(1, floor(width / TIME_TICK_GAP))
  const from = ceil(view.from)
  const to = floor(view.to)
  const plans = [
    { granularity: 'day', days: 1, steps: [1, 2] },
    { granularity: 'week', days: 7, steps: [1, 2] },
    { granularity: 'month', days: 30.44, steps: [1, 2, 3, 6] },
    { granularity: 'quarter', days: 91.31, steps: [4, 8, 20, 40] },
  ] as const
  for (const plan of plans) {
    for (const step of plan.steps) {
      if (span / (plan.days * step) > room && !(plan.granularity === 'quarter' && step === 40)) continue
      const starts = periodsBetween(from, to, plan.granularity).filter((period) => period.start >= from)
      // why: thinning counts from the calendar and not from the view's edge, so the ticks stay on the same days while the view is dragged
      const kept = starts.filter((period) => ordinal(period.start, plan.granularity) % step === 0)
      let year = ''
      return kept.map((period) => {
        const text = dayLabel(period.start)
        const sameYear = text.slice(-4) === year
        year = text.slice(-4)
        return { day: period.start, x: xOf(period.start, view, width), label: tickLabel(period.start, plan.granularity, step, !sameYear) }
      })
    }
  }
  return []
}

/**
 * Where a period sits in the count of periods of its kind, so thinning keeps the same ones at every view.
 *
 * @param start - The period's first day
 * @param granularity - Its kind
 * @returns Its number: days and weeks from the epoch, months and quarters from year zero
 */
function ordinal(start: DayNumber, granularity: 'day' | 'week' | 'month' | 'quarter'): number {
  if (granularity === 'day') return start
  if (granularity === 'week') return floor((start + 3) / 7)
  const text = dayLabel(start)
  const months =
    Number(text.slice(-4)) * 12 +
    ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(text.slice(0, 3))
  return granularity === 'month' ? months : floor(months / 3)
}

/**
 * What a tick says.
 *
 * @param start - The day the tick stands on
 * @param granularity - The unit the axis counts by
 * @param step - How many of that unit lie between two ticks
 * @param withYear - Whether the year changed since the tick before
 * @returns The day or the month it stands on, or the year alone where quarters are ticked a year or more apart
 */
function tickLabel(start: DayNumber, granularity: 'day' | 'week' | 'month' | 'quarter', step: number, withYear: boolean): string {
  if (granularity === 'day' || granularity === 'week') return dayLabel(start, withYear)
  const month = shortPeriodLabel({ start, end: start }, 'month')
  if (granularity === 'quarter' && step >= 4) return month.slice(-4)
  return withYear ? month : month.slice(0, 3)
}

/**
 * Thin a long run of points to what a plot of a given width can show, keeping every peak and every trough.
 *
 * The run is cut into as many columns as there are pixels, and each column
 * keeps its first, its lowest, its highest and its last point, in order. A
 * spike of one day among thousands therefore still reaches its height. Only
 * the drawing is thinned: every figure a reader is shown is read from the
 * data, never from the thinned line.
 *
 * @param points - The points, left to right
 * @param columns - How many columns to keep points for
 * @returns The points kept, a subset in the same order; every point where there are few enough already
 *
 * @example
 * ```typescript
 * downsample(tenThousandPoints, 800).length // at most 3,200
 * ```
 */
export function downsample<P extends Point>(points: readonly P[], columns: number): P[] {
  if (columns < 1 || points.length <= columns * 4) return [...points]
  const kept: P[] = []
  const size = points.length / columns
  for (let column = 0; column < columns; column += 1) {
    const start = floor(column * size)
    const end = min(points.length, floor((column + 1) * size))
    if (end <= start) continue
    let low = start
    let high = start
    for (let index = start + 1; index < end; index += 1) {
      // note: y grows downward, so the highest value is the smallest y
      if (points[index].y > points[low].y) low = index
      if (points[index].y < points[high].y) high = index
    }
    for (const index of [...createSet([start, min(low, high), max(low, high), end - 1])].sort((a, b) => a - b)) kept.push(points[index])
  }
  return kept
}

/**
 * Write a line through runs of points as an SVG path.
 *
 * Each run is drawn separately and nothing joins two of them, so a stretch
 * with no data is a break in the line and never a stroke drawn across it.
 *
 * @param runs - The runs, each left to right
 * @returns The path data, empty for no points
 *
 * @example
 * ```typescript
 * linePath([[{ x: 0, y: 10 }, { x: 5, y: 4 }]]) // 'M0 10L5 4'
 * ```
 */
export function linePath(runs: readonly (readonly Point[])[]): string {
  return runs
    .filter((run) => run.length > 0)
    .map((run) => run.map((point, index) => `${index === 0 ? 'M' : 'L'}${round(point.x * 10) / 10} ${round(point.y * 10) / 10}`).join(''))
    .join('')
}

/**
 * Write the area between runs of points and the baseline as an SVG path.
 *
 * @param runs - The runs, each left to right
 * @param baseline - The y of the baseline
 * @returns The path data, one closed shape a run
 *
 * @example
 * ```typescript
 * areaPath([[{ x: 0, y: 10 }, { x: 5, y: 4 }]], 20) // 'M0 10L5 4L5 20L0 20Z'
 * ```
 */
export function areaPath(runs: readonly (readonly Point[])[], baseline: number): string {
  return runs
    .filter((run) => run.length > 0)
    .map((run) => `${linePath([run])}L${round(run[run.length - 1].x * 10) / 10} ${baseline}L${round(run[0].x * 10) / 10} ${baseline}Z`)
    .join('')
}

/**
 * Split a run of maybe-missing values into the stretches that have data.
 *
 * @param values - One value a position, null where there is none
 * @param place - Where a value at a position is drawn
 * @returns The runs of consecutive points, in order
 *
 * @example
 * ```typescript
 * runsOf([1, null, 3], (value, index) => ({ x: index, y: value })).length // 2
 * ```
 */
export function runsOf<P extends Point>(values: readonly (number | null)[], place: (value: number, index: number) => P): P[][] {
  const runs: P[][] = []
  let open: P[] | null = null
  values.forEach((value, index) => {
    if (value === null) {
      open = null
      return
    }
    if (open === null) {
      open = []
      runs.push(open)
    }
    open.push(place(value, index))
  })
  return runs
}
