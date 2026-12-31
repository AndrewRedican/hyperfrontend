/**
 * Holds the rendered site to what a crawler needs to find, follow and trust every page: links
 * that resolve, in the form the site names canonical, a sitemap that lists exactly the pages to
 * index, and a path of links down to every page from the page above it.
 *
 * @module lib/discoverability-audit
 */

import type { PageFindings } from './page-metadata-audit'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { canonicalHref, linkedPageRoute } from './canonical-href'
import { elementIds } from './duplicate-ids'
import { readHead } from './page-metadata-audit'

/** A JSON-LD block that parsed. */
export interface ParsedJsonLd {
  /** The block's value */
  parsed: unknown
}

/** A JSON-LD block that did not parse. */
export interface InvalidJsonLd {
  /** The start of the block's text */
  invalid: string
}

/** What one rendered page offers a crawler beyond its head's metadata. */
export interface RenderedPage {
  /** Site-relative route with a trailing slash; `null` for the not-found page */
  route: string | null
  /** Whether the page asks to be left out of search results */
  noindex: boolean
  /** `<link rel="canonical">`, absolute */
  canonical?: string
  /** Every `<a href>` the page renders, as written, outside script and style blocks */
  links: string[]
  /** Every element id the page renders */
  ids: ReadonlySet<string>
  /** How many `<h1>` elements the page renders */
  h1: number
  /** Each JSON-LD block, parsed, or the text that failed to parse */
  jsonLd: Array<ParsedJsonLd | InvalidJsonLd>
  /** `href` of each `<link rel="alternate">` that names a Markdown file */
  markdownAlternates: string[]
}

/** The site-wide facts each page is compared with. */
export interface DiscoverabilityContext {
  /** Absolute origin the site is served from, without a trailing slash */
  siteUrl: string
  /** Every `<loc>` of the sitemap, absolute */
  sitemap: readonly string[]
  /** Whether the site serves a file at a site-relative path such as `/llms.txt` */
  fileExists: (path: string) => boolean
  /** Routes of the pages that read their fragment as state, such as which item to show, rather than as an element to scroll to */
  stateFragmentPages?: ReadonlySet<string>
}

/**
 * A whole script or style block, which a page renders none of, an `<a>` tag's `href`, or the
 * start of an `<h1>`. A block ends at its first closing tag, as a browser ends it, so a link or
 * heading quoted inside one is consumed with the block rather than read as markup.
 */
const BLOCK_LINK_OR_H1 = /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>|<a\b[^>]*?\shref="([^"]*)"|<h1\b/gi

/** The links and top-level headings a page renders, outside its script and style blocks. */
interface RenderedMarkup {
  /** Every `<a href>`, as written, unescaped */
  links: string[]
  /** How many `<h1>` elements there are */
  h1: number
}

/**
 * The links and top-level headings a page renders, outside its script and style blocks.
 *
 * @param html - The page as written to disk
 * @returns Each `href` as written, unescaped, and how many `<h1>` elements there are
 */
function renderedLinksAndHeadings(html: string): RenderedMarkup {
  const links: string[] = []
  let h1 = 0
  for (const match of html.matchAll(BLOCK_LINK_OR_H1)) {
    if (match[1] !== undefined) continue
    if (match[2] !== undefined) links.push(unescape(match[2]))
    else h1 += 1
  }
  return { links, h1 }
}

/** Characters HTML escapes in attribute values. */
const ENTITIES: Readonly<Record<string, string>> = { '&amp;': '&', '&quot;': '"', '&#x27;': "'", '&#39;': "'", '&lt;': '<', '&gt;': '>' }

/**
 * Undo the escaping React applies to attribute values.
 *
 * @param text - Escaped text
 * @returns The text as written
 */
