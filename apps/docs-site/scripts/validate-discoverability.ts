#!/usr/bin/env node
import type { RenderedPage } from '../src/lib/discoverability-audit'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, posix, relative, resolve, sep } from 'node:path'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { logger } from '@hyperfrontend/logging'
import { auditDiscoverability, readRenderedPage } from '../src/lib/discoverability-audit'
import { SITE_URL } from '../src/lib/site'

logger.setLogLevel('log')

/** Where `next build` writes every prerendered page and route handler answer, in a server build and in a static export alike. */
const PAGES_DIR = resolve(__dirname, '../.next/server/app')

/** What `next build` copies into the site as it is. */
const PUBLIC_DIR = resolve(__dirname, '../public')

/**
 * Pages whose fragment names state the page restores, not an element it renders, so a link's
 * fragment is not looked for among their ids. Keep this list minimal: every entry needs a reason.
 */
const STATE_FRAGMENT_PAGES = createSet([
  // why: the fragment names the demo the gallery centres, read by its carousel; an element carrying it would make the browser scroll the page instead
  '/demos/',
])

/** Pages Next renders for itself rather than for a route of the site. */
const FRAMEWORK_PAGES = ['_global-error.html']

/**
 * The route a prerendered page answers at.
 *
 * @param file - The page's path below the pages directory, with forward slashes
 * @returns The trailing-slash route, or null for the not-found page
 */
function routeOf(file: string): string | null {
  if (file === '_not-found.html') return null
  if (file === 'index.html') return '/'
  return `/${file.slice(0, -'.html'.length)}/`
}

/**
 * Every prerendered page, read for what it offers a crawler.
 *
 * @returns The pages, in no particular order
 */
function readPages(): RenderedPage[] {
  return readdirSync(PAGES_DIR, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map((entry) => relative(PAGES_DIR, join(entry.parentPath, entry.name)).split(sep).join(posix.sep))
    .filter((file) => !FRAMEWORK_PAGES.includes(file))
    .map((file) => readRenderedPage(readFileSync(join(PAGES_DIR, file), 'utf-8'), routeOf(file)))
}

/**
 * Whether the site serves a file at a path: one copied from `public/`, or the answer of a
 * route handler such as the sitemap or the feed.
 *
 * @param path - Site-relative path, starting with `/`
 * @returns True when the path is served
 */
function fileExists(path: string): boolean {
  const name = decodeURIComponent(path).slice(1)
  const copied = join(PUBLIC_DIR, name)
  return (existsSync(copied) && statSync(copied).isFile()) || existsSync(join(PAGES_DIR, `${name}.body`))
}

/**
 * Fail the build when the rendered site would hand a crawler a broken or non-canonical link, a
 * sitemap that disagrees with its pages, or a page no link above it leads to.
 */
function validateDiscoverability(): void {
  logger.log('🧭 Validating discoverability...\n')
  const sitemapFile = join(PAGES_DIR, 'sitemap.xml.body')
  if (!existsSync(sitemapFile)) {
    logger.error(`❌ No prerendered sitemap at ${sitemapFile}: run next build first.`)
    process.exit(1)
  }
  const sitemap = [...readFileSync(sitemapFile, 'utf-8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1] as string)
  const pages = readPages()
  const findings = auditDiscoverability(pages, { siteUrl: SITE_URL, sitemap, fileExists, stateFragmentPages: STATE_FRAGMENT_PAGES })
  logger.log(`📄 Pages: ${pages.length}`)
  logger.log(`🗺️  Sitemap URLs: ${sitemap.length}`)
  if (findings.length === 0) {
    logger.log('✅ Every page is listed, linked from the page above it, and links only to what the site serves.')
    return
  }
  const problems = findings.reduce((count, { problems: each }) => count + each.length, 0)
  logger.error(`\n❌ ${problems} problem(s) on ${findings.length} page(s):\n`)
  for (const { page, problems: each } of findings.sort((a, b) => a.page.localeCompare(b.page))) {
    logger.error(`  ${page}`)
    for (const problem of each) logger.error(`    - ${problem}`)
  }
  logger.error(
    [
      '',
      'Where a link comes from:',
      '  a breadcrumb: src/lib/breadcrumb-trail.ts, which links the pages the navigation data and UNLISTED_PAGES name',
      '  a link in a document: its markdown, rendered through src/lib/markdown.ts, which writes every link to a page in its canonical form',
      '  any other link: the component that renders it; write a page link with a trailing slash, or through next/link, which adds it',
      'Where a page is listed: src/app/sitemap.ts. The standard is described in src/lib/discoverability-audit.ts.',
    ].join('\n')
  )
  process.exit(1)
}

if (require.main === module) validateDiscoverability()

export { validateDiscoverability }
