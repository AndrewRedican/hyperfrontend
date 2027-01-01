/**
 * The card a page is shared with when it sets none of its own: the nearest
 * card that covers what the page is about, from a solution's down to the site's.
 *
 * @module lib/nearest-card
 */

import type { NavItem } from './navigation'
import type { ProductId } from './products'
import type { SocialCard } from './social-cards'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { DEMOS_PRODUCT, DEMOS_ROUTE } from './demo-manifest'
import { docsNavigation } from './navigation'
import { productsForPackage } from './products'
import { packageCard, SITE_CARD, solutionCard } from './social-cards'

/** A route and the solution the pages at and beneath it belong to. */
interface SolutionTerritory {
  /** Site-relative route, without a trailing slash */
  route: string
  /** The solution it belongs to */
  solution: ProductId
}

/**
 * A route without its trailing slash, so `/demos/` and `/demos` compare equal.
 *
 * @param route - Site-relative route, with or without a trailing slash
 * @returns The route without one; the root stays `/`
 */
function bare(route: string): string {
  return route.length > 1 && route.endsWith('/') ? route.slice(0, -1) : route
}

/**
 * Every route an entry and its descendants link to.
 *
 * @param item - A navigation entry
 * @returns Its route and the routes beneath it, in navigation order
 */
function routesOf(item: NavItem): string[] {
  return [...(item.href === undefined ? [] : [item.href]), ...(item.children ?? []).flatMap(routesOf)]
}

/**
 * The routes that belong to a solution: everything the docs navigation files
 * under the solution's entry, and the demos, which are built with a solution.
 */
const TERRITORIES: readonly SolutionTerritory[] = [
  ...docsNavigation.flatMap((item) =>
    item.product === undefined ? [] : routesOf(item).map((route) => ({ route: bare(route), solution: item.product as ProductId }))
  ),
  { route: bare(DEMOS_ROUTE), solution: DEMOS_PRODUCT },
]

/**
 * The solution a page belongs to by where it is: at or beneath a route the
 * docs navigation files under the solution, or among the demos.
 *
 * @param path - The page's site-relative route, with or without a trailing slash
 * @returns The solution, or undefined for a page outside every solution
 *
 * @example
 * ```typescript
 * solutionOfRoute('/docs/core-concepts/security/') // 'features'
 * solutionOfRoute('/demos/clock/') // 'features'
 * solutionOfRoute('/docs/manifesto/') // undefined
 * ```
 */
export function solutionOfRoute(path: string): ProductId | undefined {
  const route = bare(path)
  return TERRITORIES.find((territory) => route === territory.route || route.startsWith(`${territory.route}/`))?.solution
}

/**
 * The solution most of a page's packages belong to: the one that claims more
 * than half of them, and more of them than any other solution does.
 *
 * @param packages - The packages the page is about
 * @returns The solution, or undefined when no one solution claims most of them
 *
 * @example
 * ```typescript
 * solutionOfPackages(['@hyperfrontend/server', '@hyperfrontend/forge']) // 'forge'
 * solutionOfPackages(['@hyperfrontend/forge', '@hyperfrontend/workspace']) // undefined
 * ```
 */
export function solutionOfPackages(packages: readonly string[]): ProductId | undefined {
  const claims = packages.flatMap((packageName) => productsForPackage(packageName).map((product) => product.id))
  const counts = [...createSet(claims)].map((solution) => ({ solution, count: claims.filter((claim) => claim === solution).length }))
  const most = counts.reduce((highest, entry) => (entry.count > highest ? entry.count : highest), 0)
  const leaders = counts.filter((entry) => entry.count === most)
  return leaders.length === 1 && most * 2 > packages.length ? leaders[0].solution : undefined
}

/** What a page is about, as far as choosing its card goes. */
export interface CardSubject {
  /** The page's site-relative route */
  path: string
  /** The packages the page is about, when it names any */
  packages?: readonly string[]
}

/**
 * The card a page that sets none of its own is shared with: its solution's
 * when it sits in one, its package's when it is about one package, the
 * solution most of its packages belong to when it is about several, and the
 * site's otherwise.
 *
 * @param subject - What the page is about
 * @param subject.path - The page's site-relative route
 * @param subject.packages - The packages the page is about, when it names any
 * @param describePackage - Looks up the sentence a package's card repeats as its alternative text
 * @returns The card to share the page with, at the size it is drawn
 *
 * @example
 * ```typescript
 * nearestCard({ path: '/docs/quick-start/' }, describe).url // '/media/card-solution-features/card.dark.png'
 * nearestCard({ path: '/docs/guides/x/', packages: ['@hyperfrontend/logging'] }, describe).url // '/media/card-logging/card.dark.png'
 * nearestCard({ path: '/docs/manifesto/' }, describe).url // '/media/card-site/card.dark.png'
 * ```
 */
export function nearestCard({ path, packages = [] }: CardSubject, describePackage: (packageName: string) => string): SocialCard {
  const placed = solutionOfRoute(path)
  if (placed !== undefined) return solutionCard(placed)
  if (packages.length === 1) return packageCard(packages[0], describePackage(packages[0]))
  const claimed = solutionOfPackages(packages)
  return claimed === undefined ? SITE_CARD : solutionCard(claimed)
}
