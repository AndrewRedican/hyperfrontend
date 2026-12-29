'use client'

import type { RefObject } from 'react'
import { useEffect, useState } from 'react'
import { round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/**
 * The width an element is laid out at, kept current as it changes.
 *
 * A chart draws at the pixels it is given, so its text stays the size the
 * stylesheet set at every width; scaling one drawing up and down would shrink
 * its labels with it on a phone.
 *
 * @param ref - The element to measure
 * @param fallback - The width assumed until the element has been measured, which is what the built HTML is drawn at
 * @returns The element's width in whole pixels
 *
 * @example
 * ```tsx
 * const width = useElementWidth(frameRef, 720)
 * ```
 */
export function useElementWidth(ref: RefObject<HTMLElement | null>, fallback: number): number {
  const [width, setWidth] = useState(fallback)

  useEffect(() => {
    const element = ref.current
    if (element === null) return
    const observer = new ResizeObserver((entries) => {
      const measured = entries[0]?.contentRect.width
      if (measured !== undefined && measured > 0) setWidth(round(measured))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])

  return width
}
