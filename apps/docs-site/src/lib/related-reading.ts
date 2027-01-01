import type { GuideIndexEntry } from '../../scripts/generate-guides.types'
import type { Product } from './products'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { getLibraryArchitecture, getManifest } from './docs-loader'
import { getGuidesForPackage } from './guides'
import { libraryRoute } from './library-routes'
import { productHref, productsForPackage } from './products'
import { readSection } from './readme-sections'

/**
 * What kind of destination an entry leads to, as a reader would classify it.
 *
 * This is the reader's taxonomy, not the site's plumbing: it says what will be
 * on the other side of the link, and deliberately says nothing about whether
 * the entry came from the guide corpus, a README, or this file.
 */
export type RelatedKind = 'Solution' | 'Architecture' | 'Tutorial' | 'How-to' | 'Troubleshooting' | 'Recipe' | 'Package'

/**
 * One onward link from a package page.
 */
export interface RelatedEntry {
  /** Where it leads */
  href: string
  /** What the destination is called */
  title: string
  /** One line on what the reader will find there */
  blurb: string
  /** What kind of destination it is */
  kind: RelatedKind
}

/** What the package page needs to know to assemble its onward links. */
export interface RelatedReadingInput {
  /** Full npm package name */
  packageName: string
  /** The library's URL slug, as its page passes it */
  slug: string
  /** The route of the page the links are drawn on, so none of them leads back to it */
  route: string
  /** The package's README, after link transformation */
  readme: string
}

/** A package page's onward links, and what was left out of them. */
export interface RelatedReadingLinks {
  /** The onward links, nearest first */
  entries: RelatedEntry[]
  /** How many guides concern the package, shown or not */
  guideCount: number
  /** How many of those guides the cap kept off the cards */
  unshownGuides: number
}

/**
 * How a guide stands to the package whose page it might be offered on.
 *
 * Each role is something the guide's own `meta.json` states, never something
 * read off its text: a guide that merely mentions a package is not about it.
 * `primary` is the package the guide is about, its first `packages` entry.
 * `demonstrates` is a package the guide lists and teaches symbols of, through
 * an `apis` entry, which the guide compiler verifies against the package's
 * exports. `involves` is a package the guide lists without teaching any of
 * its symbols: one step in a longer walkthrough.
 */
export type GuideRole = 'primary' | 'demonstrates' | 'involves'

/** How the guide corpus's document types are labelled on a card. */
const GUIDE_KINDS: Record<GuideIndexEntry['type'], RelatedKind> = {
  tutorial: 'Tutorial',
  'how-to': 'How-to',
  troubleshooting: 'Troubleshooting',
  recipe: 'Recipe',
}

/** The anchor id of the README section that exists only to point elsewhere. */
const ONWARD_SECTION_SLUG = 'part-of-hyperfrontend'

/**
 * The most guides a package page offers as cards.
 *
 * The section sits above the API reference, so every card it adds pushes the
 * reference down a row's height for every reader who came for the reference.
 * Four is enough to cover what the package is mainly for; the rest stay one
 * link away in the guides index filtered to the package, which the section
 * names with its count.
 */
export const GUIDE_CARD_LIMIT = 4

/** Guide roles, nearest first. */
const ROLE_ORDER: readonly GuideRole[] = ['primary', 'demonstrates', 'involves']

/** Editorial priorities, highest first. */
const PRIORITY_ORDER: readonly GuideIndexEntry['priority'][] = ['P0', 'P1', 'P2']

/**
 * Document types, in the order a reader arriving from a package page is best
 * served: a lesson that builds something, then a task, then a short answer,
 * then diagnosis, which a reader needs only once something has gone wrong.
 */
const TYPE_ORDER: readonly GuideIndexEntry['type'][] = ['tutorial', 'how-to', 'recipe', 'troubleshooting']

/**
 * How a guide stands to a package, from the guide's own metadata.
 *
 * @param guide - A guide that lists the package
 * @param packageName - Registry name of the package whose page asks
 * @returns The guide's role for the package
 *
 * @example
 * ```ts
 * guideRole({ packages: ['@hyperfrontend/server'], apis: [] } as GuideIndexEntry, '@hyperfrontend/server') // 'primary'
 * ```
 */
