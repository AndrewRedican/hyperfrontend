import type { ApiLinkIndex, PackageSymbolLinks } from '@/components/api-reference/api-link-context'
import type { TypeDocOutput } from '@/components/api-reference/types'
import type { DocumentOrigin } from '@/lib/document-links'
import type { EcosystemLibrary } from '@/lib/ecosystem'
import type { PackageCompatibility, PackageOutput } from '../../scripts/package-facts.types'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { symbolRoutes } from '@/components/api-reference/api-entries'
import { LIBRARIES } from '@/lib/content'
import { transformDocumentLinks } from '@/lib/document-links'
import { npmVersionUrl } from '@/lib/npm-url'
import { leadDescription } from '@/lib/page-description'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { values } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

const GENERATED_DIR = resolve(process.cwd(), '.generated')
const DOCS_DIR = join(GENERATED_DIR, 'docs')
const API_DIR = join(GENERATED_DIR, 'api')
const WORKSPACE_ROOT = resolve(process.cwd(), '../..')

/**
 * Map of URL slugs to generated content slugs for utils packages
 * URL path: /docs/libraries/utils/{shortSlug} -> Generated slug: {shortSlug}-utils
 */
const UTILS_SLUG_MAP: Record<string, string> = {
  data: 'data-utils',
  function: 'function-utils',
  'immutable-api': 'immutable-api-utils',
  json: 'json-utils',
  list: 'list-utils',
  'random-generator': 'random-generator-utils',
  string: 'string-utils',
  time: 'time-utils',
  ui: 'ui-utils',
}

/**
 * Convert a URL slug to the corresponding generated content slug.
 *
 * Accepts both the short form used by library landing pages (e.g., `string`) and
 * the full URL slug carried in `LibraryInfo` (e.g., `utils/string`). Either yields
 * the canonical generated-content directory name (`string-utils`).
 *
 * @param slug - The URL slug (e.g., 'data', 'utils/data', or 'nexus')
 * @returns The generated content slug (e.g., 'data-utils' or 'nexus')
 */
function resolveGeneratedSlug(slug: string): string {
  if (UTILS_SLUG_MAP[slug]) return UTILS_SLUG_MAP[slug]
  if (slug.startsWith('utils/')) {
    const short = slug.slice('utils/'.length)
    if (UTILS_SLUG_MAP[short]) return UTILS_SLUG_MAP[short]
  }
  return slug
}

/**
 * Single library entry in the documentation manifest.
 */
interface ManifestLibrary {
  /** Library display name */
  name: string
  /** npm package name */
  packageName: string
  /** URL slug */
  slug: string
  /** Library category */
  category: string
  /** Path to README file (null if missing) */
  readme: string | null
  /** Path to architecture doc (null if missing) */
  architecture: string | null
  /** Whether API docs exist */
  hasApi: boolean
  /** Keywords from package.json */
  keywords: string[]
  /** Description from package.json */
  description: string
  /** Released version, empty when the package.json carries none */
  version?: string
  /** Whether the package is withheld from the registry */
  isPrivate?: boolean
  /** SPDX license identifier from package.json */
  license?: string
  /** Runtime compatibility the package declares in its project.json */
  compatibility?: PackageCompatibility | null
  /** Whether any of its entry points is isomorphic */
  isomorphic?: boolean
  /** Formats the package's build target emits */
  outputs?: PackageOutput[]
}

/**
 * Availability flags for top-level (non-library) documentation pages.
 */
interface ManifestRootDocs {
  /** Whether architecture doc exists */
  architecture: boolean
  /** Whether contributing doc exists */
  contributing: boolean
}

/**
 * Documentation manifest containing library metadata and generation info.
 */
interface Manifest {
  /** Timestamp when docs were generated */
  generatedAt: string
  /** Library metadata entries */
  libraries: ManifestLibrary[]
  /** Root documentation availability */
  rootDocs: ManifestRootDocs
}

/**
 * Load and parse the documentation manifest file
 *
 * @returns The manifest object or null if not found
 */
