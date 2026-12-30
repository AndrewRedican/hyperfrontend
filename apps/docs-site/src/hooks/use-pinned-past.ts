'use client'

import type { RefObject } from 'react'
import { useEffect, useState } from 'react'
import { round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { cancelAnimationFrame, requestAnimationFrame } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'

/**
 * Distance below the viewport top, in pixels, of the line an element is pinned at: the
 * 64px site header and a 8px gap, the `top` of every pinned element's class.
 */
export const PIN_LINE = 72

/**
 * Where an element would be pinned once it has scrolled up past the line under the site
 * header, so a copy of it can stay in view where the original left.
 *
 * The answer is read from where the element sits on every scroll and resize, as the
 * reached-anchor rule reads its anchors, so it is the same scrolling either way and on a
 * page opened half way down.
 *
 * @param ref - The element in its own place
 * @param enabled - Whether to watch at all; off, the answer is always null
 * @returns The pinned copy's distance from the viewport's right edge in pixels, or null while the element is below the line
 * @example Keeping a switch in view once its header scrolls away
 * ```tsx
 * const right = usePinnedPast(switchRef, true)
 * return right === null ? null : <div className="api-runtime-pin" style={{ right }}>…</div>
 * ```
 */
export function usePinnedPast(ref: RefObject<HTMLElement | null>, enabled: boolean): number | null {
  const [right, setRight] = useState<number | null>(null)

  useEffect(() => {
    if (!enabled) return undefined
    let frame = 0
    const measure = (): void => {
      frame = 0
      const element = ref.current
      if (element === null) return
      const box = element.getBoundingClientRect()
      // why: a hidden element (a collapsed panel, a print layout) measures as nothing and has no place to be pinned from
      const past = box.width > 0 && box.top < PIN_LINE
      setRight(past ? round(document.documentElement.clientWidth - box.right) : null)
    }
    const schedule = (): void => {
      if (frame === 0) frame = requestAnimationFrame(measure)
    }
    measure()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      if (frame !== 0) cancelAnimationFrame(frame)
    }
  }, [ref, enabled])

  return enabled ? right : null
}
