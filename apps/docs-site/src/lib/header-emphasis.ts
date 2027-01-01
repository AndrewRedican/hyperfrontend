import type { NavItem } from './navigation'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { docsNavigation } from './navigation'

/** What the header can recommend: the products disclosure, or one of its links by route. */
export type HeaderDestination = 'products' | string

/**
 * A route without its trailing slash, so `/docs/` and `/docs` compare equal.
 * @param route - A site route
 * @returns The route with any trailing slash removed, `/` kept as it is
 */
function bare(route: string): string {
  return route.length > 1 && route.endsWith('/') ? route.slice(0, -1) : route
}

/**
 * Every entry in a navigation tree, depth first.
 * @param items - The entries at one level
 * @returns The entries and all their descendants
 */
function flatten(items: readonly NavItem[]): NavItem[] {
  return items.flatMap((item) => [item, ...flatten(item.children ?? [])])
}

/** The overview route of every package the docs navigation lists. */
const PACKAGE_OVERVIEWS = createSet(
  flatten(docsNavigation)
    .filter((item) => item.packageName !== undefined && item.href !== undefined)
    .map((item) => bare(item.href as string))
)

/**
 * Which of the header's links holds the page a reader is on.
 *
 * A page belongs to the link whose route is the longest prefix of its own, so a
 * guide under `/docs/guides/` belongs to Guides and not to Docs as well, and a
 * link only ever matches at a path boundary, so `/docsearch` is nobody's.
 *
 * @param pathname - The current route
 * @param hrefs - The header links' routes
 * @returns The matching link's route, or null when the page is under none of them
 * @example
 * ```typescript
 * currentHeaderLink('/docs/guides/first-feature/', ['/docs', '/docs/guides']) // '/docs/guides'
 * currentHeaderLink('/articles', ['/docs', '/articles']) // '/articles'
 * currentHeaderLink('/', ['/docs']) // null
 * ```
 */
export function currentHeaderLink(pathname: string, hrefs: readonly string[]): string | null {
  const page = bare(pathname)
  const matches = hrefs.filter((href) => {
    const link = bare(href)
    return page === link || page.startsWith(`${link}/`)
  })
  return matches.reduce<string | null>((best, href) => (best === null || bare(href).length > bare(best).length ? href : best), null)
}

/**
 * Whether a route is a package's overview page, the page its README becomes.
 * @param pathname - The current route
 * @returns True for a package overview, false for its sub-pages and every other page
 * @example
 * ```typescript
 * isPackageOverview('/docs/libraries/nexus/') // true
 * isPackageOverview('/docs/libraries/nexus/architecture') // false
 * ```
 */
export function isPackageOverview(pathname: string): boolean {
  return PACKAGE_OVERVIEWS.has(bare(pathname))
}

/**
 * The header destination worth suggesting as a reader's next step, if any.
 *
 * Only two pages have one. The home page introduces the products without
 * naming their propositions side by side, so the products disclosure is where a
 * newcomer goes next. A package overview says what one package does; the
 * architecture page says where it sits among the rest, which is the question a
 * reader weighing the package asks next. Everywhere else the page itself
 * carries the next step, and the header stays neutral.
 *
 * @param pathname - The current route
 * @returns `'products'`, the route of the link to suggest, or null
 * @example
 * ```typescript
 * headerRecommendation('/') // 'products'
 * headerRecommendation('/docs/libraries/nexus/') // '/architecture'
 * headerRecommendation('/docs/guides/') // null
 * ```
 */
export function headerRecommendation(pathname: string): HeaderDestination | null {
  if (bare(pathname) === '/') return 'products'
  if (isPackageOverview(pathname)) return '/architecture'
  return null
}