export function getManifest(): Manifest | null {
  const manifestPath = join(GENERATED_DIR, 'manifest.json')

  if (!existsSync(manifestPath)) {
    return null
  }

  return parse(readFileSync(manifestPath, 'utf-8'))
}

/**
 * The folder a library's documents are written in.
 *
 * @param generatedSlug - The library's generated content slug
 * @returns The workspace-relative folder, or null for a slug no library carries
 */
function librarySourceDirectory(generatedSlug: string): string | null {
  const library = LIBRARIES.find((entry) => resolveGeneratedSlug(entry.slug) === generatedSlug)
  return library === undefined ? null : dirname(library.readmePath)
}

/**
 * Read a repository document as the site shows it, its links rewritten for the site.
 *
 * @param path - Workspace-relative path of the document
 * @param origin - Whether the document belongs to the workspace root or to a library
 * @param librarySlug - The library's generated content slug, when `origin` is 'library'
 * @returns The document, or null when the repository holds no such file
 */
function readSourceDocument(path: string, origin: DocumentOrigin, librarySlug?: string): string | null {
  const absolute = join(WORKSPACE_ROOT, path)
  // why: read from source rather than from the copies docs generation writes, so the preview shows an edit at once and the build renders what the repository holds; the copies feed the search index alone
  return existsSync(absolute) ? transformDocumentLinks(readFileSync(absolute, 'utf-8'), origin, librarySlug) : null
}

/**
 * Read one of a library's own documents from its source.
 *
 * @param slug - The URL slug identifier for the library
 * @param file - The document's file name in the library's folder
 * @returns The document, or null when the library has no such file
 */
function readLibraryDocument(slug: string, file: 'README.md' | 'ARCHITECTURE.md'): string | null {
  const generatedSlug = resolveGeneratedSlug(slug)
  const directory = librarySourceDirectory(generatedSlug)
  return directory === null ? null : readSourceDocument(join(directory, file), 'library', generatedSlug)
}

/**
 * Load README content for a library from its source
 *
 * @param slug - The URL slug identifier for the library
 * @returns The README content as a string or null if not found
 */
export function getLibraryReadme(slug: string): string | null {
  return readLibraryDocument(slug, 'README.md')
}

/**
 * Load README content for a library submodule
 *
 * @param librarySlug - The library URL slug (e.g., 'network-protocol')
 * @param submodulePath - The submodule path (e.g., 'channel', 'commits/classify')
 * @returns The README content or null if not found
 */
export function getSubmoduleReadme(librarySlug: string, submodulePath: string): string | null {
  const generatedPath = join(DOCS_DIR, librarySlug, submodulePath, 'readme.md')
  if (existsSync(generatedPath)) {
    return readFileSync(generatedPath, 'utf-8')
  }

  const sourcePaths = [
    join(WORKSPACE_ROOT, 'libs', librarySlug, 'src', 'lib', submodulePath, 'README.md'),
    join(WORKSPACE_ROOT, 'libs', librarySlug, 'src', submodulePath, 'README.md'),
  ]

  for (const p of sourcePaths) {
    if (existsSync(p)) {
      return readFileSync(p, 'utf-8')
    }
  }

  return null
}

/**
 * The sentence an entry point's README opens with, the one its page's description and the
 * list of entry points above it both show.
 *
 * @param librarySlug - The library URL slug
 * @param submodulePath - The entry's subpath
 * @returns The lead, or null when the entry has no README or it opens with no prose
 */
export function getSubmoduleLead(librarySlug: string, submodulePath: string): string | null {
  const readme = getSubmoduleReadme(librarySlug, submodulePath)
  return readme === null ? null : leadDescription(readme)
}

/**
 * Load architecture documentation for a library from its source
 *
 * @param slug - The URL slug identifier for the library
 * @returns The architecture document content or null if not found
 */
export function getLibraryArchitecture(slug: string): string | null {
  return readLibraryDocument(slug, 'ARCHITECTURE.md')
}

/**
 * Load the rule catalogue a lint package's documentation generates
 *
 * @param slug - The URL slug identifier for the library
 * @returns The catalogue's markdown, or null when the package keeps no rule index
 */
