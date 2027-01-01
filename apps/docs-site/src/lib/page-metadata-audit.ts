import type { ImageFacts } from './image-facts'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { descriptionProblems } from './page-description'

/**
 * What a rendered page tells search engines and link previews about itself,
 * read from its `<head>`.
 */
export interface PageHead {
  /** Site-relative route with a trailing slash; `null` for the not-found page, which answers at every unknown address */
  route: string | null
  /** The `<title>` */
  title?: string
  /** `<meta name="…">` and `<meta property="…">` values, first occurrence of each */
  meta: ReadonlyMap<string, string>
  /** `<link rel="canonical">` */
  canonical?: string
}

/** One page's departures from the standard. */
export interface PageFindings {
  /** The page's route, or `not found` */
  page: string
  /** Each departure, in words a writer can act on */
  problems: string[]
}

/** The site-wide facts the audit compares each page with. */
export interface AuditContext {
  /** Absolute origin the site is served from, without a trailing slash */
  siteUrl: string
  /** The title the root layout gives a page that sets none */
  defaultTitle: string
  /** Site-relative path of the card the root layout gives a page that brings none of its own */
  defaultImage: string
  /** What the site serves at a site-relative path, when it serves an image there */
  readImage: (path: string) => ImageFacts | null
}

/** A page's head once it is known not to be the not-found page. */
interface RoutedHead extends PageHead {
  /** Site-relative route with a trailing slash */
  route: string
}

/** The facts gathered from every page that one page is compared with. */
interface SiteFacts extends AuditContext {
  /** The addresses of the indexed pages that name themselves canonical */
  canonicalPages: ReadonlySet<string>
}

/** Characters HTML escapes in attribute values and text. */
const ENTITIES: Readonly<Record<string, string>> = { '&amp;': '&', '&quot;': '"', '&#x27;': "'", '&#39;': "'", '&lt;': '<', '&gt;': '>' }

/**
 * Undo the escaping React applies to text and attribute values.
 *
 * @param text - Escaped text
 * @returns The text as written
 */
