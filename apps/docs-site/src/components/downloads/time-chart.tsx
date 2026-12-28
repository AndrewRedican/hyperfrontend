'use client'

import type { DayNumber, Granularity, Period } from '@/lib/download-analytics/calendar'
import type { View } from '@/lib/download-analytics/geometry'
import type { DrawnSeries } from '@/lib/download-analytics/model'
import type { Release } from '@/lib/download-analytics/releases'
import type { DailySeries, Horizon } from '@/lib/download-analytics/series'
import type { Measure } from '@/lib/download-analytics/view'
import type { KeyboardEvent } from 'react'
import type { ChangelogLinks } from './release-rail'
import type { MarkFrame } from './time-chart-marks'
import { formatCompact, formatCount, GRANULARITY_NOUNS, periodLabel } from '@/lib/download-analytics/format'
import { dayAt, panView, timeAxis, valueAxis, xOf, zoomView } from '@/lib/download-analytics/geometry'
import { peakOf, periodAt, periodsInView, releasesByPeriod } from '@/lib/download-analytics/model'
import { clusterReleases } from '@/lib/download-analytics/releases'
import { useId, useMemo, useRef, useState } from 'react'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { ChartNavigator } from './chart-navigator'
import { ChartTooltip } from './chart-tooltip'
import { ReleaseRail } from './release-rail'
import { cumulativeLine, meanLine, ownBars, periodBars, periodLine } from './time-chart-marks'
import { useChartGestures } from './use-chart-gestures'
import { useElementWidth } from './use-element-width'

/** The width below which the chart is laid out for a phone. */
const COMPACT_WIDTH = 520

/** The least distance two release marks may sit apart before they are drawn as one, in pixels. */
const RELEASE_GAP = 26

/** Props for {@link TimeChart}. */
export interface TimeChartProps {
  /** The series to draw: one for a sum, several for packages side by side */
  series: readonly DrawnSeries[]
  /** The daily counts sketched along the navigator */
  overview: DailySeries
  /** Every period of the history at the granularity drawn */
  periods: readonly Period[]
  /** How days are folded */
  granularity: Granularity
  /** Per period or cumulative */
  measure: Measure
  /** The days in view */
  view: View
  /** The first and the last day a view may show */
  bounds: View
  /** How far npm has counted, and how far back it may still revise */
  horizon: Horizon
  /** Called with a new view as it is zoomed or panned */
  onView: (view: View) => void
  /** Called to show the default range again */
  onReset: () => void
  /** Whether the trailing average is drawn */
  average: boolean
  /** The releases to mark, oldest first; empty draws no marks */
  releases: readonly Release[]
  /** Where each package's release history is */
  changelogs: ChangelogLinks
  /** The key of the series singled out, or null */
  isolated: string | null
  /** Whether the value axis is scaled to the singled-out series alone */
  rescale: boolean
  /** What the chart shows, for assistive technology */
  label: string
  /** For each period what is on record as our own fetches, or null where no record exists; absent draws none */
  own?: readonly (number | null)[]
  /** The first day any record of our own fetches exists for */
  ownFrom?: DayNumber | null
}

/**
 * Downloads over time, drawn to be explored.
 *
 * What each period held is drawn as bars for one series and as lines for
 * several; a running total is always a line, over a wash when it is alone. The
 * two are different shapes on purpose: a total only ever rises, and a reader
 * who mistakes it for demand sees growth in a package nobody installed last
 * month. A period not observed whole is hatched or dashed, the days npm may
 * still revise sit on a tinted band, and days npm has not counted are left
 * empty.
 *
 * The view moves by gestures that are all deliberate: drag to zoom to a span,
 * Ctrl or ⌘ with the wheel to zoom about the pointer, a sideways wheel or the
 * strip underneath to pan, two fingers to pinch, a double click to show the
 * default range. With the chart focused the arrow keys read it period by
 * period, Shift with an arrow pans, and plus and minus zoom.
 * @param props - See {@link TimeChartProps}.
 * @returns The chart, its release marks and its navigator.
 * @example
 * ```tsx
 * <TimeChart series={drawn} overview={total} periods={periods} granularity="week" measure="period" view={view} bounds={bounds}
 *   horizon={horizon} onView={setView} onReset={reset} average={false} releases={releases} changelogs={links} isolated={null}
 *   rescale={false} label="Downloads per week, all packages" />
 * ```
 */
