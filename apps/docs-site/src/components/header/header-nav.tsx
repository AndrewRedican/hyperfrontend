'use client'

import { ProductsMenu } from '@/components/products-menu'
import { currentHeaderLink, headerRecommendation } from '@/lib/header-emphasis'
import { attachNavLight } from '@/lib/nav-light-dom'
import { navVisibility } from '@/lib/nav-visibility'
import { mainNavLinks } from '@/lib/navigation'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect } from 'react'

const HREFS = mainNavLinks.map((link) => link.href)

/**
 * The header's row of destinations: the products disclosure, then the main links.
 *
 * Three states are drawn, and each in its own way so none reads as another.
 * The link whose section holds the page is in full ink with a short rule under
 * it, and says so to assistive technology. The link the header suggests as the
 * next step, on the two pages that have one, wears the wordmark's gradient, so
 * it reads as the site pointing somewhere rather than as the reader being
 * there. Hover and keyboard focus light the control from where the pointer
 * is, clipped to the control.
 *
 * @returns The navigation row
 */
export function HeaderNav() {
  const pathname = usePathname()
  const current = currentHeaderLink(pathname, HREFS)
  const recommended = headerRecommendation(pathname)

  useEffect(() => attachNavLight(), [])

  return (
    // why: One nav list feeds the header, the mobile menu, and the sitemap, so a new destination cannot reach one and miss the others
    <nav aria-label="Main" className={`items-center gap-2 ${navVisibility.headerLinks}`}>
      {/* why: the products lead the row because each is a way in of its own; the drawer lists the same three in its tree below the breakpoint */}
      <ProductsMenu recommended={recommended === 'products'} />
      {mainNavLinks.map((link) => {
        const here = current === link.href
        return (
          <Link
            key={link.href}
            href={link.href}
            className="header-link nav-light"
            aria-current={here ? (pathname.replace(/\/$/, '') === link.href ? 'page' : 'true') : undefined}
            data-recommended={recommended === link.href && !here ? '' : undefined}
          >
            <span className="site-nav-label site-nav-link">{link.slug}</span>
          </Link>
        )
      })}
    </nav>
  )
}