function unescape(text: string): string {
  return text.replace(/&(?:amp|quot|#x27|#39|lt|gt);/g, (entity) => ENTITIES[entity] ?? entity)
}

/**
 * The attributes of one tag.
 *
 * @param tag - The text between a tag's name and its closing bracket
 * @returns Each attribute's value by name
 */
function attributesOf(tag: string): Map<string, string> {
  return createMap(
    [...tag.matchAll(/(?:^|\s)([\w:-]+)="([^"]*)"/g)].map((match): [string, string] => [match[1] as string, unescape(match[2] as string)])
  )
}

/**
 * Read what a rendered page's head says about it.
 *
 * @param html - The page's HTML
 * @param route - The page's route, or `null` for the not-found page
 * @returns The page's head
 *
 * @example
 * ```typescript
 * readHead('<head><title>Quick Start | HyperFrontend</title></head>', '/docs/quick-start/').title
 * // 'Quick Start | HyperFrontend'
 * ```
 */
export function readHead(html: string, route: string | null): PageHead {
  const end = html.indexOf('</head>')
  const head = end === -1 ? html : html.slice(0, end)
  const meta = createMap<string, string>()
  for (const match of head.matchAll(/<meta ([^>]*?)\/?>/g)) {
    const attributes = attributesOf(match[1] as string)
    const key = attributes.get('property') ?? attributes.get('name')
    const content = attributes.get('content')
    if (key !== undefined && content !== undefined && !meta.has(key)) meta.set(key, content)
  }
  let canonical: string | undefined
  for (const match of head.matchAll(/<link ([^>]*?)\/?>/g)) {
    const attributes = attributesOf(match[1] as string)
    if (attributes.get('rel') === 'canonical') canonical = attributes.get('href')
  }
  const title = head.match(/<title>([^<]*)<\/title>/)?.[1]
  return { route, title: title === undefined ? undefined : unescape(title), meta, canonical }
}

/**
 * The card fields every shareable page carries.
 */
const CARD_FIELDS = [
  'og:title',
  'og:description',
  'og:url',
  'og:site_name',
  'og:locale',
  'og:type',
  'og:image',
  'og:image:alt',
  'twitter:card',
  'twitter:title',
  'twitter:description',
  'twitter:image',
  'twitter:image:alt',
]

/** Formats every major link preview documents for `og:image`; LinkedIn's names no other still format. */
const PREVIEW_FORMATS: readonly string[] = ['png', 'jpeg']

/** Section indexes that list pages with cards of their own, and are not themselves one of those pages. */
const CATALOGUES: readonly string[] = ['/articles/', '/docs/libraries/', '/docs/libraries/utils/']

/** The introductory page of each solution, which is shared as itself. */
const SOLUTION_PAGES = /^\/products\/[^/]+\/$/

/**
 * Whether a page is one a reader shares as itself, and so is shared with a
 * card of its own rather than the site's: an article, any page of a package,
 * or a solution's introductory page.
 *
 * @param route - The page's route
 * @returns True for an article, a package page or a solution page
 */
function sharesOwnCard(route: string): boolean {
  if (SOLUTION_PAGES.test(route)) return true
  return (route.startsWith('/articles/') || route.startsWith('/docs/libraries/')) && !CATALOGUES.includes(route)
}

/**
 * What keeps a page's card images from reaching a link preview whole: an image
 * the site does not serve, in a format a preview may not read, at a size other
 * than the page states, or the site's own card on a page that has its own.
 *
 * @param page - The page's head, with a route
 * @param context - The site-wide facts
 * @returns Each problem found
 */
function imageProblems(page: RoutedHead, context: SiteFacts): string[] {
  const problems: string[] = []
  const pathOf = (url: string): string => url.slice(context.siteUrl.length).split('?')[0] ?? ''
  for (const field of ['og:image', 'twitter:image']) {
    const url = page.meta.get(field)
    if (url === undefined) continue
    if (!url.startsWith(`${context.siteUrl}/`)) {
      problems.push(`its ${field} ${url} is not served by the site`)
      continue
    }
    const facts = context.readImage(pathOf(url))
    if (facts === null) problems.push(`its ${field} ${pathOf(url)} is not an image the site serves`)
    else if (!PREVIEW_FORMATS.includes(facts.format))
      problems.push(`its ${field} is ${facts.format}, which not every link preview reads: use PNG or JPEG`)
    else if (field === 'og:image') {
      const stated = `${page.meta.get('og:image:width') ?? '?'}x${page.meta.get('og:image:height') ?? '?'}`
      if (stated !== `${facts.width}x${facts.height}`)
        problems.push(`its card states its image as ${stated}, but the file is ${facts.width}x${facts.height}`)
    }
  }
  const image = page.meta.get('og:image')
  if (sharesOwnCard(page.route) && image !== undefined && pathOf(image) === context.defaultImage)
    problems.push("its card is the site's own: an article, a package page or a solution page is shared with a card of its own")
  return problems
}

/**
 * Whether an indexed page names another page as canonical: a view of that page, such as a
 * platform's page of an isomorphic API, which search engines fold into the page it names.
 *
 * @param page - The page's head
 * @param context - The site-wide facts
 * @returns True when the canonical address is another page's own
 */
function isView(page: PageHead, context: SiteFacts): boolean {
  return page.route !== null && page.canonical !== `${context.siteUrl}${page.route}` && context.canonicalPages.has(page.canonical ?? '')
}

/**
 * What keeps one page from meeting the standard on its own, before it is
 * compared with the others.
 *
 * @param page - The page's head
 * @param context - The site-wide facts
 * @returns Each problem found
 */
function pageProblems(page: PageHead, context: SiteFacts): string[] {
  const problems: string[] = []
  const { meta } = page
  const indexed = !(meta.get('robots') ?? '').includes('noindex')
  const home = page.route === '/'
  if (!page.title) problems.push('no <title>')
  else if (page.title === context.defaultTitle && !home) problems.push("the site's default title: the page sets none of its own")
  if (page.route === null) {
    if (indexed) problems.push('the not-found page is indexable')
    if (page.canonical !== undefined) problems.push(`names a canonical address (${page.canonical}), though it answers at every unknown one`)
    if (meta.has('og:url')) problems.push(`its card links to ${meta.get('og:url')}, though it answers at every unknown address`)
    return problems
  }
  const url = `${context.siteUrl}${page.route}`
  const view = isView(page, context)
  if (page.canonical !== undefined && page.canonical !== url && !view)
    problems.push(`canonical is ${page.canonical}, not the page's own address`)
  if (view && meta.has('og:url') && meta.get('og:url') !== page.canonical)
    problems.push(`its card links to ${meta.get('og:url')}, not its canonical page ${page.canonical}`)
  if (!view && meta.has('og:url') && meta.get('og:url') !== url)
    problems.push(`its card links to ${meta.get('og:url')}, not the page's own address`)
  if (!indexed) return problems
  if (page.canonical === undefined) problems.push('no canonical address')
  for (const problem of descriptionProblems(meta.get('description'))) problems.push(`description: ${problem}`)
  const missing = CARD_FIELDS.filter((field) => !meta.get(field))
  if (missing.length > 0) problems.push(`its card lacks ${missing.join(', ')}`)
  // why: the home page's card carries the site's tagline rather than its search description, by design; every other page's card says what its search result says
  if (!home) {
    if (meta.has('og:description') && meta.get('og:description') !== meta.get('description'))
      problems.push('its Open Graph description differs from its description')
    if (meta.has('twitter:description') && meta.get('twitter:description') !== meta.get('description'))
      problems.push('its Twitter description differs from its description')
  }
  if (meta.has('twitter:card') && meta.get('twitter:card') !== 'summary_large_image')
    problems.push(`twitter:card is ${meta.get('twitter:card')}, not summary_large_image`)
  problems.push(...imageProblems({ ...page, route: page.route }, context))
  return problems
}

/**
 * Hold every rendered page to the site's metadata standard: its own title,
 * description and address, a description written for a search result, a
 * complete link card whose images the site serves in a format and at a size
 * every preview reads, a card of its own on an article or a package page,
 * and nothing it shares with another indexed page.
 *
 * A page may name another as canonical when that page names itself: the page
 * is then a view of it, its card links to it, and search engines show only
 * the page it names, so the view is left out of the comparison with others.
 *
 * @param pages - Every rendered page's head
 * @param context - The site-wide facts
 * @returns The pages that fall short, each with what is wrong; empty when every page meets the standard
 *
 * @example
 * ```typescript
 * auditPages([readHead(html, '/docs/quick-start/')], {
 *   siteUrl: 'https://www.hyperfrontend.dev',
 *   defaultTitle: 'HyperFrontend',
 *   defaultImage: '/media/card-site/card.dark.png',
 *   readImage: (path) => imageFacts(readFileSync(join('public', path))),
 * })
 * // [] when the page meets the standard
 * ```
 */
export function auditPages(pages: readonly PageHead[], context: AuditContext): PageFindings[] {
  const findings = createMap<string, string[]>()
  const nameOf = (page: PageHead): string => page.route ?? 'not found'
  const isIndexed = (page: PageHead): boolean => page.route !== null && !(page.meta.get('robots') ?? '').includes('noindex')
  const canonicalPages = createSet(
    pages.filter((page) => isIndexed(page) && page.canonical === `${context.siteUrl}${page.route}`).map((page) => page.canonical as string)
  )
  const facts: SiteFacts = { ...context, canonicalPages }
  for (const page of pages) findings.set(nameOf(page), pageProblems(page, facts))
  const indexed = pages.filter((page) => isIndexed(page) && !isView(page, facts))
  for (const [field, read] of [
    ['title', (page: PageHead) => page.title],
    ['description', (page: PageHead) => page.meta.get('description')],
  ] as const) {
    const holders = createMap<string, string[]>()
    for (const page of indexed) {
      const value = read(page)
      if (value) holders.set(value, [...(holders.get(value) ?? []), nameOf(page)])
    }
    for (const names of holders.values()) {
      if (names.length < 2) continue
      for (const name of names) findings.get(name)?.push(`same ${field} as ${names.filter((other) => other !== name).join(', ')}`)
    }
  }
  return [...findings.entries()].filter(([, problems]) => problems.length > 0).map(([page, problems]) => ({ page, problems }))
}