function unescape(text: string): string {
  return text.replace(/&(?:amp|quot|#x27|#39|lt|gt);/g, (entity) => ENTITIES[entity] ?? entity)
}

/**
 * Read what a rendered page offers a crawler.
 *
 * @param html - The page as written to disk
 * @param route - The page's route, or `null` for the not-found page
 * @returns The page's links, ids, headings, structured data and alternates
 * @example
 * ```typescript
 * readRenderedPage('<head></head><h1>Guides</h1><a href="/docs/">Docs</a>', '/docs/guides/').links // ['/docs/']
 * ```
 */
export function readRenderedPage(html: string, route: string | null): RenderedPage {
  const head = readHead(html, route)
  const end = html.indexOf('</head>')
  const headHtml = end === -1 ? '' : html.slice(0, end)
  const { links, h1 } = renderedLinksAndHeadings(html)
  const jsonLd = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((match) => {
    const text = match[1] as string
    try {
      return { parsed: parse(text) as unknown }
    } catch {
      return { invalid: text.slice(0, 120) }
    }
  })
  return {
    route,
    noindex: (head.meta.get('robots') ?? '').includes('noindex'),
    canonical: head.canonical,
    links,
    ids: createSet(elementIds(html)),
    h1,
    jsonLd,
    markdownAlternates: [...headHtml.matchAll(/<link ([^>]*?)\/?>/g)]
      .map((match) => match[1] as string)
      .filter((tag) => /\srel="alternate"|^rel="alternate"/.test(tag) && tag.includes('type="text/markdown"'))
      .map((tag) => unescape(tag.match(/href="([^"]*)"/)?.[1] ?? '')),
  }
}

/**
 * The problem with one link a page renders, or null when it resolves as written.
 *
 * @param href - The link as written
 * @param page - The page rendering it
 * @param pages - Every rendered page, by route
 * @param context - The site-wide facts
 * @returns The problem, in words a writer can act on, or null
 */
function linkProblem(
  href: string,
  page: RenderedPage,
  pages: ReadonlyMap<string, RenderedPage>,
  context: DiscoverabilityContext
): string | null {
  if (href.startsWith('#')) {
    const id = decodeURIComponent(href.slice(1))
    return id === '' || page.ids.has(id) ? null : `links to #${id}, which the page does not render`
  }
  const relative = canonicalHref(href)
  // why: a link elsewhere is left as written, and one to this site always comes back site-relative
  if (!relative.startsWith('/')) return null
  if (!href.startsWith('/') && href !== context.siteUrl && !href.startsWith(`${context.siteUrl}/`))
    return `links to ${href}, an address that redirects to ${context.siteUrl}`
  const route = linkedPageRoute(href)
  if (route === null) {
    const path = relative.split(/[?#]/)[0] as string
    return path.startsWith('/_next/') || context.fileExists(path) ? null : `links to ${href}, a file the site does not serve`
  }
  const target = pages.get(route)
  if (target === undefined) return `links to ${href}, which is not a page`
  const written = href.startsWith('/') ? href : href.slice(context.siteUrl.length) || '/'
  if (written !== relative) return `links to ${href} rather than ${relative}, the address the page names canonical`
  const hash = href.indexOf('#')
  if (hash === -1 || context.stateFragmentPages?.has(route)) return null
  const id = decodeURIComponent(href.slice(hash + 1))
  return id === '' || target.ids.has(id) ? null : `links to ${href}, but ${route} renders no element #${id}`
}

/**
 * The sitemap page each page sits below: the longest route that is a prefix of its own.
 *
 * @param route - A page's route
 * @param listed - Every route the sitemap lists
 * @returns The nearest listed ancestor's route, or null for the home page
 */
function nearestListedAncestor(route: string, listed: ReadonlySet<string>): string | null {
  const segments = route.split('/').filter(Boolean)
  for (let length = segments.length - 1; length >= 0; length--) {
    const ancestor = length === 0 ? '/' : `/${segments.slice(0, length).join('/')}/`
    if (listed.has(ancestor)) return ancestor
  }
  return null
}

/** One step of a JSON-LD trail or list, as far as the audit reads it. */
interface ListedItem {
  /** The address a `BreadcrumbList` step names */
  item?: unknown
  /** The address an `ItemList` element names */
  url?: unknown
}

/** A JSON-LD block, as far as the audit reads it. */
interface ListBlock {
  /** The schema.org type */
  '@type'?: string
  /** The steps or elements of a trail or a list */
  itemListElement?: ListedItem[]
}

/**
 * The site-relative routes of the pages a JSON-LD block names as its trail or its list.
 *
 * @param data - One parsed JSON-LD block
 * @param siteUrl - The site's origin
 * @returns Each named address, keyed `item` or `url` as the block wrote it
 */
function namedAddresses(data: unknown, siteUrl: string): string[] {
  const block = data as ListBlock
  if (block['@type'] !== 'BreadcrumbList' && block['@type'] !== 'ItemList') return []
  return (block.itemListElement ?? [])
    .map((element) => element.item ?? element.url)
    .filter((address): address is string => typeof address === 'string' && address.startsWith(siteUrl))
}

/**
 * Hold every rendered page to what makes the site discoverable:
 *
 * - every link resolves: to a page, a file the site serves, or an element the page renders;
 * - a link to a page is written in the trailing-slash form the page names canonical;
 * - the sitemap lists every indexed page that names itself canonical, and only those;
 * - every listed page is linked from the listed page above it, in the HTML as served;
 * - every indexed page has one `<h1>`;
 * - JSON-LD parses, and the trails and lists it declares name indexed pages;
 * - a Markdown alternate a page advertises is a file the site serves.
 *
 * @param pages - Every rendered page
 * @param context - The site-wide facts
 * @returns The pages that fall short, each with what is wrong; empty when every page meets the standard
 * @example
 * ```typescript
 * auditDiscoverability(pages, { siteUrl: 'https://www.hyperfrontend.dev', sitemap: locs, fileExists })
 * // [] when every page is reachable, linked canonically and listed
 * ```
 */
export function auditDiscoverability(pages: readonly RenderedPage[], context: DiscoverabilityContext): PageFindings[] {
  const findings = createMap<string, string[]>()
  const report = (page: string, problem: string): void => {
    findings.set(page, [...(findings.get(page) ?? []), problem])
  }
  const byRoute = createMap(pages.filter((page) => page.route !== null).map((page): [string, RenderedPage] => [page.route as string, page]))
  const listed = createSet(context.sitemap.map((loc) => (loc.startsWith(context.siteUrl) ? loc.slice(context.siteUrl.length) : loc)))

  for (const page of pages) {
    const name = page.route ?? 'not found'
    for (const href of createSet(page.links)) {
      const problem = linkProblem(href, page, byRoute, context)
      if (problem !== null) report(name, problem)
    }
    for (const alternate of page.markdownAlternates) {
      const path = alternate.startsWith(context.siteUrl) ? alternate.slice(context.siteUrl.length) : alternate
      if (!context.fileExists(path)) report(name, `advertises ${alternate} as its Markdown, a file the site does not serve`)
    }
    for (const block of page.jsonLd) {
      if ('invalid' in block) {
        report(name, `carries JSON-LD that does not parse: ${block.invalid}`)
        continue
      }
      for (const address of namedAddresses(block.parsed, context.siteUrl)) {
        // why: a trail ends at the page that carries it, which is the page whatever it asks of search engines
        if (address.slice(context.siteUrl.length) === page.route) continue
        const named = byRoute.get(address.slice(context.siteUrl.length))
        if (named === undefined) report(name, `its JSON-LD names ${address}, which is not a page`)
        else if (named.noindex) report(name, `its JSON-LD names ${address}, which asks to be left out of search results`)
      }
    }
    if (page.route === null || page.noindex) continue
    if (page.h1 !== 1) report(name, `renders ${page.h1} <h1> elements rather than one`)
    const own = `${context.siteUrl}${page.route}`
    if (page.canonical === own && !listed.has(page.route)) report(name, 'names itself canonical but the sitemap leaves it out')
  }

  for (const route of listed) {
    const page = byRoute.get(route)
    if (page === undefined) {
      report(route, 'the sitemap lists it, but no page renders there')
      continue
    }
    if (page.noindex) report(route, 'the sitemap lists it, but it asks to be left out of search results')
    else if (page.canonical !== `${context.siteUrl}${route}`)
      report(route, `the sitemap lists it, but it names ${page.canonical ?? 'no page'} canonical`)
    const parent = nearestListedAncestor(route, listed)
    if (parent === null) continue
    const linked = (byRoute.get(parent)?.links ?? []).some((href) => linkedPageRoute(href) === route)
    if (!linked) report(route, `${parent}, the page above it, renders no link to it`)
  }

  return [...findings.entries()].map(([page, problems]) => ({ page, problems }))
}
