import type { Metadata } from 'next'
import type { Article } from './articles'
import type { SocialCard } from './social-cards'
import { GUIDES_CATALOGUE } from './catalogues'
import { getLibraryArchitecture, getLibraryRules, getManifest, getSubmoduleReadme } from './docs-loader'
import { markdownPathFor } from './document-model'
import { hasSubmoduleCounterpart } from './document-sources'
import { getGuideIndex } from './guides'
import { sharedPageRoute } from './mirror-routes'
import { nearestCard } from './nearest-card'
import { leadDescription } from './page-description'
import { SIZES_ROUTE, sizeSlugs } from './size/slugs'
import { articleCard, packageCard, SITE_CARD } from './social-cards'

/** The title a page that sets none of its own is given, the home page's. */
export const DEFAULT_TITLE = 'HyperFrontend: build on your own terms'

/** What the site is, in a line a search result prints whole, for the home page and every page that sets no description of its own. */
export const DEFAULT_DESCRIPTION =
  'Open-source TypeScript tooling to build and release a monorepo, host your own Git repositories, and compose apps from independently deployed parts.'

/** The site's name, as a card names where a page comes from. */
export const SITE_NAME = 'HyperFrontend'

/** The language every page is written in, as Open Graph spells it. */
export const SITE_LOCALE = 'en_US'

/** The account a shared card credits. */
export const TWITTER_CREATOR = '@andrew_redican'

/** The Open Graph card image the root layout gives every page, which a page that is in no solution and names no package keeps. */
export const DEFAULT_OG_IMAGE = SITE_CARD

/** Atom feed advertisement, repeated on every page a reader might subscribe from. */
export const ARTICLES_FEED_ALTERNATE = {
  'application/atom+xml': [{ url: '/feed.xml', title: 'HyperFrontend Articles' }],
}

/** The X card image the root layout gives every page: the same card, which keeps clear of the strip a 2:1 preview crops. */
export const DEFAULT_TWITTER_IMAGE = SITE_CARD

/** One `rel="alternate"` entry: where the representation lives, and what to call it. */
interface AlternateLink {
  /** Site-relative URL of the alternate representation */
  url: string
  /** Human-readable name for the representation */
  title: string
}

/**
 * Advertise a page's machine-readable counterpart from the page itself, as a
 * `<link rel="alternate">`.
 *
 * The type names the format the file is written in. It is served as
 * `text/plain` so that a browser shows it instead of downloading it, which is
 * a delivery decision; what the resource contains is Markdown, and that is
 * what a client choosing between representations needs to be told.
 *
 * @param route - Site-relative page route
 * @param title - Page title, so the alternate is named rather than anonymous
 * @returns An `alternates.types` fragment, ready to merge
 *
 * @example
 * ```typescript
 * markdownAlternate('/docs/libraries/features', 'Features')
 * // { 'text/markdown': [{ url: '/docs/libraries/features.md', title: 'Features as Markdown' }] }
 * ```
 */
export function markdownAlternate(route: string, title: string): Record<string, AlternateLink[]> {
  return { 'text/markdown': [{ url: markdownPathFor(route), title: `${title} as Markdown` }] }
}

/**
 * What a page needs to be shared as a piece of writing rather than as a
 * destination.
 */
interface SocialArticleOptions {
  /** ISO date the writing was first published, when the page records one */
  publishedTime?: string
  /** ISO date the page's claims were last re-established, when the page records one */
  modifiedTime?: string
  /** Who wrote it */
  authors?: string[]
  /** What it is about, as the page tags it */
  tags?: string[]
}