export function TimeChart(props: TimeChartProps) {
  const { series, periods, granularity, measure, view, bounds, horizon, onView, onReset, average, releases, isolated } = props
  const frameRef = useRef<HTMLDivElement>(null)
  const surfaceRef = useRef<SVGRectElement>(null)
  const id = useId().replace(/[^0-9A-Za-z]+/g, '')
  const outer = useElementWidth(frameRef, 760)
  const [pointX, setPointX] = useState<number | null>(null)
  const [cursor, setCursor] = useState<number | null>(null)
  const [openRelease, setOpenRelease] = useState<number | null>(null)
  const [pointedRelease, setPointedRelease] = useState<number | null>(null)

  const compact = outer < COMPACT_WIDTH
  const margin = { top: 12, right: compact ? 4 : 12, bottom: 26, left: compact ? 36 : 48 }
  const width = max(80, outer - margin.left - margin.right)
  const height = compact ? 220 : 300

  const brush = useChartGestures(surfaceRef, {
    view,
    bounds,
    width,
    onView: (next) => {
      setCursor(null)
      setOpenRelease(null)
      onView(next)
    },
    onReset,
    onPoint: (x) => {
      setCursor(null)
      setPointX(x)
    },
  })

  const [first, end] = periodsInView(periods, view)
  const cumulative = measure === 'cumulative'
  const scaled = props.rescale && isolated !== null ? series.filter((entry) => entry.key === isolated) : series
  const axis = valueAxis(peakOf(scaled, first, end, cumulative), height, compact ? 3 : 4)
  const ticks = timeAxis(view, width)
  const active = cursor ?? (pointX === null ? -1 : periodAt(periods, dayAt(pointX, view, width)))
  const frame: MarkFrame = { periods, first, end, view, width, height, ceiling: axis.ceiling, frontier: horizon.frontier, active, id }

  const clusters = useMemo(
    () =>
      clusterReleases(
        releases.filter((release) => release.day >= view.from - 1 && release.day <= view.to + 1),
        (day) => xOf(day + 0.5, view, width),
        RELEASE_GAP
      ),
    [releases, view, width]
  )
  const byPeriod = useMemo(() => releasesByPeriod(releases, periods), [releases, periods])
  const guide = pointedRelease ?? openRelease
  const guided = guide === null ? undefined : clusters[guide]

  const activePeriod = active >= first && active < end ? periods[active] : undefined
  const activeX =
    activePeriod === undefined
      ? 0
      : cumulative
        ? xOf(min(activePeriod.end, horizon.frontier) + 1, view, width)
        : (xOf(activePeriod.start, view, width) + xOf(activePeriod.end + 1, view, width)) / 2

  const provisionalFrom = max(0, xOf(horizon.frontier - horizon.revalidationDays + 1, view, width))
  const countedTo = min(width, xOf(horizon.frontier + 1, view, width))

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const span = view.to - view.from + 1
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (step !== 0 && event.shiftKey) onView(panView(view, step * max(1, span / 8), bounds))
    else if (step !== 0) setCursor(min(end - 1, max(first, (cursor ?? (step > 0 ? first - 1 : end)) + step)))
    else if (event.key === 'Home') setCursor(first)
    else if (event.key === 'End') setCursor(end - 1)
    else if (event.key === '+' || event.key === '=') onView(zoomView(view, (view.from + view.to + 1) / 2, 0.7, bounds))
    else if (event.key === '-') onView(zoomView(view, (view.from + view.to + 1) / 2, 1 / 0.7, bounds))
    else if (event.key === '0') onReset()
    else if (event.key === 'Escape') setCursor(null)
    else return
    event.preventDefault()
  }

  const single = series.length === 1 ? series[0] : undefined
  // why: what is ours is a part of one count, so it is only drawn inside the bars of a single series and never against lines or a running total
  const own = single !== undefined && !cumulative ? props.own : undefined
  const recordsAt = props.ownFrom === undefined || props.ownFrom === null ? null : xOf(props.ownFrom, view, width)
  const recordsX = recordsAt !== null && recordsAt > 0 && recordsAt < width ? recordsAt : null
  // why: the series without a colour are the background of a crowded chart, so they are drawn first and the coloured ones over them
  const ordered = single === undefined ? [...series].sort((a, b) => (a.slot === null ? 0 : 1) - (b.slot === null ? 0 : 1)) : series

  return (
    <div className="dl-chart" data-compact={compact} data-several={single === undefined}>
      <div
        ref={frameRef}
        className="dl-chart__frame"
        tabIndex={0}
        role="group"
        aria-label={`${props.label}. Arrow keys read it ${GRANULARITY_NOUNS[granularity]} by ${GRANULARITY_NOUNS[granularity]}; Shift with an arrow pans; plus and minus zoom; zero shows the default range.`}
        onKeyDown={onKeyDown}
        onBlur={() => setCursor(null)}
      >
        <svg width={outer} height={height + margin.top + margin.bottom} className="dl-chart__svg" aria-hidden="true">
          <defs>
            <clipPath id={`${id}-plot`}>
              <rect x={0} y={-6} width={width} height={height + 6} />
            </clipPath>
          </defs>
          <g transform={`translate(${margin.left} ${margin.top})`}>
            {provisionalFrom < countedTo && !cumulative ? (
              <rect
                x={provisionalFrom}
                y={0}
                width={countedTo - provisionalFrom}
                height={height}
                className="dl-band dl-band--provisional"
              />
            ) : null}
            {countedTo < width ? (
              <rect x={max(0, countedTo)} y={0} width={width - max(0, countedTo)} height={height} className="dl-band dl-band--uncounted" />
            ) : null}

            {axis.ticks.map((tick) => (
              <g key={tick.value}>
                <line x1={0} x2={width} y1={tick.y} y2={tick.y} className={tick.value === 0 ? 'dl-axis' : 'dl-grid'} />
                <text x={-8} y={tick.y} className="dl-tick" textAnchor="end" dominantBaseline="middle">
                  {axis.ceiling >= 10_000 ? formatCompact(tick.value) : formatCount(tick.value)}
                </text>
              </g>
            ))}
            {ticks.map((tick) =>
              tick.x < 0 || tick.x > width ? null : (
                <g key={tick.day}>
                  <line x1={tick.x} x2={tick.x} y1={height} y2={height + 4} className="dl-axis" />
                  <text
                    x={tick.x}
                    y={height + 17}
                    className="dl-tick"
                    textAnchor={tick.x < 24 ? 'start' : tick.x > width - 24 ? 'end' : 'middle'}
                  >
                    {tick.label}
                  </text>
                </g>
              )
            )}

            <g clipPath={`url(#${id}-plot)`}>
              {guided === undefined ? null : <line x1={guided.x} x2={guided.x} y1={0} y2={height} className="dl-guide" />}
              {cumulative
                ? ordered.map((entry) => cumulativeLine(entry, frame, isolated !== null && isolated !== entry.key, single !== undefined))
                : single !== undefined
                  ? periodBars(single, frame, average && single.mean.some((value) => value !== null))
                  : ordered.map((entry) => periodLine(entry, frame, isolated !== null && isolated !== entry.key))}
              {own === undefined ? null : ownBars(own, frame)}
              {own === undefined || recordsX === null ? null : (
                <g className="dl-own-start">
                  <line x1={recordsX} x2={recordsX} y1={0} y2={height} />
                  <text x={recordsX + (recordsX > width - 150 ? -6 : 6)} y={10} textAnchor={recordsX > width - 150 ? 'end' : 'start'}>
                    our records begin
                  </text>
                </g>
              )}
              {average && !cumulative ? series.map((entry) => meanLine(entry, frame, isolated !== null && isolated !== entry.key)) : null}
              {activePeriod !== undefined && (cumulative || single === undefined) ? (
                <line x1={activeX} x2={activeX} y1={0} y2={height} className="dl-hairline" />
              ) : null}
              {brush === null ? null : (
                <rect
                  x={min(brush.from, brush.to)}
                  y={0}
                  width={max(1, max(brush.from, brush.to) - min(brush.from, brush.to))}
                  height={height}
                  className="dl-brush"
                />
              )}
            </g>

            <rect ref={surfaceRef} x={0} y={0} width={width} height={height} className="dl-chart__surface" />
          </g>
        </svg>

        {activePeriod === undefined || brush !== null ? null : (
          <ChartTooltip
            series={series}
            index={active}
            granularity={granularity}
            measure={measure}
            average={average}
            releases={byPeriod.get(active) ?? []}
            own={own === undefined ? undefined : (own[active] ?? null)}
            x={margin.left + activeX}
            width={outer}
          />
        )}
        <p className="dl-sr" aria-live="polite">
          {cursor === null || activePeriod === undefined
            ? ''
            : `${periodLabel(activePeriod, granularity)}: ${series
                .map((entry) => {
                  const value = cumulative ? entry.cumulative[active] : entry.buckets[active]?.value
                  return `${entry.label} ${value === null || value === undefined ? 'no data' : formatCount(value)}`
                })
                .join(', ')}`}
        </p>
      </div>

      {releases.length === 0 ? null : (
        <ReleaseRail
          clusters={clusters}
          width={width}
          inset={margin.left}
          open={openRelease}
          onOpen={setOpenRelease}
          onPoint={setPointedRelease}
          changelogs={props.changelogs}
        />
      )}
      <ChartNavigator series={props.overview} view={view} bounds={bounds} width={width} inset={margin.left} onView={onView} />
    </div>
  )
}
