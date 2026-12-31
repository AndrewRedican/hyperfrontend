/**
 * Works out the trail of pages above a page, named and linked only where a page answers.
 *
 * @module lib/breadcrumb-trail
 */

import type { NavItem } from './navigation'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { docsNavigation, mainNavLinks } from './navigation'

/** One step of a breadcrumb trail. */
export interface Crumb {
  /** The step's name */
  label: string
  /** Trailing-slash address of the page at this step; absent when no page answers there */
  href?: string
}

/**
 * Pages the navigation does not list, by route without its trailing slash, each with the name its
 * step of a trail carries. Every other page a trail passes through is named by the navigation.
 */
export const UNLISTED_PAGES: ReadonlyMap<string, string> = createMap([
  // why: the navigation names /docs after the page it opens on, Getting Started, but as a step of a trail it is the whole documentation
  ['/docs', 'Documentation'],
  ['/docs/is-hyperfrontend-right-for-you', 'Is HyperFrontend right for you?'],
])

/** Names for the last step of a trail when no list names the page: a segment every package's page of that kind ends in. */
const SEGMENT_LABELS: Readonly<Record<string, string>> = {
  releases: 'Changelog',
  architecture: 'Architecture',
  rules: 'Rules',
}

/**
 * The name the navigation gives a page as a step of a trail: a package by its full name, a
 * section by its title, and an entry point by the segment of its import path.
 *
 * @param item - The navigation entry
 * @returns The step's name
 */
function navLabel(item: NavItem): string {
  if (item.packageName) return item.packageName
  return SEGMENT_LABELS[item.slug] ?? item.slug
}

/**
 * Every page a trail can link, by route without its trailing slash, with its step's name.
 *
 * @returns The pages, the unlisted ones overriding the navigation's names
 */
function trailPages(): Map<string, string> {
  const pages = createMap<string, string>(mainNavLinks.map((link): [string, string] => [link.href, link.slug]))
  const walk = (items: readonly NavItem[]): void => {
    for (const item of items) {
      if (item.href) pages.set(item.href, navLabel(item))
      if (item.children) walk(item.children)
    }
  }
  walk(docsNavigation)
  for (const [route, label] of UNLISTED_PAGES) pages.set(route, label)
  return pages
}

/** The pages a trail can link, read once. */
let knownPages: Map<string, string> | undefined

/**
 * The trail of steps from the documentation down to a page, the page itself last.
 *
 * A step links only where a page answers: a folder of entry points that has no page of its own,
 * such as `nx` under `@hyperfrontend/features`, is named but not linked, so neither a reader nor
 * a crawler is sent to an address that answers not found.
 *
 * @param pathname - The page's path, with or without its trailing slash
 * @param pages - Every page a trail can link, by route without its trailing slash, with its name; the navigation's and {@link UNLISTED_PAGES} when left out
 * @returns The steps after Home, in order; empty for the home page
 * @example
 * ```typescript
 * breadcrumbTrail('/docs/libraries/features/nx/executors/')
 * // [
 * //   { label: 'Documentation', href: '/docs/' },
 * //   { label: 'Libraries', href: '/docs/libraries/' },
 * //   { label: '@hyperfrontend/features', href: '/docs/libraries/features/' },
 * //   { label: 'nx' },
 * //   { label: 'executors', href: '/docs/libraries/features/nx/executors/' },
 * // ]
 * ```
 */
export function breadcrumbTrail(pathname: string, pages: ReadonlyMap<string, string> = (knownPages ??= trailPages())): Crumb[] {
  const segments = pathname.split('/').filter(Boolean)
  return segments.map((segment, index) => {
    const route = `/${segments.slice(0, index + 1).join('/')}`
    const label = pages.get(route)
    const last = index === segments.length - 1
    // why: the page being read always answers at its own address, even when no list names it, as a guide or an article does
    if (label === undefined && !last) return { label: segment }
    return {
      label: label ?? SEGMENT_LABELS[segment] ?? segment.charAt(0).toUpperCase() + segment.slice(1).replace(/-/g, ' '),
      href: `${route}/`,
    }
  })
}