/** Everything a page's card is composed from. */
interface SocialOptions {
  /** Page title without the site suffix */
  title: string
  /** Page description */
  description: string | undefined
  /** Site-relative page path with a trailing slash */
  path: string
  /** The site-relative path of the page this one is a view of, when it is not its own canonical page */
  canonical?: string
  /** Present when the page is a piece of writing, so it is shared as an article rather than as a website */
  article?: SocialArticleOptions
  /** Whether the page is rendered from a markdown source, and so has a counterpart to advertise */
  hasMarkdown?: boolean
  /** The image the page is shared with, when it has one of its own */
  image?: SocialCard
  /** The packages the page is about, whose card or solution's card it is shared with when it has none of its own */
  packages?: readonly string[]
}

/**
 * What a package is for, as its manifest says it, for its card's alternative text.
 *
 * @param packageName - The package's registry name
 * @returns Its description, or its name when the manifest is not generated
 */
function describePackage(packageName: string): string {
  return getManifest()?.libraries.find((library) => library.packageName === packageName)?.description ?? packageName
}

/**
 * Build the canonical, Open Graph, and Twitter fields every page carries.
 *
 * Next merges a page's `openGraph` and `twitter` over the root layout's by
 * replacing each object whole, so a field the layout sets and this leaves out
 * is dropped from the page: the site name, the locale and the credited
 * account are set here for that reason, not inherited.
 *
 * @param options - What the card is composed from
 * @param options.title - Page title without the site suffix
 * @param options.description - Page description
 * @param options.path - Site-relative page path with a trailing slash
 * @param options.canonical - The path of the page this one is a view of, which its canonical address and card name instead of its own
 * @param options.article - Present when the page is shared as an article rather than as a website
 * @param options.hasMarkdown - Whether the page has a Markdown counterpart to advertise
 * @param options.image - The image the page is shared with, when it has one of its own
 * @param options.packages - The packages the page is about, which choose its card when it has none of its own
 * @returns Metadata slice with alternates, openGraph, and twitter populated
 */
function buildSocialMetadata({
  title,
  description,
  path,
  canonical = path,
  article,
  hasMarkdown = false,
  image,
  packages,
}: SocialOptions): Metadata {
  // why: a page without a card of its own is shared with the nearest one that covers it, its solution's or its package's, before the site's
  const card = image ?? nearestCard({ path, packages }, describePackage)
  const common = {
    title,
    description,
    url: canonical,
    siteName: SITE_NAME,
    locale: SITE_LOCALE,
    images: [card],
  }
  return {
    alternates: { canonical, types: hasMarkdown ? markdownAlternate(path, title) : undefined },
    openGraph: article
      ? {
          ...common,
          type: 'article',
          publishedTime: article.publishedTime,
          modifiedTime: article.modifiedTime,
          authors: article.authors,
          tags: article.tags && article.tags.length > 0 ? article.tags : undefined,
        }
      : { ...common, type: 'website' },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      creator: TWITTER_CREATOR,
      images: [card],
    },
  }
}

/** What a hand-authored page declares about itself. */
export interface PageMetadataOptions {
  /** Page title without the site suffix */
  title: string
  /** One or two sentences a search result or a share card shows under the title */
  description: string
  /** Site-relative route with a trailing slash, e.g. `/docs/quick-start/` */
  path: string
  /** Search keywords, for a page whose subject a reader would search for by other names */
  keywords?: string[]
  /** Whether the page is rendered from a markdown source, and so has a Markdown counterpart to advertise */
  markdown?: boolean
  /** Whether to advertise the articles feed from this page as well as from the home page */
  feed?: boolean
  /** Present when the page is a piece of writing, so it is shared as an article rather than as a website */
  article?: SocialArticleOptions
  /** Whether search engines should leave the page out of their index, for a page whose content lives only in the reader's browser */
  noindex?: boolean
  /** The image the page is shared with, when it has one of its own rather than the one its place in the site chooses */
  image?: SocialCard
}

