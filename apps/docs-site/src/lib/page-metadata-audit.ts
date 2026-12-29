import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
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

/**
 * What keeps one page from meeting the standard on its own, before it is
 * compared with the others.
 *
 * @param page - The page's head
 * @param context - The site-wide facts
 * @returns Each problem found
 */
function pageProblems(page: PageHead, context: AuditContext): string[] {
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
  if (page.canonical !== undefined && page.canonical !== url) problems.push(`canonical is ${page.canonical}, not the page's own address`)
  if (meta.has('og:url') && meta.get('og:url') !== url) problems.push(`its card links to ${meta.get('og:url')}, not the page's own address`)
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
  return problems
}

/**
 * Hold every rendered page to the site's metadata standard: its own title,
 * description and address, a description written for a search result, a
 * complete link card, and nothing it shares with another indexed page.
 *
 * @param pages - Every rendered page's head
 * @param context - The site-wide facts
 * @returns The pages that fall short, each with what is wrong; empty when every page meets the standard
 *
 * @example
 * ```typescript
 * auditPages([readHead(html, '/docs/quick-start/')], { siteUrl: 'https://www.hyperfrontend.dev', defaultTitle: 'HyperFrontend' })
 * // [] when the page meets the standard
 * ```
 */
export function auditPages(pages: readonly PageHead[], context: AuditContext): PageFindings[] {
  const findings = createMap<string, string[]>()
  const nameOf = (page: PageHead): string => page.route ?? 'not found'
  for (const page of pages) findings.set(nameOf(page), pageProblems(page, context))
  const indexed = pages.filter((page) => page.route !== null && !(page.meta.get('robots') ?? '').includes('noindex'))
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
