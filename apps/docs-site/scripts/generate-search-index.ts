import type { TypeDocOutput } from '../src/components/api-reference/types'
import type { SearchDocument, SearchIndex } from '../src/lib/search/search-contract'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { logger } from '@hyperfrontend/logging'
import { moduleSubpath, symbolRoutes } from '../src/components/api-reference/api-entries'
import { collectModules } from '../src/components/api-reference/api-exports'
import { getAllArticles } from '../src/lib/articles'
import { libraryRoute } from '../src/lib/library-routes'
import { docsNavigation, mainNavLinks } from '../src/lib/navigation'
import { preparePackageReadme } from '../src/lib/package-readme'
import { PRODUCTS } from '../src/lib/products'
import { extractMarkdownSections } from '../src/lib/slug'
import { SUPPORT_ROUTE } from '../src/lib/support'

const OUTPUT_DIR = resolve(__dirname, '../.generated')
const PUBLIC_INDEX = resolve(__dirname, '../public/search-index.json')

/** Minimal shape of a navigation item for traversal. */
interface NavNode {
  /** Display slug */
  slug: string
  /** Full npm package name, when the item is a package */
  packageName?: string
  /** Route, when the item links somewhere */
  href?: string
  /** Nested items */
  children?: NavNode[]
}

/** One library entry read from the generated docs manifest. */
interface ManifestLibrary {
  /** Display name */
  name: string
  /** npm package name */
  packageName: string
  /** Generated-content slug */
  slug: string
  /** Library category */
  category: string
  /** Package description */
  description: string
  /** Package keywords */
  keywords: string[]
}

/** The generated docs manifest, narrowed to what the index producer reads. */
interface DocsManifest {
  /** Documented libraries */
  libraries: ManifestLibrary[]
}

/**
 * Read markdown sections from a generated file, when it exists.
 *
 * @param relativePath - Path under `.generated/`
 * @param prepare - Reduces the file to the markdown its page renders, when the page renders less than the file holds
 * @returns Sections, or undefined when the file is absent or has none
 */
function sectionsFrom(relativePath: string, prepare: (markdown: string) => string = (markdown) => markdown) {
  const filePath = join(OUTPUT_DIR, relativePath)
  if (!existsSync(filePath)) return undefined
  const sections = extractMarkdownSections(prepare(readFileSync(filePath, 'utf-8'))).map(({ title, anchor }) => ({ title, anchor }))
  return sections.length > 0 ? sections : undefined
}

/**
 * A package README as its documentation page renders it.
 *
 * The page claims a few README sections and shows them as metadata rather than
 * as document body, so indexing the file as written would offer a reader a
 * deep link to a heading that is not on the page.
 *
 * @param markdown - The generated package README
 * @returns The markdown the page actually renders
 */
function renderedPackageReadme(markdown: string): string {
  return preparePackageReadme(markdown).body
}

/**
 * Each exported symbol name of a library, with the page that documents it: the deepest entry
 * exporting it, or the landing page when several share that depth (`symbolRoutes`), which is
 * where a link to the symbol lands everywhere else on the site.
 *
 * @param slug - Generated-content library slug
 * @param packageName - The library's npm name
 * @param route - The library's landing route, without a trailing slash
 * @returns Name and page route, without a trailing slash, in name order
 */
function collectApiSymbols(slug: string, packageName: string, route: string): Array<[string, string]> {
  const apiPath = join(OUTPUT_DIR, 'api', slug, 'api.json')
  if (!existsSync(apiPath)) return []
  const routes = symbolRoutes(parse(readFileSync(apiPath, 'utf-8')) as TypeDocOutput, packageName, `${route}/`)
  return entries(routes)
    .map(([name, page]): [string, string] => [name, page.replace(/\/$/, '')])
    .sort(([a], [b]) => a.localeCompare(b))
}

/**
 * The platform entry points each shared page of an isomorphic library documents, as search
 * terms, so a search for `@hyperfrontend/network-protocol/browser/channel` finds the shared
 * reference that page renders.
 *
 * @param slug - Generated-content library slug
 * @param packageName - The library's npm name
 * @param route - The library's landing route, without a trailing slash
 * @returns Each shared page's route, without a trailing slash, with its platforms' import paths and nested subpaths
 */
function collectMirrorTerms(slug: string, packageName: string, route: string): Map<string, string[]> {
  const terms = createMap<string, string[]>()
  const apiPath = join(OUTPUT_DIR, 'api', slug, 'api.json')
  if (!existsSync(apiPath)) return terms
  for (const module of collectModules(parse(readFileSync(apiPath, 'utf-8')) as TypeDocOutput)) {
    if (!module.mirrors) continue
    const subpath = moduleSubpath(packageName, module.name)
    // why: a platform root's own subpath, `browser` or `node`, names no entry a reader would search for, so only a nested one is a term
    const mirrorTerms = module.mirrors.flatMap((mirror) =>
      mirror.subpath.includes('/') ? [mirror.importPath, mirror.subpath] : [mirror.importPath]
    )
    terms.set(subpath === '' ? route : `${route}/${subpath}`, mirrorTerms)
  }
  return terms
}