export function guideRole(guide: Pick<GuideIndexEntry, 'packages' | 'apis'>, packageName: string): GuideRole {
  if (guide.packages[0] === packageName) return 'primary'
  return (guide.apis ?? []).some((api) => api.package === packageName) ? 'demonstrates' : 'involves'
}

/**
 * Order the guides that list a package by how useful each is to a reader of
 * that package's page.
 *
 * Role first, then the guide's editorial priority, then its type, then its
 * title, so the order is the same on every build. The priority is the
 * editorial lever: a guide raised to P0 moves ahead of its role's other
 * guides without a list of exceptions kept here.
 *
 * @param guides - Guides listing the package
 * @param packageName - Registry name of the package whose page the guides are ranked for
 * @returns A new array, most useful first
 *
 * @example
 * ```ts
 * rankGuides(getGuidesForPackage('@hyperfrontend/testing'), '@hyperfrontend/testing')[0].packages[0]
 * // '@hyperfrontend/testing'
 * ```
 */
export function rankGuides<T extends Pick<GuideIndexEntry, 'packages' | 'apis' | 'priority' | 'type' | 'title'>>(
  guides: readonly T[],
  packageName: string
): T[] {
  return [...guides].sort(
    (a, b) =>
      ROLE_ORDER.indexOf(guideRole(a, packageName)) - ROLE_ORDER.indexOf(guideRole(b, packageName)) ||
      PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority) ||
      TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) ||
      a.title.localeCompare(b.title)
  )
}

/** Everything {@link rankRelatedReading} draws on, each read already. */
export interface RelatedReadingSources {
  /** Full npm package name */
  packageName: string
  /** The route of the page the links are drawn on */
  route: string
  /** The package's architecture page, if it has one */
  architectureHref: string | null
  /** The products the package is part of, in product order */
  products: readonly Pick<Product, 'name' | 'proposition'>[]
  /** Where each product's link leads, in the same order */
  productHrefs: readonly string[]
  /** Every guide listing the package, in any order */
  guides: readonly GuideIndexEntry[]
  /** The neighbouring packages the README names */
  packages: readonly RelatedEntry[]
}

/**
 * Assemble a package page's onward links from sources already read.
 *
 * Products first, because which offering a package belongs to is the widest
 * frame a reader can be given and the one a focused page says least about;
 * then the package's own architecture; then its guides, ranked and capped;
 * then the packages its README names. A link to the page itself is dropped,
 * which is what keeps the anchor package of a product from offering its own
 * page as the product's until the product has a page of its own.
 *
 * @param sources - See {@link RelatedReadingSources}.
 * @returns The onward links, the full guide count and how many guides the cap left off
 *
 * @example A focused library no product claims, with no guides yet
 * ```ts
 * rankRelatedReading({ packageName: '@hyperfrontend/function-utils', route: '/docs/libraries/utils/function', architectureHref: null, products: [], productHrefs: [], guides: [], packages: [] })
 * // { entries: [], guideCount: 0, unshownGuides: 0 }
 * ```
 */
export function rankRelatedReading(sources: RelatedReadingSources): RelatedReadingLinks {
  const here = trimSlash(sources.route)
  const entries: RelatedEntry[] = []

  sources.products.forEach((product, index) => {
    entries.push({ href: sources.productHrefs[index], title: product.name, blurb: product.proposition, kind: 'Solution' })
  })

  if (sources.architectureHref !== null) {
    entries.push({
      href: sources.architectureHref,
      title: 'Architecture',
      blurb: `How ${sources.packageName} is put together, and why.`,
      kind: 'Architecture',
    })
  }

  const shown = rankGuides(sources.guides, sources.packageName).slice(0, GUIDE_CARD_LIMIT)
  for (const guide of shown) {
    entries.push({ href: guide.route, title: guide.title, blurb: guide.problem, kind: GUIDE_KINDS[guide.type] })
  }

  entries.push(...sources.packages)

  return {
    entries: entries.filter((entry) => trimSlash(entry.href) !== here),
    guideCount: sources.guides.length,
    unshownGuides: sources.guides.length - shown.length,
  }
}