/**
 * Metadata for a page that declares its own title, description and route.
 *
 * The root layout carries the site's own Open Graph and Twitter cards, and a
 * page that sets only a title and a description inherits those cards whole:
 * shared, it presents as the home page rather than as itself, with the home
 * page's title, blurb and URL. This composes the page's own card from what
 * the page already says about itself, so every page describes itself
 * externally the way it does in the tab.
 *
 * @param options - What the page declares about itself
 * @param options.title - Page title without the site suffix
 * @param options.description - The sentence a search result or a share card shows under the title
 * @param options.path - Site-relative route with a trailing slash
 * @param options.keywords - Search keywords, when a reader would look for the subject under other names
 * @param options.markdown - Whether the page has a Markdown counterpart to advertise
 * @param options.feed - Whether to advertise the articles feed from this page too
 * @param options.article - Present when the page is shared as an article rather than as a website
 * @param options.noindex - Whether search engines should leave the page out of their index
 * @param options.image - The image the page is shared with, when it has one of its own
 * @returns Metadata with title, description, keywords, canonical, alternates, and social cards
 *
 * @example A hand-authored documentation page
 * ```typescript
 * export const metadata = getPageMetadata({
 *   title: 'Quick Start',
 *   description: 'Get a micro-frontend feature running in under 5 minutes.',
 *   path: '/docs/quick-start/',
 * })
 * ```
 */
export function getPageMetadata({
  title,
  description,
  path,
  keywords,
  markdown = false,
  feed = false,
  article,
  noindex = false,
  image,
}: PageMetadataOptions): Metadata {
  const social = buildSocialMetadata({ title, description, path, article, hasMarkdown: markdown, image })
  return {
    title,
    description,
    ...(keywords ? { keywords } : {}),
    ...(noindex ? { robots: { index: false, follow: true } } : {}),
    ...social,
    ...(feed ? { alternates: { ...social.alternates, types: { ...social.alternates?.types, ...ARTICLES_FEED_ALTERNATE } } } : {}),
  }
}

/**
 * Generate metadata for a library documentation page.
 *
 * @param slug - The library URL slug
 * @returns Metadata object with title, description, keywords, canonical, and social cards
 */
export function getLibraryMetadata(slug: string): Metadata {
  const manifest = getManifest()
  const library = manifest?.libraries.find((lib) => lib.slug === slug)

  if (!library) {
    return {
      title: slug.charAt(0).toUpperCase() + slug.slice(1),
    }
  }

  const path = library.category === 'utils' ? `/docs/libraries/utils/${slug.replace('-utils', '')}/` : `/docs/libraries/${slug}/`

  return {
    title: library.name,
    description: library.description,
    keywords: library.keywords,
    ...buildSocialMetadata({
      title: library.name,
      description: library.description,
      path,
      hasMarkdown: true,
      image: packageCard(library.packageName, library.description),
    }),
  }
}

/**
 * Coordinates identifying one submodule documentation page.
 */
export interface SubmoduleMetadataOptions {
  /** Library URL slug (e.g., 'versioning' or 'utils/immutable-api') */
  librarySlug: string
  /** Full npm package name (e.g., '@hyperfrontend/versioning') */
  packageName: string
  /** Submodule subpath identifying the secondary entrypoint (e.g., 'commits/parse') */
  submodulePath: string
  /** Site-relative route path with a trailing slash */
  path: string
}

/**
 * Generate metadata for a library submodule documentation page. The
 * description is the opening of the submodule README, the sentence the README
 * gives itself (see `leadDescription`), falling back to the library's manifest
 * description, then a generic sentence.
 *
 * @param options - Submodule page coordinates
 * @returns Metadata object with title, description, canonical, and social cards
 */