/**
 * Walk the navigation tree, emitting one document per linked route that no
 * richer source already covers.
 *
 * @param nodes - Navigation items
 * @param seen - Routes already emitted by richer sources
 * @param parentPackage - Nearest ancestor package name
 * @param documents - Accumulator
 * @param mirrorTerms - The platform import paths of each shared page of an isomorphic library, by route
 */
function collectNavDocuments(
  nodes: NavNode[],
  seen: Set<string>,
  parentPackage: string | undefined,
  documents: SearchDocument[],
  mirrorTerms: ReadonlyMap<string, string[]> = createMap()
): void {
  for (const node of nodes) {
    const ownPackage = node.packageName ?? parentPackage
    if (node.href && !seen.has(node.href)) {
      seen.add(node.href)
      const segments = node.href.split('/').filter(Boolean)
      const isSubmodule = node.href.startsWith('/docs/libraries/') && segments.length > 3
      // why: Many libraries expose a submodule of the same name (parse, models, operations); the import path is what makes a result identifiable
      const subpath = isSubmodule ? segments.slice(3).join('/') : ''
      documents.push({
        url: node.href,
        title: isSubmodule && ownPackage ? `${ownPackage}/${subpath}` : node.slug,
        kind: isSubmodule ? 'submodule' : 'page',
        description: isSubmodule && ownPackage ? `${subpath} entry point of ${ownPackage}` : undefined,
        package: isSubmodule ? ownPackage : undefined,
        terms: isSubmodule ? [...createSet([node.slug, subpath, ...(mirrorTerms.get(node.href) ?? [])])] : undefined,
      })
    }
    if (node.children) {
      collectNavDocuments(node.children, seen, ownPackage, documents, mirrorTerms)
    }
  }
}

/**
 * Compile the omni-search index over libraries, API symbols, submodules,
 * guides, articles, product pages and hand-authored pages, and emit it to
 * `public/search-index.json`, or to another file for a review that must not
 * write the shared output.
 *
 * The output honors the contract in `src/lib/search/search-contract.ts`:
 * deterministic ordering, no timestamps, every entry addressable.
 *
 * @param outputPath - Where to write the index; the site's public copy by default
 */
