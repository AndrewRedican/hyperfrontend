'use client'

import type { Point, View } from '@/lib/download-analytics/geometry'
import type { DailySeries } from '@/lib/download-analytics/series'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { areaPath, clampView, dayAt, downsample, MIN_VIEW_DAYS, xOf } from '@/lib/download-analytics/geometry'
import { useMemo, useRef } from 'react'
import { max, min, round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** The strip's height in pixels. */
const HEIGHT = 36

/** How close to an edge of the window a press must land to take hold of that edge, in pixels. */
const EDGE_REACH = 10

/** Props for {@link ChartNavigator}. */
export interface ChartNavigatorProps {
  /** The daily counts sketched along the strip */
  series: DailySeries
  /** The days in view */
  view: View
  /** The first and the last day a view may show */
  bounds: View
  /** The plot's width in pixels */
  width: number
  /** The space left of the plot, in pixels */
  inset: number
  /** Called with a new view as the window is dragged */
  onView: (view: View) => void
}

/** What a drag along the strip is doing. */
interface Drag {
  /** Which part of the window was taken hold of */
  part: 'window' | 'from' | 'to'
  /** Where the pointer was, in days, when the drag began */
  anchor: number
  /** The view when the drag began */
  view: View
}

/**
 * The whole history as a thin strip under a chart, with the days in view marked as a window on it.
 *
 * The window is the chart's range made visible: dragging it pans, dragging
 * either edge changes how much is shown, and a press outside it moves it
 * there. It is the way to move sideways through time with a mouse or a
 * finger, and it always shows where the view sits in the whole. A keyboard
 * moves the view from the chart itself, so the strip is left out of the tab
 * order.
 * @param props - See {@link ChartNavigatorProps}.
 * @param props.series - The daily counts sketched along the strip
 * @param props.view - The days in view
 * @param props.bounds - The first and the last day a view may show
 * @param props.width - The plot's width
 * @param props.inset - The space left of the plot
 * @param props.onView - Called with a new view as the window is dragged
 * @returns The strip.
 */
export function ChartNavigator({ series, view, bounds, width, inset, onView }: ChartNavigatorProps) {
  const drag = useRef<Drag | null>(null)

  const sketch = useMemo(() => {
    const peak = series.counts.reduce((most, count) => max(most, count), 1)
    const points: Point[] = series.counts.map((count, index) => ({
      x: xOf(series.start + index + 0.5, bounds, width),
      y: HEIGHT - 2 - (count / peak) * (HEIGHT - 6),
    }))
    return areaPath([downsample(points, round(width / 2))], HEIGHT)
  }, [series, bounds, width])

  const left = xOf(view.from, bounds, width)
  const right = xOf(view.to + 1, bounds, width)

  const dayOfEvent = (event: ReactPointerEvent<HTMLDivElement>): number =>
    dayAt(event.clientX - event.currentTarget.getBoundingClientRect().left, bounds, width)

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left
    const day = dayOfEvent(event)
    event.currentTarget.setPointerCapture(event.pointerId)
    if (x < left - EDGE_REACH || x > right + EDGE_REACH) {
      const half = (view.to - view.from) / 2
      const moved = clampView({ from: day - half, to: day + half }, bounds)
      onView(moved)
      drag.current = { part: 'window', anchor: day, view: moved }
      return
    }
    const part =
      x - left < EDGE_REACH && right - left > EDGE_REACH * 3
        ? 'from'
        : right - x < EDGE_REACH && right - left > EDGE_REACH * 3
          ? 'to'
          : 'window'
    drag.current = { part, anchor: day, view }
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const held = drag.current
    if (held === null) return
    const moved = dayOfEvent(event) - held.anchor
    if (held.part === 'window') onView(clampView({ from: held.view.from + moved, to: held.view.to + moved }, bounds))
    else if (held.part === 'from')
      onView({ from: max(bounds.from, min(held.view.from + moved, held.view.to - MIN_VIEW_DAYS + 1)), to: held.view.to })
    else onView({ from: held.view.from, to: min(bounds.to, max(held.view.to + moved, held.view.from + MIN_VIEW_DAYS - 1)) })
  }

  const onPointerEnd = (): void => {
    drag.current = null
  }

  return (
    <div
      className="dl-nav"
      style={{ marginLeft: inset, width, height: HEIGHT }}
      aria-hidden="true"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
    >
      <svg width={width} height={HEIGHT} className="dl-nav__sketch">
        <path d={sketch} />
      </svg>
      <span className="dl-nav__shade" style={{ left: 0, width: max(0, left) }} />
      <span className="dl-nav__shade" style={{ left: right, width: max(0, width - right) }} />
      <span className="dl-nav__window" style={{ left, width: max(2, right - left) }}>
        <span className="dl-nav__grip" />
        <span className="dl-nav__grip" />
      </span>
    </div>
  )
}
