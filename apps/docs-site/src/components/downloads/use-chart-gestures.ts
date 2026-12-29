'use client'

import type { View } from '@/lib/download-analytics/geometry'
import type { RefObject } from 'react'
import { clampView, dayAt, panView, zoomView } from '@/lib/download-analytics/geometry'
import { useEffect, useRef, useState } from 'react'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { abs, ceil, exp, floor, hypot, max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** How far a pointer must travel before a press becomes a drag, in pixels. */
const DRAG_THRESHOLD = 6

/** How fast a wheel zooms: the exponent applied to each pixel of wheel travel. */
const WHEEL_ZOOM_RATE = 0.0015

/** What the gestures of a chart need to know and to report. */
export interface ChartGestureOptions {
  /** The days in view */
  view: View
  /** The first and the last day a view may show */
  bounds: View
  /** The plot's width in pixels */
  width: number
  /** Called with a new view as a gesture moves */
  onView: (view: View) => void
  /** Called to show everything again */
  onReset: () => void
  /** Called with the pointer's position along the plot, or null when it leaves */
  onPoint: (x: number | null) => void
}

/** A span being dragged out along the plot, in pixels from its left. */
export interface Brush {
  /** Where the drag began */
  readonly from: number
  /** Where the pointer is */
  readonly to: number
}

/** Where a touch gesture stood when its fingers last changed. */
interface TouchStart {
  /** The view at that moment */
  view: View
  /** The mean position of the fingers */
  middle: number
  /** The distance between two fingers, or zero for one */
  spread: number
  /** Whether a single finger has moved far enough sideways to be dragging the view */
  panning: boolean
}

/**
 * The gestures that move a chart through time.
 *
 * Every one of them is deliberate, so the page keeps scrolling as it always
 * did. A wheel zooms only with Ctrl or ⌘ held, which is also what a trackpad
 * pinch sends; a sideways wheel or swipe pans; a plain vertical wheel is left
 * to the page. A mouse drag marks out a span to zoom to, and a double click
 * shows everything again. On a touch screen two fingers pinch and one finger
 * dragged sideways pans, while a vertical drag still scrolls the page, because
 * the surface claims only the horizontal axis.
 *
 * @param ref - The surface the gestures are made on, as wide as the plot
 * @param options - See {@link ChartGestureOptions}
 * @returns The span being dragged out, or null
 *
 * @example
 * ```tsx
 * const brush = useChartGestures(surfaceRef, { view, bounds, width, onView, onReset, onPoint })
 * ```
 */
export function useChartGestures(ref: RefObject<SVGRectElement | null>, options: ChartGestureOptions): Brush | null {
  const [brush, setBrush] = useState<Brush | null>(null)
  const latest = useRef(options)

  // why: the listeners are attached once and read the newest view through this, so a gesture is not torn down by the re-render it causes
  useEffect(() => {
    latest.current = options
  })

  useEffect(() => {
    const surface = ref.current
    if (surface === null) return
    const touches = createMap<number, number>()
    let touchStart: TouchStart | null = null
    let dragFrom: number | null = null
    let brushOpen = false

    const xOfEvent = (event: PointerEvent | WheelEvent | MouseEvent): number => event.clientX - surface.getBoundingClientRect().left

    const restartTouch = (): void => {
      const positions = [...touches.values()]
      if (positions.length === 0) {
        touchStart = null
        return
      }
      touchStart = {
        view: latest.current.view,
        middle: positions.reduce((sum, x) => sum + x, 0) / positions.length,
        spread: positions.length > 1 ? abs(positions[0] - positions[1]) : 0,
        panning: positions.length > 1,
      }
    }

    const onWheel = (event: WheelEvent): void => {
      const { view, bounds, width, onView } = latest.current
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        onView(zoomView(view, dayAt(xOfEvent(event), view, width), exp(min(max(event.deltaY, -200), 200) * WHEEL_ZOOM_RATE), bounds))
      } else if (abs(event.deltaX) > abs(event.deltaY)) {
        event.preventDefault()
        onView(panView(view, (event.deltaX / width) * (view.to - view.from + 1), bounds))
      }
    }

    const onPointerDown = (event: PointerEvent): void => {
      if (event.pointerType === 'touch') {
        touches.set(event.pointerId, xOfEvent(event))
        restartTouch()
        latest.current.onPoint(xOfEvent(event))
        return
      }
      if (event.button !== 0) return
      dragFrom = xOfEvent(event)
      surface.setPointerCapture(event.pointerId)
    }

    const onTouchMove = (event: PointerEvent): void => {
      touches.set(event.pointerId, xOfEvent(event))
      if (touchStart === null) return
      const { bounds, width, onView, onPoint } = latest.current
      const positions = [...touches.values()]
      const middle = positions.reduce((sum, x) => sum + x, 0) / positions.length
      const days = touchStart.view.to - touchStart.view.from + 1
      if (positions.length > 1 && touchStart.spread > 0) {
        const anchor = dayAt(touchStart.middle, touchStart.view, width)
        const zoomed = zoomView(touchStart.view, anchor, touchStart.spread / max(1, abs(positions[0] - positions[1])), bounds)
        onView(panView(zoomed, ((touchStart.middle - middle) / width) * (zoomed.to - zoomed.from + 1), bounds))
        onPoint(null)
        return
      }
      if (!touchStart.panning && abs(middle - touchStart.middle) > DRAG_THRESHOLD) touchStart.panning = true
      // why: a view that already shows everything has nowhere to pan to, so the finger reads values instead
      if (touchStart.panning && days < bounds.to - bounds.from + 1)
        onView(panView(touchStart.view, ((touchStart.middle - middle) / width) * days, bounds))
      else onPoint(middle)
    }

    const onPointerMove = (event: PointerEvent): void => {
      if (event.pointerType === 'touch') {
        if (touches.has(event.pointerId)) onTouchMove(event)
        return
      }
      const x = xOfEvent(event)
      if (dragFrom !== null && (brushOpen || abs(x - dragFrom) > DRAG_THRESHOLD)) {
        brushOpen = true
        setBrush({ from: dragFrom, to: min(max(x, 0), latest.current.width) })
        latest.current.onPoint(null)
        return
      }
      latest.current.onPoint(x)
    }

    const onPointerUp = (event: PointerEvent): void => {
      if (event.pointerType === 'touch') {
        touches.delete(event.pointerId)
        restartTouch()
        return
      }
      const { view, bounds, width, onView } = latest.current
      if (dragFrom !== null && brushOpen) {
        const x = min(max(xOfEvent(event), 0), width)
        const from = floor(dayAt(min(dragFrom, x), view, width))
        const to = ceil(dayAt(max(dragFrom, x), view, width)) - 1
        if (hypot(x - dragFrom) > DRAG_THRESHOLD) onView(clampView({ from, to: max(from, to) }, bounds))
      }
      dragFrom = null
      brushOpen = false
      setBrush(null)
    }

    const onPointerLeave = (event: PointerEvent): void => {
      if (event.pointerType !== 'touch' && dragFrom === null) latest.current.onPoint(null)
    }

    const onPointerCancel = (event: PointerEvent): void => {
      touches.delete(event.pointerId)
      restartTouch()
      dragFrom = null
      brushOpen = false
      setBrush(null)
    }

    const onDoubleClick = (): void => latest.current.onReset()

    surface.addEventListener('wheel', onWheel, { passive: false })
    surface.addEventListener('pointerdown', onPointerDown)
    surface.addEventListener('pointermove', onPointerMove)
    surface.addEventListener('pointerup', onPointerUp)
    surface.addEventListener('pointerleave', onPointerLeave)
    surface.addEventListener('pointercancel', onPointerCancel)
    surface.addEventListener('dblclick', onDoubleClick)
    return () => {
      surface.removeEventListener('wheel', onWheel)
      surface.removeEventListener('pointerdown', onPointerDown)
      surface.removeEventListener('pointermove', onPointerMove)
      surface.removeEventListener('pointerup', onPointerUp)
      surface.removeEventListener('pointerleave', onPointerLeave)
      surface.removeEventListener('pointercancel', onPointerCancel)
      surface.removeEventListener('dblclick', onDoubleClick)
    }
  }, [ref])

  return brush
}