export function getLibraryRules(slug: string): string | null {
  const generatedPath = join(DOCS_DIR, resolveGeneratedSlug(slug), 'rules.md')
  return existsSync(generatedPath) ? readFileSync(generatedPath, 'utf-8') : null
}

/**
 * Load TypeDoc-generated API documentation JSON for a library
 *
 * @param slug - The URL slug identifier for the library
 * @returns The parsed API documentation object or null if not found
 */
export function getLibraryApi(slug: string): unknown | null {
  const generatedSlug = resolveGeneratedSlug(slug)
  const apiPath = join(API_DIR, generatedSlug, 'api.json')

  if (!existsSync(apiPath)) {
    return null
  }

  return parse(readFileSync(apiPath, 'utf-8'))
}

/**
 * Load the root ARCHITECTURE.md from its source
 *
 * @returns The architecture document content or null if not found
 */
export function getRootArchitecture(): string | null {
  return readSourceDocument('ARCHITECTURE.md', 'root')
}

/**
 * Load the CONTRIBUTING.md guide from its source
 *
 * @returns The contributing guide content or null if not found
 */
export function getContributingGuide(): string | null {
  return readSourceDocument('CONTRIBUTING.md', 'root')
}

/**
 * Transform relative markdown links to docs site URLs.
 *
 * @param content - The markdown content with relative links
 * @returns The content with transformed links
 */
function transformRootDocLinks(content: string): string {
  const linkMappings: Array<[string, string]> = [
    ['ARCHITECTURE.md', '/architecture'],
    ['CONTRIBUTING.md', '/docs/contributing'],
    ['MANIFESTO.md', '/docs/manifesto'],
    ['NODE_SUPPORT.md', '/docs/node-support'],
    ['ACKNOWLEDGMENTS.md', '/docs/acknowledgments'],
    ['REGARDING_AI.md', '/docs/regarding-ai'],
  ]

  let transformed = content

  for (const [source, target] of linkMappings) {
    // why: Replace ](SOURCE.md) and ](SOURCE.md#anchor) patterns with target URL
    const linkPrefix = `](${source}`
    let searchStart = 0

    while (true) {
      const linkStart = transformed.indexOf(linkPrefix, searchStart)
      if (linkStart === -1) break

      const afterSource = linkStart + linkPrefix.length
      const char = transformed[afterSource]

      if (char === ')') {
        // why: Simple case: ](SOURCE.md)
        transformed = transformed.slice(0, linkStart) + `](${target})` + transformed.slice(afterSource + 1)
        searchStart = linkStart + target.length + 3
      } else if (char === '#') {
        // why: Anchor case: ](SOURCE.md#section)
        const closeIndex = transformed.indexOf(')', afterSource)
        if (closeIndex !== -1) {
          const anchor = transformed.slice(afterSource, closeIndex)
          transformed = transformed.slice(0, linkStart) + `](${target}${anchor})` + transformed.slice(closeIndex + 1)
          searchStart = linkStart + target.length + anchor.length + 3
        } else {
          searchStart = afterSource
        }
      } else {
        searchStart = afterSource
      }
    }
  }

  return transformed
}

/**
 * Load the MANIFESTO.md from generated or source files
 *
 * @returns The manifesto content or null if not found
 */
export function getManifesto(): string | null {
  const generatedPath = join(DOCS_DIR, 'manifesto.md')
  if (existsSync(generatedPath)) {
    return transformRootDocLinks(readFileSync(generatedPath, 'utf-8'))
  }

  const directPath = join(WORKSPACE_ROOT, 'MANIFESTO.md')
  if (existsSync(directPath)) {
    return transformRootDocLinks(readFileSync(directPath, 'utf-8'))
  }

  return null
}

/**
 * Load the NODE_SUPPORT.md from generated or source files
 *
 * @returns The Node.js support policy content or null if not found
 */
