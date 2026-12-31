'use client'

import { trackPageView } from '@/lib/analytics'
import { awaitTitleChange } from '@/lib/await-title-change'
import { consentStore } from '@/lib/consent/consent'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'

/**
 * Fires a GA4 `page_view` exactly once per viewed path — on load, on every
 * client-side route change, and, for the path currently on screen, the moment
 * the visitor grants analytics consent mid-visit. Required because the gtag
 * config disables automatic page views (`send_page_view: false`) and App
 * Router navigations never reload the document; pre-consent views are simply
 * never sent — consent is not retroactive.
 *
 * After a client-side navigation the view waits for the new page's title,
 * which the router applies after the path changes. The first view's referrer
 * is the document's; each later one names the page measured before it,
 * because a client-side navigation leaves `document.referrer` pointing at
 * wherever the visit began. Query-only changes (the guides index's filters and
 * search) are not new pages, and the path is all that is watched.
 */
export function RouteTracker() {
  const pathname = usePathname()
  const lastMeasured = useRef<string | null>(null)
  const lastTitle = useRef<string | null>(null)

  useEffect(() => {
    let fired = false
    let cancelWait: (() => void) | null = null
    const send = () => {
      cancelWait = null
      if (fired || !consentStore.isGranted('analytics')) {
        return
      }
      const measured = trackPageView(lastMeasured.current ?? document.referrer)
      if (measured !== null) {
        fired = true
        lastMeasured.current = measured
        lastTitle.current = document.title
      }
    }
    const attempt = () => {
      if (fired || cancelWait !== null || !consentStore.isGranted('analytics')) {
        return
      }
      // why: the router removes the old title before it writes the new one, so an empty title is as stale as the previous page's
      if (lastTitle.current !== null && (document.title === lastTitle.current || document.title === '')) {
        cancelWait = awaitTitleChange(document, lastTitle.current, send)
        return
      }
      send()
    }
    attempt()
    const unsubscribe = consentStore.subscribe(attempt)
    return () => {
      unsubscribe()
      cancelWait?.()
    }
  }, [pathname])

  return null
}