/**
 * Every onward link a package page offers, from every source it has, as one
 * list.
 *
 * A package page used to send readers away from three places: a fixed pair of
 * orientation cards, the guides the corpus knows about, and a README section
 * whose entire content was "this is part of a monorepo, here is the full
 * documentation, here are the neighbouring packages". All three answered the
 * same question and none of them knew about the others. They are one list
 * here, ordered by {@link rankRelatedReading}. The orientation pair is gone:
 * the global header already offers both, and the getting-started page spoke
 * for one product, so on every other package's page it was the wrong door.
 *
 * @param input - See {@link RelatedReadingInput}.
 * @param input.packageName - Full npm package name
 * @param input.slug - The library's URL slug, as its page passes it
 * @param input.route - The route of the page the links are drawn on
 * @param input.readme - The package's README, after link transformation
 * @returns The onward links, nearest first, and the guide counts
 *
 * @example Assembling the flagship's onward links
 * ```ts
 * buildRelatedReading({ packageName: '@hyperfrontend/features', slug: 'features', route: '/docs/libraries/features', readme })
 * // { entries: [{ kind: 'Architecture', ... }, { kind: 'How-to', ... }, ...], guideCount: 6, unshownGuides: 2 }
 * ```
 */
export function buildRelatedReading({ packageName, slug, route, readme }: RelatedReadingInput): RelatedReadingLinks {
  const products = productsForPackage(packageName)
  return rankRelatedReading({
    packageName,
    route,
    architectureHref: getLibraryArchitecture(slug) ? `/docs/libraries/${slug}/architecture` : null,
    products,
    productHrefs: products.map(productHref),
    guides: getGuidesForPackage(packageName),
    packages: relatedPackages(readme, packageName),
  })
}

/**
 * A route without its trailing slash, so two spellings of one page compare equal.
 *
 * @param route - A site-relative route
 * @returns The route without a trailing slash
 */
function trimSlash(route: string): string {
  return route.length > 1 && route.endsWith('/') ? route.slice(0, -1) : route
}

/**
 * Read the neighbouring packages a README names in its onward section.
 *
 * The bullets there are the package author's own answer to "what else should I
 * look at", written next to the code and kept current by whoever changes it,
 * which makes them worth keeping. What is not worth keeping is the section
 * around them: a line saying the package lives in a monorepo, and a link to
 * the very page the reader is standing on.
 *
 * A bullet counts only when it names a documented package, so a link to
 * something the site does not publish is left in the README and never becomes
 * a card that leads off the site.
 *
 * @param readme - The package's README, after link transformation
 * @param packageName - The package whose page this is, so it never lists itself
 * @returns One entry per neighbouring package named, in the README's order
 */
function relatedPackages(readme: string, packageName: string): RelatedEntry[] {
  const section = readSection(readme, ONWARD_SECTION_SLUG)
  if (!section) return []

  const libraries = getManifest()?.libraries ?? []
  const byName = createMap(libraries.map((library) => [library.packageName, library]))
  const entries: RelatedEntry[] = []
  const seen = createMap<string, true>()

  for (const line of section.split('\n')) {
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line)
    if (!bullet) continue

    const named = /\[([^[\]]+)\]\(/g
    let match: RegExpExecArray | null
    while ((match = named.exec(bullet[1])) !== null) {
      const library = byName.get(match[1].trim())
      if (!library || library.packageName === packageName || seen.has(library.packageName)) continue
      seen.set(library.packageName, true)
      entries.push({
        href: libraryRoute(library.slug, library.category),
        title: library.packageName,
        blurb: flattenLinks(bullet[1]),
        kind: 'Package',
      })
    }
  }

  return entries
}

/**
 * Reduce a bullet's inline markdown to the sentence it reads as, so it can be
 * shown as a card's blurb.
 *
 * @param markdown - One list item's markdown
 * @returns The sentence, with links and code spans reduced to their text
 */
function flattenLinks(markdown: string): string {
  return markdown
    .replace(/\[([^[\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]*)\*\*/g, '$1')
    .trim()
}
