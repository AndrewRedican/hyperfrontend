'use client'

import { BRAND_TURN_MS, BRAND_TURN_REST_MS, brandTurnYaw } from '@/lib/brand-turn'
import Link from 'next/link'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { BrandMark } from './brand-mark'

/**
 * Whether the visitor wants the turn at all: not with reduced motion asked for.
 * @returns True when the mark may turn
 */
function turnWanted(): boolean {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * The header's way home: the mark and the wordmark, one link.
 *
 * Pointing at it, or reaching it from the keyboard, turns the cube once, a
 * full eased turn left to right that lands on the pose it left, while the
 * wordmark's gradient drifts the same way in the same time. It is a quiet
 * thing on purpose: it happens once per visit to the link, never while a turn
 * is already running, and not again for a moment after one ends, so a pointer
 * crossing the header on its way elsewhere does not keep it spinning. Nothing
 * moves on the page around it: the plates are recomputed inside the mark's own
 * canvas, so no layout changes and no layer is promoted. A visitor who has
 * asked for less motion gets the still mark.
 *
 * @returns The home link
 */
export function BrandLink() {
  const id = useId().replace(/:/g, '')
  const [yaw, setYaw] = useState(0)
  const [turning, setTurning] = useState(false)
  const frame = useRef(0)
  const restUntil = useRef(0)

  useEffect(() => () => window.cancelAnimationFrame(frame.current), [])

  const turn = useCallback(() => {
    const now = performance.now()
    if (frame.current !== 0 || now < restUntil.current || !turnWanted()) return
    setTurning(true)
    const step = (time: number): void => {
      const elapsed = time - now
      if (elapsed >= BRAND_TURN_MS) {
        frame.current = 0
        restUntil.current = time + BRAND_TURN_REST_MS
        setYaw(0)
        setTurning(false)
        return
      }
      setYaw(brandTurnYaw(elapsed))
      frame.current = window.requestAnimationFrame(step)
    }
    frame.current = window.requestAnimationFrame(step)
  }, [])

  const onPointerEnter = useCallback(
    (event: React.PointerEvent) => {
      // why: a tap has no hover; turning on touch would only play as the page is already leaving
      if (event.pointerType !== 'touch') turn()
    },
    [turn]
  )

  const onFocus = useCallback(
    (event: React.FocusEvent<HTMLAnchorElement>) => {
      if (event.currentTarget.matches(':focus-visible')) turn()
    },
    [turn]
  )

  return (
    // why: on the narrowest phones the wordmark and the controls beside it overlap, so the mark alone carries the brand there; the link's name is the wordmark either way
    <Link
      href="/"
      className={`site-brand flex items-center gap-2.5 ${turning ? 'is-turning' : ''}`}
      aria-label="HyperFrontend home"
      onPointerEnter={onPointerEnter}
      onFocus={onFocus}
    >
      {/* why: the cube is drawn in the middle half of its own canvas, so the drawing is a third larger than the glyph the reader sees; it is lifted so its shoulders, not its centre, meet the wordmark's cap height, which is where the eye reads a cube drawn in perspective as level */}
      <BrandMark yaw={yaw} idPrefix={`brand-${id}`} className="site-logo h-[42px] w-[42px] shrink-0" />
      <span className="wordmark hidden font-display text-xl font-bold min-[360px]:inline">HyperFrontend</span>
    </Link>
  )
}
