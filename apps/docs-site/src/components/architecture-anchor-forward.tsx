'use client'

import { forwardedArchitectureHref } from '@/lib/architecture-anchors'
import { useEffect } from 'react'

/**
 * Sends a visitor who followed a link into a retired section of the
 * architecture page on to the section that replaced it.
 *
 * A fragment never reaches the server, so this is the only place the forward
 * can happen. It replaces the history entry, so the back button returns to
 * the page the link was on rather than to the forward itself.
 *
 * @returns Nothing visible
 */
export function ArchitectureAnchorForward(): null {
  useEffect(() => {
    /**
     * Follow the current hash to its new home, when it names a retired section.
     */
    const forward = (): void => {
      const href = forwardedArchitectureHref(window.location.hash)
      if (href !== null) window.location.replace(href)
    }

    forward()
    window.addEventListener('hashchange', forward)
    return () => window.removeEventListener('hashchange', forward)
  }, [])

  return null
}