function generateSearchIndex(outputPath: string = PUBLIC_INDEX): void {
  logger.log('🔍 Compiling search index...')

  const documents: SearchDocument[] = []
  const seen = createSet<string>()

  const manifestPath = join(OUTPUT_DIR, 'manifest.json')
  const manifest: DocsManifest = existsSync(manifestPath) ? parse(readFileSync(manifestPath, 'utf-8')) : { libraries: [] }

  const mirrorTerms = createMap<string, string[]>()
  for (const library of manifest.libraries) {
    const route = libraryRoute(library.slug, library.category)
    seen.add(route)
    for (const [page, terms] of collectMirrorTerms(library.slug, library.packageName, route)) mirrorTerms.set(page, terms)
    const keywords = isArray(library.keywords) ? library.keywords : []
    const landingTerms = [...keywords, ...(mirrorTerms.get(route) ?? [])]
    documents.push({
      url: route,
      title: library.name,
      kind: 'library',
      description: library.description || undefined,
      package: library.packageName,
      terms: landingTerms.length > 0 ? landingTerms : undefined,
      sections: sectionsFrom(`docs/${library.slug}/readme.md`, renderedPackageReadme),
    })

    const architectureSections = sectionsFrom(`docs/${library.slug}/architecture.md`)
    if (existsSync(join(OUTPUT_DIR, 'docs', library.slug, 'architecture.md'))) {
      seen.add(`${route}/architecture`)
      documents.push({
        url: `${route}/architecture`,
        title: `${library.name} architecture`,
        kind: 'architecture',
        package: library.packageName,
        sections: architectureSections,
      })
    }

    if (existsSync(join(OUTPUT_DIR, 'docs', library.slug, 'rules.md'))) {
      seen.add(`${route}/rules`)
      documents.push({
        url: `${route}/rules`,
        title: `${library.name} rule catalogue`,
        kind: 'page',
        package: library.packageName,
        sections: sectionsFrom(`docs/${library.slug}/rules.md`),
      })
    }

    for (const [symbol, page] of collectApiSymbols(library.slug, library.packageName, route)) {
      documents.push({
        url: page,
        anchor: `api-${symbol}`,
        title: symbol,
        kind: 'api',
        package: library.packageName,
      })
    }
  }

  const guidesIndexPath = join(OUTPUT_DIR, 'guides', 'index.json')
  if (existsSync(guidesIndexPath)) {
    const guideIndex = parse(readFileSync(guidesIndexPath, 'utf-8'))
    for (const guide of guideIndex.guides) {
      seen.add(guide.route)
      documents.push({
        url: guide.route,
        title: guide.title,
        kind: 'guide',
        // why: the description is the guide's one-line summary, which reads as a result's context line and names its subject in the corpus's own terms; the problem statement is first-person prose a reader's words match by accident
        description: guide.description || guide.problem,
        package: guide.packages[0],
        terms: [...guide.packages, ...guide.keywords],
        sections: sectionsFrom(`guides/${guide.slug}/guide.md`),
      })
    }
  }

  for (const article of getAllArticles()) {
    const route = `/articles/${article.slug}`
    seen.add(route)
    const sections = extractMarkdownSections(article.content).map(({ title, anchor }) => ({ title, anchor }))
    documents.push({
      url: route,
      title: article.title,
      kind: 'article',
      description: article.description || undefined,
      terms: [...article.tags, ...article.packages, article.category].filter(Boolean),
      sections: sections.length > 0 ? sections : undefined,
    })
  }

  if (existsSync(join(OUTPUT_DIR, 'docs', 'architecture.md'))) {
    seen.add('/architecture')
    documents.push({
      url: '/architecture',
      title: 'Architecture',
      kind: 'architecture',
      description: 'How the three solutions and the focused libraries fit together',
      sections: sectionsFrom('docs/architecture.md'),
    })
  }
  if (existsSync(join(OUTPUT_DIR, 'docs', 'contributing.md'))) {
    seen.add('/docs/contributing')
    documents.push({
      url: '/docs/contributing',
      title: 'Contributing',
      kind: 'page',
      sections: sectionsFrom('docs/contributing.md'),
    })
  }

  // why: the fit assessment is linked from the docs landing page rather than the sidebar, so nav traversal never reaches it and site search would miss the one page that answers "which approach do I need"
  seen.add('/docs/is-hyperfrontend-right-for-you')
  documents.push({
    url: '/docs/is-hyperfrontend-right-for-you',
    title: 'Is HyperFrontend right for you?',
    kind: 'page',
    description: 'A short assessment that names the microfrontend approach your constraints allow, or tells you that you need none',
    terms: [
      'microfrontend',
      'decision',
      'assessment',
      'fit',
      'compare',
      'alternatives',
      'module federation',
      'single-spa',
      'iframe',
      'should I use microfrontends',
    ],
  })

  // why: the navigation names the page in one word, and the words a reader reaches for when they want a person (contact, help, email) are not that word
  seen.add(SUPPORT_ROUTE.replace(/\/$/, ''))
  documents.push({
    url: SUPPORT_ROUTE.replace(/\/$/, ''),
    title: 'Support',
    kind: 'page',
    description: 'Write to the project with a question, feedback, or a request for help, and see the ways to support it back',
    terms: ['contact', 'help', 'email', 'mail', 'question', 'feedback', 'get help', 'contribute'],
  })

  // why: a product page is indexed only once it is published; until then the product's links lead to its package, which is already indexed
  for (const product of PRODUCTS) {
    if (product.page !== 'live') continue
    seen.add(product.route)
    documents.push({
      url: product.route,
      title: product.name,
      kind: 'page',
      description: product.proposition,
      package: product.packageName,
      terms: ['product', product.id],
    })
  }

  collectNavDocuments(docsNavigation as NavNode[], seen, undefined, documents, mirrorTerms)
  collectNavDocuments(mainNavLinks as NavNode[], seen, undefined, documents, mirrorTerms)

  documents.sort((a, b) => a.url.localeCompare(b.url) || (a.anchor ?? '').localeCompare(b.anchor ?? '') || a.title.localeCompare(b.title))

  const index: SearchIndex = { schemaVersion: 1, documents }
  writeFileSync(outputPath, stringify(index))
  logger.log(`  ${documents.length} documents indexed → ${relative(process.cwd(), outputPath)}\n`)
}

if (require.main === module) {
  // why: `--out <file>` lets a review or benchmark compile the index without overwriting the copy a running site serves
  const outFlag = process.argv.indexOf('--out')
  logger.setLogLevel('log')
  generateSearchIndex(outFlag > 0 && process.argv[outFlag + 1] ? resolve(process.argv[outFlag + 1]) : PUBLIC_INDEX)
}

export { generateSearchIndex }
