#!/usr/bin/env node
import type { ImageFacts } from '../src/lib/image-facts'
import type { PageHead } from '../src/lib/page-metadata-audit'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, posix, relative, resolve, sep } from 'node:path'
import { logger } from '@hyperfrontend/logging'
import { imageFacts } from '../src/lib/image-facts'
import { DEFAULT_OG_IMAGE, DEFAULT_TITLE } from '../src/lib/metadata'
import { auditPages, readHead } from '../src/lib/page-metadata-audit'
import { SITE_URL } from '../src/lib/site'

logger.setLogLevel('log')

/** Where `next build` writes every prerendered page, in a server build and in a static export alike. */
const PAGES_DIR = resolve(__dirname, '../.next/server/app')

/** Where the site's static files are served from. */
const PUBLIC_DIR = resolve(__dirname, '../public')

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
 * What the site serves at a path, when it is an image: a static file, or the
 * body Next prerendered for an image route such as the site's own card.
 *
 * @param path - Site-relative path, with a leading slash
 * @returns The image's format and size, or null when nothing readable is served there
 */
function readImage(path: string): ImageFacts | null {
  const file = [join(PUBLIC_DIR, path), join(PAGES_DIR, `${path}.body`)].find((candidate) => existsSync(candidate))
  return file === undefined ? null : imageFacts(readFileSync(file))
}

/**
 * Every prerendered page's head.
 *
 * @returns The heads, in no particular order
 */
function readPages(): PageHead[] {
  return readdirSync(PAGES_DIR, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map((entry) => relative(PAGES_DIR, join(entry.parentPath, entry.name)).split(sep).join(posix.sep))
    .filter((file) => !FRAMEWORK_PAGES.includes(file))
    .map((file) => readHead(readFileSync(join(PAGES_DIR, file), 'utf-8'), routeOf(file)))
}

/**
 * Fail the build when a rendered page falls short of the metadata standard,
 * so a page cannot ship with a cut, missing, borrowed or duplicated
 * description, or a link card that presents it as another page.
 */
function validateMetadata(): void {
  logger.log('🏷️  Validating page metadata...\n')
  if (!existsSync(PAGES_DIR)) {
    logger.error(`❌ No prerendered pages at ${PAGES_DIR}: run next build first.`)
    process.exit(1)
  }
  const pages = readPages()
  const findings = auditPages(pages, { siteUrl: SITE_URL, defaultTitle: DEFAULT_TITLE, defaultImage: DEFAULT_OG_IMAGE.url, readImage })
  logger.log(`📄 Pages: ${pages.length}`)
  if (findings.length === 0) {
    logger.log('✅ Every page describes itself, in full, as itself.')
    return
  }
  logger.error(`\n❌ ${findings.length} page(s) fall short of the metadata standard:\n`)
  for (const { page, problems } of findings.sort((a, b) => a.page.localeCompare(b.page))) {
    logger.error(`  ${page}`)
    for (const problem of problems) logger.error(`    - ${problem}`)
  }
  logger.error(
    [
      '',
      'Where a description comes from:',
      '  a hand-written page: the getPageMetadata call in its page.tsx',
      '  a guide: the description in its content/guides/<slug>/meta.json',
      '  an article: the description in its content/articles/<slug>.md frontmatter',
      "  a package page: the description line of the package's README, mirrored into its package.json",
      '  an entry point or architecture page: the opening sentences of the README or ARCHITECTURE.md it renders',
      '  any other library page: its helper in src/lib/metadata.ts',
      '',
      'Where a card comes from:',
      '  an article: drawn by scripts/generate-article-cards.ts from the heroImage in its frontmatter',
      '  a package page, or a guide about one package: recorded by tools/media/scenes/package-cards.scene.ts (npx hf run tool-media:media --scene=card-<name>)',
      '  a page in a solution, or a guide most of whose packages it claims (src/lib/nearest-card.ts): recorded by tools/media/scenes/solution-cards.scene.ts (npx hf run tool-media:media --scene=card-solution-<id>)',
      '  any other page: the site card, recorded by tools/media/scenes/site-card.scene.ts (npx hf run tool-media:media --scene=card-site)',
      'The standard is described in src/lib/page-description.ts and src/lib/page-metadata-audit.ts.',
    ].join('\n')
  )
  process.exit(1)
}

if (require.main === module) validateMetadata()

export { validateMetadata }