export function getNodeSupport(): string | null {
  const generatedPath = join(DOCS_DIR, 'node-support.md')
  if (existsSync(generatedPath)) {
    return transformRootDocLinks(readFileSync(generatedPath, 'utf-8'))
  }

  const directPath = join(WORKSPACE_ROOT, 'NODE_SUPPORT.md')
  if (existsSync(directPath)) {
    return transformRootDocLinks(readFileSync(directPath, 'utf-8'))
  }

  return null
}

/**
 * Load the ACKNOWLEDGMENTS.md from generated or source files
 *
 * @returns The acknowledgments content or null if not found
 */
export function getAcknowledgments(): string | null {
  const generatedPath = join(DOCS_DIR, 'acknowledgments.md')
  if (existsSync(generatedPath)) {
    return transformRootDocLinks(readFileSync(generatedPath, 'utf-8'))
  }

  const directPath = join(WORKSPACE_ROOT, 'ACKNOWLEDGMENTS.md')
  if (existsSync(directPath)) {
    return transformRootDocLinks(readFileSync(directPath, 'utf-8'))
  }

  return null
}

/**
 * Load the REGARDING_AI.md from generated or source files
 *
 * @returns The regarding AI content or null if not found
 */
export function getRegardingAi(): string | null {
  const generatedPath = join(DOCS_DIR, 'regarding-ai.md')
  if (existsSync(generatedPath)) {
    return transformRootDocLinks(readFileSync(generatedPath, 'utf-8'))
  }

  const directPath = join(WORKSPACE_ROOT, 'REGARDING_AI.md')
  if (existsSync(directPath)) {
    return transformRootDocLinks(readFileSync(directPath, 'utf-8'))
  }

  return null
}

/**
 * Contributor entry from .all-contributorsrc
 */
export interface Contributor {
  /** GitHub login */
  login: string
  /** Display name */
  name: string
  /** Avatar URL */
  avatar_url: string
  /** Profile URL */
  profile: string
  /** Contribution types */
  contributions: string[]
}

/**
 * Load the contributors list from .all-contributorsrc
 *
 * @returns Array of contributors or empty array if not found
 */
export function getContributors(): Contributor[] {
  const contributorsPath = join(WORKSPACE_ROOT, '.all-contributorsrc')
  if (!existsSync(contributorsPath)) {
    return []
  }

  const data = parse(readFileSync(contributorsPath, 'utf-8'))
  if (data && typeof data === 'object' && 'contributors' in data && isArray(data.contributors)) {
    return data.contributors as Contributor[]
  }

  return []
}

/**
 * Retrieve a list of all library slug identifiers
 *
 * @returns An array of library slugs
 */
export function getAllLibrarySlugs(): string[] {
  const manifest = getManifest()
  if (manifest) {
    return manifest.libraries.map((lib) => lib.slug)
  }

  const libs: string[] = []

  const libsDir = join(WORKSPACE_ROOT, 'libs')
  if (existsSync(libsDir)) {
    readdirSync(libsDir).forEach((item) => {
      const itemPath = join(libsDir, item)
      if (statSync(itemPath).isDirectory() && item !== 'utils') {
        libs.push(item)
      }
    })
  }

  const utilsDir = join(WORKSPACE_ROOT, 'libs/utils')
  if (existsSync(utilsDir)) {
    readdirSync(utilsDir).forEach((item) => {
      const itemPath = join(utilsDir, item)
      if (statSync(itemPath).isDirectory()) {
        libs.push(`${item}-utils`)
      }
    })
  }

  return libs
}

let packageLinksCache: Map<string, PackageSymbolLinks> | null = null

/**
 * Index every documented hyperfrontend package: its docs page href and each
 * exported symbol name with the page that documents it, the deepest entry
 * exporting the name (see `symbolRoutes`).
 *
 * @returns Map from npm package name to its docs location and symbols
 */