export function getSubmoduleMetadata(options: SubmoduleMetadataOptions): Metadata {
  const { librarySlug, packageName, submodulePath, path } = options
  const title = `${submodulePath} — ${packageName}`
  const readme = getSubmoduleReadme(librarySlug, submodulePath)
  const library = getManifest()?.libraries.find((lib) => lib.packageName === packageName)
  const description =
    (readme ? leadDescription(readme) : null) ??
    library?.description ??
    `Documentation for the ${submodulePath} entrypoint of ${packageName}.`

  return {
    title,
    description,
    // why: the alternate link must name a file that is written, and the counterpart's own predicate is the one rule for that
    ...buildSocialMetadata({
      title,
      description,
      path,
      // why: a platform's page of an isomorphic API is a view of the shared page, which search engines and link cards should name instead
      canonical: sharedPageRoute(path) ?? path,
      hasMarkdown: hasSubmoduleCounterpart(librarySlug, submodulePath, packageName),
      image: packageCard(packageName, library?.description ?? description),
    }),
  }
}

/**
 * Generate metadata for the guides index.
 *
 * @returns Metadata object with title, description, canonical, and social cards
 */
export function getGuidesIndexMetadata(): Metadata {
  const { title, description, route } = GUIDES_CATALOGUE

  return {
    title,
    description,
    ...buildSocialMetadata({ title, description, path: `${route}/`, hasMarkdown: true }),
  }
}

/**
 * Generate metadata for a guide page. The description is the one its
 * `meta.json` writes for search results and link cards, which the guide
 * compiler holds to the snippet budget.
 *
 * A guide is shared as an article rather than as a website, dated by the day
 * its examples were last run: that is the claim the page actually makes about
 * its own freshness.
 *
 * @param slug - The guide slug from the URL
 * @returns Metadata object with title, description, keywords, canonical, and social cards
 */
export function getGuideMetadata(slug: string): Metadata {
  const guide = getGuideIndex().find((entry) => entry.slug === slug)

  if (!guide) {
    return { title: 'Guide Not Found' }
  }

  return {
    title: guide.title,
    description: guide.description,
    keywords: [...guide.packages, ...guide.keywords],
    ...buildSocialMetadata({
      title: guide.title,
      description: guide.description,
      path: `/docs/guides/${slug}/`,
      article: { modifiedTime: guide.verification.verifiedOn },
      hasMarkdown: true,
      packages: guide.packages,
    }),
  }
}

/**
 * Generate metadata for a package's size analysis page, addressed by the
 * package name without its scope.
 *
 * @param slug - The package name without its scope, from the URL
 * @returns Metadata object with title, description, canonical, and social cards
 */
export function getSizeMetadata(slug: string): Metadata {
  const entry = sizeSlugs().find((candidate) => candidate.slug === slug)

  if (!entry) {
    return { title: 'Size Not Found' }
  }

  const title = `Size of ${entry.packageName}`
  const description = `Bundle and publish size of every entry point and export of ${entry.packageName}, minified and compressed, version by version.`
  return {
    title,
    description,
    ...buildSocialMetadata({ title, description, path: `${SIZES_ROUTE}/${slug}/`, image: packageCard(entry.packageName, description) }),
  }
}

/**
 * Generate metadata for a library architecture documentation page. The
 * description is the opening of the architecture document,
 * falling back to the library's manifest description, then a generic sentence.
 *
 * @param librarySlug - The library URL slug
 * @returns Metadata object with title, description, canonical, and social cards
 */
export function getArchitectureMetadata(librarySlug: string): Metadata {
  const library = getManifest()?.libraries.find((lib) => lib.slug === librarySlug)
  const packageName = library?.packageName ?? `@hyperfrontend/${librarySlug}`
  const title = `Architecture — ${packageName}`
  const doc = getLibraryArchitecture(librarySlug)
  const description = (doc ? leadDescription(doc) : null) ?? library?.description ?? `Architecture documentation for ${packageName}.`

  return {
    title,
    description,
    ...buildSocialMetadata({
      title,
      description,
      path: `/docs/libraries/${librarySlug}/architecture/`,
      hasMarkdown: doc !== null,
      image: packageCard(packageName, library?.description ?? description),
    }),
  }
}

/**
 * Generate metadata for a lint package's rule catalogue page.
 *
 * @param librarySlug - The library URL slug
 * @returns Metadata object with title, description, canonical, and social cards
 */
