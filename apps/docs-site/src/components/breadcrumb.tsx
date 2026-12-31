'use client'

import { JsonLd } from '@/components/json-ld'
import { breadcrumbTrail } from '@/lib/breadcrumb-trail'
import { SITE_URL } from '@/lib/site'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

/**
 * The trail from Home down to the page being read, as links and as the `BreadcrumbList` search
 * engines read. A step links only where a page answers, and is named the way the navigation
 * names it (see {@link breadcrumbTrail}).
 *
 * @returns The trail, or nothing on the home page
 */
export function Breadcrumb() {
  const pathname = usePathname()
  const breadcrumbs = breadcrumbTrail(pathname)

  if (breadcrumbs.length === 0) return null

  return (
    <nav className="mb-6 text-sm" aria-label="Breadcrumb">
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          // why: every step of the list must name a page, so a folder that has none is left out of it and the reader's trail alone shows it
          itemListElement: [
            { name: 'Home', href: '/' },
            ...breadcrumbs.flatMap((crumb) => (crumb.href ? [{ name: crumb.label, href: crumb.href }] : [])),
          ].map((step, index) => ({ '@type': 'ListItem', position: index + 1, name: step.name, item: `${SITE_URL}${step.href}` })),
        }}
      />
      <ol className="flex flex-wrap items-center gap-2">
        <li>
          <Link href="/" className="text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200">
            Home
          </Link>
        </li>
        {breadcrumbs.map((crumb, index) => (
          <li key={crumb.href ?? crumb.label} className="flex items-center gap-2">
            <ChevronIcon className="h-4 w-4 text-slate-400 dark:text-slate-500" />
            {index === breadcrumbs.length - 1 ? (
              <span className="font-medium text-slate-900 dark:text-white">{crumb.label}</span>
            ) : crumb.href ? (
              <Link href={crumb.href} className="text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200">
                {crumb.label}
              </Link>
            ) : (
              <span className="text-slate-500 dark:text-slate-400">{crumb.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}

type ChevronIconProps = { className?: string }

function ChevronIcon({ className }: ChevronIconProps) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
    </svg>
  )
}