function collectPackageSymbolLinks(): Map<string, PackageSymbolLinks> {
  if (packageLinksCache) return packageLinksCache

  const links = createMap<string, PackageSymbolLinks>()
  const manifest = getManifest()

  for (const lib of manifest?.libraries ?? []) {
    if (!lib.hasApi) continue
    const api = getLibraryApi(lib.slug) as TypeDocOutput | null
    if (!api?.children) continue

    const href = lib.category === 'utils' ? `/docs/libraries/utils/${lib.slug.replace('-utils', '')}/` : `/docs/libraries/${lib.slug}/`
    links.set(lib.packageName, { href, symbols: symbolRoutes(api, lib.packageName, href) })
  }

  packageLinksCache = links
  return links
}

/**
 * Build the symbol-link index for one library page: every hyperfrontend
 * package its API data references, restricted to the referenced symbols
 * verified to exist in the target package's generated docs.
 *
 * @param slug - The URL slug identifier for the library
 * @param packageName - The npm package the page documents
 * @returns Package name mapped to docs href and linkable symbols
 */
export function getApiLinkIndex(slug: string, packageName: string): ApiLinkIndex {
  const api = getLibraryApi(slug)
  if (!api) return {}

  const referenced = createMap<string, Set<string>>()

  /**
   * Recursively collects referenced package/symbol pairs from TypeDoc data.
   *
   * @param node - The JSON subtree to scan
   */
  const visit = (node: unknown): void => {
    if (isArray(node)) {
      node.forEach(visit)
      return
    }
    if (!node || typeof node !== 'object') return
    const record = node as Record<string, unknown>
    const refPackage = record['package']
    const refName = record['name']
    if (record['type'] === 'reference' && typeof refPackage === 'string' && typeof refName === 'string') {
      const names = referenced.get(refPackage) ?? createSet<string>()
      names.add(refName.replace(/^globalThis\./, ''))
      referenced.set(refPackage, names)
    }
    for (const value of values(record)) visit(value)
  }
  visit(api)

  const packages = collectPackageSymbolLinks()
  const index: ApiLinkIndex = {}

  for (const [refPackage, names] of referenced) {
    const links = packages.get(refPackage)
    if (!links) continue
    const symbols: Record<string, string> = {}
    let linkable = 0
    for (const name of names) {
      const page = links.symbols[name]
      if (page) {
        symbols[name] = page
        linkable++
      }
    }
    if (linkable > 0) index[refPackage] = { href: links.href, symbols }
  }

  // why: References TypeDoc leaves unattributed fall back to the page's own package, so its full export map must be present.
  const own = packages.get(packageName)
  if (own) index[packageName] = own

  return index
}

/**
 * Library data for the packages index page.
 */
export interface LibraryData extends EcosystemLibrary {
  /** URL slug */
  slug: string
  /** Library category */
  category: string
  /** Whether API docs exist */
  hasApi: boolean
}

/**
 * Every documented library, ready for the ecosystem index page.
 *
 * The package set comes from `LIBRARIES`, the list the `docs-site-libraries`
 * lint rule holds against the workspace, so a library that lint accepts can
 * never be missing from the page. Description, keywords, and version are read
 * from the generated manifest, which copies them straight out of each
 * package.json, so the cards say what npm says. A library the manifest has not
 * covered yet still appears, with the fields the manifest owns left empty.
 *
 * @returns One entry per documented library, in `LIBRARIES` order
 */
export function getAllLibraryData(): LibraryData[] {
  const manifest = getManifest()
  const published = createMap((manifest?.libraries ?? []).map((lib) => [lib.packageName, lib]))

  return LIBRARIES.map((lib) => {
    const entry = published.get(lib.packageName)
    const version = entry?.version ?? ''
    const isPrivate = entry?.isPrivate ?? false

    return {
      name: lib.name,
      packageName: lib.packageName,
      slug: lib.slug,
      category: lib.category,
      hasApi: entry?.hasApi ?? false,
      keywords: entry?.keywords ?? [],
      description: entry?.description ?? '',
      version,
      isPrivate,
      // why: the index and the package page must resolve the same release to the same registry page, so both go through the one function that knows how
      npmUrl: npmVersionUrl({ version, isPrivate, license: '', compatibility: null, isomorphic: false, outputs: [] }, lib.packageName),
      href: `/docs/libraries/${lib.slug}`,
    }
  })
}