export function getRulesMetadata(librarySlug: string): Metadata {
  const library = getManifest()?.libraries.find((lib) => lib.slug === librarySlug)
  const packageName = library?.packageName ?? `@hyperfrontend/${librarySlug}`
  const title = `Rule catalogue — ${packageName}`
  const description = `Every rule ${packageName} ships: what it checks, its options, whether it fixes, the preset that turns it on, and code it reports and accepts.`
  return {
    title,
    description,
    ...buildSocialMetadata({
      title,
      description,
      path: `/docs/libraries/${librarySlug}/rules/`,
      hasMarkdown: getLibraryRules(librarySlug) !== null,
      image: packageCard(packageName, library?.description ?? description),
    }),
  }
}

/**
 * Generate metadata for a package's changelog page.
 *
 * @param librarySlug - The library URL slug as the manifest names it, `data-utils` for a utility
 * @returns Metadata object with title, description, canonical, and social cards
 */
export function getChangelogMetadata(librarySlug: string): Metadata {
  const library = getManifest()?.libraries.find((lib) => lib.slug === librarySlug)
  const packageName = library?.packageName ?? `@hyperfrontend/${librarySlug}`
  const title = `Changelog — ${packageName}`
  const description = `Every published release of ${packageName}, newest first, with what changed in each: searchable by words, version range and date.`
  const path =
    library?.category === 'utils'
      ? `/docs/libraries/utils/${librarySlug.replace('-utils', '')}/releases/`
      : `/docs/libraries/${librarySlug}/releases/`

  return {
    title,
    description,
    ...buildSocialMetadata({ title, description, path, image: packageCard(packageName, library?.description ?? description) }),
  }
}

/**
 * Generate metadata for the fit assessment. The description is written for the
 * search result itself: someone deciding between microfrontend approaches has
 * to recognize this page as the thing that answers that question.
 *
 * It is shared as an article dated by the research snapshot, because the page's
 * claims are only as current as the comparison behind them.
 *
 * @param lastReviewed - ISO date the underlying research was last verified
 * @returns Metadata object with title, description, keywords, canonical, and social cards
 */
export function getFitAssessmentMetadata(lastReviewed: string): Metadata {
  const title = 'Is HyperFrontend right for you?'
  const description =
    'Answer a few questions about ownership, deployment, and isolation to see which microfrontend approach fits your situation, or whether you need one at all.'

  return {
    title,
    description,
    keywords: [
      'microfrontend decision',
      'microfrontend architecture',
      'choose a microfrontend framework',
      'module federation alternative',
      'iframe microfrontends',
      'single-spa alternative',
      'do I need microfrontends',
      'hyperfrontend',
    ],
    ...buildSocialMetadata({ title, description, path: '/docs/is-hyperfrontend-right-for-you/', article: { modifiedTime: lastReviewed } }),
  }
}

/**
 * Generate metadata for an article. An article is shared as a piece of
 * writing: dated, credited, tagged, and shown with the card the build draws
 * from its hero image.
 *
 * @param article - The article, as its frontmatter declares it
 * @returns Metadata with title, description, authors, keywords, canonical, both alternates, and social cards
 */
export function getArticleMetadata(article: Article): Metadata {
  const path = `/articles/${article.slug}/`
  const social = buildSocialMetadata({
    title: article.title,
    description: article.description,
    path,
    article: {
      publishedTime: article.date,
      modifiedTime: article.updated || undefined,
      authors: [article.author],
      tags: article.tags,
    },
    image: article.heroImage ? articleCard(article.slug, article.heroAlt) : undefined,
    packages: article.packages,
  })
  return {
    title: article.title,
    description: article.description,
    authors: [{ name: article.author }],
    keywords: [...article.tags, ...article.packages],
    ...social,
    alternates: {
      canonical: path,
      types: { ...ARTICLES_FEED_ALTERNATE, ...markdownAlternate(`/articles/${article.slug}`, article.title) },
    },
  }
}
