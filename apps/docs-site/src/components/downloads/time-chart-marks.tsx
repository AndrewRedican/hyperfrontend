import type { Period } from '@/lib/download-analytics/calendar'
import type { Point, View } from '@/lib/download-analytics/geometry'
import type { DrawnSeries } from '@/lib/download-analytics/model'
import type { ReactNode } from 'react'
import { areaPath, downsample, linePath, runsOf, xOf } from '@/lib/download-analytics/geometry'
import { max, min, round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** The class that gives a series its colour. */
export type SeriesClass = string

/**
 * The class that gives a series its colour: one of the eight slots, or the neutral.
 *
 * @param slot - The colour slot from 0, or null
 * @returns The class
 *
 * @example
 * ```tsx
 * <g className={seriesClass(series.slot)} />
 * ```
 */
export function seriesClass(slot: number | null): SeriesClass {
  return slot === null ? 'dl-series dl-series--neutral' : `dl-series dl-series--${slot}`
}

/** What every mark of a chart is laid out against. */
export interface MarkFrame {
  /** The periods in play */
  readonly periods: readonly Period[]
  /** The first period in view */
  readonly first: number
  /** One past the last period in view */
  readonly end: number
  /** The days in view */
  readonly view: View
  /** The plot's width in pixels */
  readonly width: number
  /** The plot's height in pixels */
  readonly height: number
  /** The value at the top of the plot */
  readonly ceiling: number
  /** The newest day npm has finished counting */
  readonly frontier: number
  /** The period under the pointer, or -1 */
  readonly active: number
  /** A prefix that keeps the ids of this chart's patterns apart from another chart's */
  readonly id: string
}

/** The thickest a bar is drawn, in pixels: past it the slot's remainder is left as air. */
const BAR_MAX = 24

/** The narrowest slot a period still gets a bar of its own in; below it the periods are drawn as one stepped shape. */
const BAR_MIN_SLOT = 3

/** The narrowest slot a line still marks each of its points in. */
const MARKER_MIN_SLOT = 14

/**
 * How far up the plot a value sits.
 *
 * @param value - The value
 * @param frame - The chart's frame
 * @returns Pixels from the top of the plot
 */
function yOf(value: number, frame: MarkFrame): number {
  return frame.height - (value / frame.ceiling) * frame.height
}

/**
 * A bar with its data end rounded and its baseline square.
 *
 * @param x - Its left edge
 * @param y - Its top
 * @param width - Its width
 * @param baseline - The y it stands on
 * @returns The path data
 */
function barPath(x: number, y: number, width: number, baseline: number): string {
  const radius = min(4, width / 2, max(0, baseline - y))
  const [left, right, top] = [round(x * 10) / 10, round((x + width) * 10) / 10, round(y * 10) / 10]
  return `M${left} ${baseline}V${top + radius}Q${left} ${top} ${left + radius} ${top}H${right - radius}Q${right} ${top} ${right} ${top + radius}V${baseline}Z`
}

/**
 * The id of a series' hatch pattern, of characters a `url()` reference reads without escaping.
 *
 * @param frame - The chart's frame
 * @param series - The series
 * @returns The id
 */
function hatchId(frame: MarkFrame, series: DrawnSeries): string {
  return `${frame.id}-hatch-${series.key.replace(/[^0-9A-Za-z]+/g, '-')}`
}

/**
 * One series as bars: what each period held, each bar standing on the baseline.
 *
 * A period that was not observed whole is drawn hatched, so a week still
 * filling or the week a package was published in reads as a part and not as a
 * short week. Where periods are too narrow for bars of their own they are
 * drawn as one stepped shape, thinned to the plot's pixels with every peak kept.
 *
 * @param series - The series
 * @param frame - The chart's frame
 * @param faded - Whether the bars step back, as under a trailing average
 * @returns The marks
 *
 * @example
 * ```tsx
 * {periodBars(total, frame, false)}
 * ```
 */
export function periodBars(series: DrawnSeries, frame: MarkFrame, faded: boolean): ReactNode {
  const { periods, first, end, view, width, height } = frame
  const slot = first < end ? xOf(periods[first].end + 1, view, width) - xOf(periods[first].start, view, width) : 0
  const className = `${seriesClass(series.slot)} ${faded ? 'dl-marks--faded' : ''}`

  if (slot < BAR_MIN_SLOT) {
    const values = series.buckets.slice(first, end).map((bucket) => bucket.value)
    const runs = runsOf(values, (value, index): Point => ({ x: xOf(periods[first + index].start, view, width), y: yOf(value, frame) })).map(
      (run) => downsample([...run, { x: run[run.length - 1].x + slot, y: run[run.length - 1].y }], round(width))
    )
    return (
      <g key={series.key} className={className}>
        <path d={areaPath(runs, height)} className="dl-bar" />
      </g>
    )
  }

  const gap = slot >= 6 ? 2 : 1
  const barWidth = min(BAR_MAX, max(1, slot - gap))
  return (
    <g key={series.key} className={className}>
      <defs>
        <pattern id={hatchId(frame, series)} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="5" height="5" className="dl-hatch__ground" />
          <rect width="2" height="5" className="dl-hatch__line" />
        </pattern>
      </defs>
      {series.buckets.slice(first, end).map((bucket, offset) => {
        if (bucket.value === null) return null
        const index = first + offset
        const x = xOf(bucket.period.start, view, width) + (slot - barWidth) / 2
        const y = bucket.value === 0 ? height - 1 : min(yOf(bucket.value, frame), height - 1)
        return (
          <path
            key={bucket.period.start}
            d={barPath(x, y, barWidth, height)}
            className={`dl-bar ${index === frame.active ? 'is-active' : ''}`}
            style={bucket.whole ? undefined : { fill: `url(#${hatchId(frame, series)})` }}
          />
        )
      })}
    </g>
  )
}

/**
 * What is on record as our own fetches in each period, drawn inside the bars it is part of.
 *
 * The same shape as the bars and standing on the same baseline, so its height
 * reads against the same axis as the count it is a part of.
 *
 * @param values - For each period what is on record as ours, or null where no record exists
 * @param frame - The chart's frame
 * @returns The marks
 *
 * @example
 * ```tsx
 * {own === null ? null : ownBars(own, frame)}
 * ```
 */
export function ownBars(values: readonly (number | null)[], frame: MarkFrame): ReactNode {
  const { periods, first, end, view, width, height } = frame
  const slot = first < end ? xOf(periods[first].end + 1, view, width) - xOf(periods[first].start, view, width) : 0

  if (slot < BAR_MIN_SLOT) {
    const runs = runsOf(
      values.slice(first, end),
      (value, index): Point => ({ x: xOf(periods[first + index].start, view, width), y: yOf(value, frame) })
    ).map((run) => downsample([...run, { x: run[run.length - 1].x + slot, y: run[run.length - 1].y }], round(width)))
    return (
      <g className="dl-own-marks">
        <path d={areaPath(runs, height)} className="dl-own-bar" />
      </g>
    )
  }

  const barWidth = min(BAR_MAX, max(1, slot - (slot >= 6 ? 2 : 1)))
  return (
    <g className="dl-own-marks">
      {values.slice(first, end).map((value, offset) => {
        if (value === null || value === 0) return null
        const period = periods[first + offset]
        const x = xOf(period.start, view, width) + (slot - barWidth) / 2
        // why: a part too small to draw at this scale is still a part, so it gets the thinnest mark that can be seen
        const y = min(yOf(value, frame), height - 2)
        return (
          <rect
            key={period.start}
            x={round(x * 10) / 10}
            y={round(y * 10) / 10}
            width={round(barWidth * 10) / 10}
            height={round((height - y) * 10) / 10}
            className="dl-own-bar"
          />
        )
      })}
    </g>
  )
}

/**
 * One series as a line through what each period held.
 *
 * The line is solid between two periods observed whole and dashed into a
 * partial one, whose point is drawn hollow: the same statement the hatched
 * bar makes. A period with no observation breaks the line.
 *
 * @param series - The series
 * @param frame - The chart's frame
 * @param dimmed - Whether the series steps back for another that is singled out
 * @returns The marks
 *
 * @example
 * ```tsx
 * {series.map((entry) => periodLine(entry, frame, isolated !== null && isolated !== entry.key))}
 * ```
 */
export function periodLine(series: DrawnSeries, frame: MarkFrame, dimmed: boolean): ReactNode {
  const { periods, first, end, view, width } = frame
  const from = max(0, first - 1)
  const to = min(periods.length, end + 1)
  const centre = (index: number): number => (xOf(periods[index].start, view, width) + xOf(periods[index].end + 1, view, width)) / 2
  const buckets = series.buckets.slice(from, to)
  const solid = runsOf(
    buckets.map((bucket) => (bucket.whole ? bucket.value : null)),
    (value, index): Point => ({ x: centre(from + index), y: yOf(value, frame) })
  ).map((run) => downsample(run, round(width)))

  const dashed: Point[][] = []
  buckets.forEach((bucket, index) => {
    if (bucket.whole || bucket.value === null) return
    const here: Point = { x: centre(from + index), y: yOf(bucket.value, frame) }
    for (const neighbour of [buckets[index - 1], buckets[index + 1]]) {
      if (neighbour === undefined || !neighbour.whole || neighbour.value === null) continue
      const at = from + index + (neighbour === buckets[index - 1] ? -1 : 1)
      dashed.push([{ x: centre(at), y: yOf(neighbour.value, frame) }, here])
    }
  })

  const slot = first < end ? xOf(periods[first].end + 1, view, width) - xOf(periods[first].start, view, width) : 0
  return (
    <g key={series.key} className={`${seriesClass(series.slot)} ${dimmed ? 'dl-marks--dimmed' : ''}`}>
      <path d={linePath(solid)} className="dl-line" />
      <path d={linePath(dashed)} className="dl-line dl-line--partial" />
      {buckets.map((bucket, index) => {
        if (bucket.value === null) return null
        const active = from + index === frame.active
        if (bucket.whole && slot < MARKER_MIN_SLOT && !active) return null
        return (
          <circle
            key={bucket.period.start}
            cx={centre(from + index)}
            cy={yOf(bucket.value, frame)}
            r={active ? 4.5 : 3}
            className={`dl-dot ${bucket.whole ? '' : 'dl-dot--partial'} ${active ? 'is-active' : ''}`}
          />
        )
      })}
    </g>
  )
}

/**
 * One series as its running total: a line that only ever rises, over a wash when it is drawn alone.
 *
 * A point sits at the end of its period, or at the newest day counted for the
 * period still filling, because a total is a figure as of a day and that day
 * is where it belongs.
 *
 * @param series - The series
 * @param frame - The chart's frame
 * @param dimmed - Whether the series steps back for another that is singled out
 * @param washed - Whether the area under the line is filled
 * @returns The marks
 *
 * @example
 * ```tsx
 * {cumulativeLine(total, frame, false, true)}
 * ```
 */
export function cumulativeLine(series: DrawnSeries, frame: MarkFrame, dimmed: boolean, washed: boolean): ReactNode {
  const { periods, first, end, view, width, height, frontier } = frame
  const from = max(0, first - 1)
  const to = min(periods.length, end + 1)
  const at = (index: number): number => xOf(min(periods[index].end, frontier) + 1, view, width)
  const runs = runsOf(series.cumulative.slice(from, to), (value, index): Point => ({ x: at(from + index), y: yOf(value, frame) })).map(
    (run) => downsample(run, round(width))
  )
  const active = frame.active >= from && frame.active < to ? series.cumulative[frame.active] : null
  return (
    <g key={series.key} className={`${seriesClass(series.slot)} ${dimmed ? 'dl-marks--dimmed' : ''}`}>
      {washed ? <path d={areaPath(runs, height)} className="dl-wash" /> : null}
      <path d={linePath(runs)} className="dl-line" />
      {active === null || active === undefined ? null : <circle cx={at(frame.active)} cy={yOf(active, frame)} r={4.5} className="dl-dot" />}
    </g>
  )
}

/**
 * The trailing average of a series, as a line through the centre of each period it has a value for.
 *
 * @param series - The series
 * @param frame - The chart's frame
 * @param dimmed - Whether the series steps back for another that is singled out
 * @returns The line
 *
 * @example
 * ```tsx
 * {average ? meanLine(total, frame, false) : null}
 * ```
 */
export function meanLine(series: DrawnSeries, frame: MarkFrame, dimmed: boolean): ReactNode {
  const { periods, first, end, view, width } = frame
  const from = max(0, first - 1)
  const to = min(periods.length, end + 1)
  const runs = runsOf(
    series.mean.slice(from, to),
    (value, index): Point => ({
      x: (xOf(periods[from + index].start, view, width) + xOf(periods[from + index].end + 1, view, width)) / 2,
      y: yOf(value, frame),
    })
  ).map((run) => downsample(run, round(width)))
  return (
    <g key={`${series.key}-mean`} className={`${seriesClass(series.slot)} ${dimmed ? 'dl-marks--dimmed' : ''}`}>
      <path d={linePath(runs)} className="dl-mean" />
    </g>
  )
}
