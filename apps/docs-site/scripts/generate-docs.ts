#!/usr/bin/env node
import type { ContentExtractionResult } from './generate-docs.types'
import type { PackageCompatibility, PackageOutput } from './package-facts.types'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve, join, dirname } from 'node:path'
import { OptionDefaults } from 'typedoc'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { entries, values } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { logger } from '@hyperfrontend/logging'
import { transformDocumentLinks } from '../src/lib/document-links'
import { assertEntryModules } from './entry-modules'
import { generateGuides } from './generate-guides'
import { generateMachineReadableDocs } from './generate-machine-readable'
import { generateSearchIndex } from './generate-search-index'
import { foldBundle } from './isomorphic-entries'
import { readPackageFacts } from './package-facts'
import { SOURCE_LINK_TEMPLATE } from './repo'
import { ruleCatalogue } from './rule-catalogue'

logger.setLogLevel('log')

const WORKSPACE_ROOT = resolve(__dirname, '../../..')
const DOCS_SITE_ROOT = resolve(__dirname, '..')
const OUTPUT_DIR = resolve(__dirname, '../.generated')
const DOCS_OUTPUT = join(OUTPUT_DIR, 'docs')
const API_OUTPUT = join(OUTPUT_DIR, 'api')
// why: the launcher in node_modules/.bin is a shell script on POSIX and a .cmd shim on Windows, so TypeDoc's own entry script runs on the current Node binary instead
const TYPEDOC_SCRIPT = join(DOCS_SITE_ROOT, 'node_modules', 'typedoc', 'bin', 'typedoc')

/**
 * The block tags TypeDoc reads: its own, and `@positional`, which marks a generator option of
 * `@hyperfrontend/workspace` as a positional argument and which the API reference renders.
 */
const BLOCK_TAGS: readonly string[] = [...OptionDefaults.blockTags, '@positional']

/** Configuration for a library to document */
interface LibraryConfig {
  /** Display name */
  name: string
  /** npm package name */
  packageName: string
  /** URL slug */
  slug: string
  /** Source path relative to workspace root */
  srcPath: string
  /** Library category */
  category: 'core' | 'supporting' | 'utils' | 'plugin'
}

/** Package.json structure for entry point discovery */
interface PackageJson {
  /** Package name */
  name?: string
  /** Main entry point */
  main?: string
  /** Export map */
  exports?: Record<string, string | Record<string, string>>
  /** Keywords for npm */
  keywords?: string[]
  /** Package description */
  description?: string
  /** Released version */
  version?: string
  /** Whether the package is withheld from the registry */
  private?: boolean
}

/**
 * Discovers TypeScript entry points from a library's package.json.
 *
 * Reads the `exports` field (preferred) or falls back to `main` field.
 * Converts JavaScript paths (./src/X/index.js) to TypeScript (src/X/index.ts).
 *
 * @param libPath - Absolute path to the library directory
 * @returns Array of relative entry point paths (e.g., ['src/index.ts', 'src/browser/index.ts'])
 */
function discoverEntryPointsFromPackageJson(libPath: string): string[] {
  const packageJsonPath = join(libPath, 'package.json')

  if (!existsSync(packageJsonPath)) {
    logger.log(`  ⚠ No package.json found at ${libPath}`)
    return []
  }

  const packageJson: PackageJson = parse(readFileSync(packageJsonPath, 'utf-8'))
  const entryPoints: string[] = []

  if (packageJson.exports && typeof packageJson.exports === 'object') {
    for (const [, exportValue] of entries(packageJson.exports)) {
      if (typeof exportValue === 'string') {
        const tsPath = convertJsPathToTs(exportValue)
        if (tsPath) entryPoints.push(tsPath)
      } else if (typeof exportValue === 'object') {
        const importPath = exportValue.import || exportValue.default || exportValue.require
        if (typeof importPath === 'string') {
          const tsPath = convertJsPathToTs(importPath)
          if (tsPath) entryPoints.push(tsPath)
        }
      }
    }
  }

  if (entryPoints.length === 0 && packageJson.main) {
    const tsPath = convertJsPathToTs(packageJson.main)
    if (tsPath) entryPoints.push(tsPath)
  }

  if (entryPoints.length === 0) {
    const defaultEntry = 'src/index.ts'
    if (existsSync(join(libPath, defaultEntry))) {
      entryPoints.push(defaultEntry)
    }
  }

  return [...createSet(entryPoints)]
}

/**
 * Converts a JavaScript path from package.json to a TypeScript source
 *
 * @param jsEntry - JavaScript entry (e.g., "./src/browser/index.js")
 * @returns TypeScript path (e.g., "src/browser/index.ts") or null if invalid
 */
function convertJsPathToTs(jsEntry: string): string | null {
  if (!jsEntry) return null

  let normalized = jsEntry.replace(/^\.\//, '')

  if (normalized.endsWith('.json')) {
    return null
  }

  if (normalized.endsWith('.js')) {
    normalized = normalized.slice(0, -3) + '.ts'
  } else if (!normalized.endsWith('.ts')) {
    normalized = join(normalized, 'index.ts')
  }

  return normalized
}

const LIBRARIES: LibraryConfig[] = [
  { name: 'Nexus', packageName: '@hyperfrontend/nexus', slug: 'nexus', srcPath: 'libs/nexus', category: 'core' },
  {
    name: 'Network Protocol',
    packageName: '@hyperfrontend/network-protocol',
    slug: 'network-protocol',
    srcPath: 'libs/network-protocol',
    category: 'core',
  },
  {
    name: 'Cryptography',
    packageName: '@hyperfrontend/cryptography',
    slug: 'cryptography',
    srcPath: 'libs/cryptography',
    category: 'core',
  },
  {
    name: 'Project Scope',
    packageName: '@hyperfrontend/project-scope',
    slug: 'project-scope',
    srcPath: 'libs/project-scope',
    category: 'core',
  },
  { name: 'Builder', packageName: '@hyperfrontend/builder', slug: 'builder', srcPath: 'libs/builder', category: 'core' },
  {
    name: 'State Machine',
    packageName: '@hyperfrontend/state-machine',
    slug: 'state-machine',
    srcPath: 'libs/state-machine',
    category: 'supporting',
  },
  { name: 'Logging', packageName: '@hyperfrontend/logging', slug: 'logging', srcPath: 'libs/logging', category: 'supporting' },
  { name: 'Web Worker', packageName: '@hyperfrontend/web-worker', slug: 'web-worker', srcPath: 'libs/web-worker', category: 'supporting' },
  { name: 'Versioning', packageName: '@hyperfrontend/versioning', slug: 'versioning', srcPath: 'libs/versioning', category: 'supporting' },
  { name: 'Data Utils', packageName: '@hyperfrontend/data-utils', slug: 'data-utils', srcPath: 'libs/utils/data', category: 'utils' },
  {
    name: 'Function Utils',
    packageName: '@hyperfrontend/function-utils',
    slug: 'function-utils',
    srcPath: 'libs/utils/function',
    category: 'utils',
  },
  {
    name: 'Immutable API Utils',
    packageName: '@hyperfrontend/immutable-api-utils',
    slug: 'immutable-api-utils',
    srcPath: 'libs/utils/immutable-api',
    category: 'utils',
  },
  { name: 'JSON Utils', packageName: '@hyperfrontend/json-utils', slug: 'json-utils', srcPath: 'libs/utils/json', category: 'utils' },
  { name: 'List Utils', packageName: '@hyperfrontend/list-utils', slug: 'list-utils', srcPath: 'libs/utils/list', category: 'utils' },
  {
    name: 'Random Generator Utils',
    packageName: '@hyperfrontend/random-generator-utils',
    slug: 'random-generator-utils',
    srcPath: 'libs/utils/random-generator',
    category: 'utils',
  },
  {
    name: 'String Utils',
    packageName: '@hyperfrontend/string-utils',
    slug: 'string-utils',
    srcPath: 'libs/utils/string',
    category: 'utils',
  },
  { name: 'Time Utils', packageName: '@hyperfrontend/time-utils', slug: 'time-utils', srcPath: 'libs/utils/time', category: 'utils' },
  { name: 'UI Utils', packageName: '@hyperfrontend/ui-utils', slug: 'ui-utils', srcPath: 'libs/utils/ui', category: 'utils' },
  { name: 'Features', packageName: '@hyperfrontend/features', slug: 'features', srcPath: 'libs/features', category: 'core' },
  { name: 'Questions', packageName: '@hyperfrontend/questions', slug: 'questions', srcPath: 'libs/questions', category: 'supporting' },
  { name: 'Testing', packageName: '@hyperfrontend/testing', slug: 'testing', srcPath: 'libs/testing', category: 'core' },
  { name: 'Linter', packageName: '@hyperfrontend/linter', slug: 'linter', srcPath: 'libs/linter', category: 'supporting' },
  { name: 'Workspace', packageName: '@hyperfrontend/workspace', slug: 'workspace', srcPath: 'libs/workspace', category: 'supporting' },
  { name: 'Server', packageName: '@hyperfrontend/server', slug: 'server', srcPath: 'libs/server', category: 'core' },
  { name: 'Forge', packageName: '@hyperfrontend/forge', slug: 'forge', srcPath: 'libs/forge', category: 'supporting' },
]

/**
 * Create a directory if it doesn't exist
 *
 * @param dir - The directory path to create
 */
function ensureDir(dir: string) {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
  }
}

/**
 * Extract README.md content from a library
 *
 * @param lib - The library configuration
 * @returns An object with the content and whether it exists
 */
function extractReadme(lib: LibraryConfig): ContentExtractionResult {
  const readmePath = join(WORKSPACE_ROOT, lib.srcPath, 'README.md')

  if (!existsSync(readmePath)) {
    logger.log(`  ⚠ No README.md found for ${lib.name}`)
    return { content: '', exists: false }
  }

  const content = readFileSync(readmePath, 'utf-8')
  const transformedContent = transformDocumentLinks(content, 'library', lib.slug)
  return { content: transformedContent, exists: true }
}

/**
 * Extract ARCHITECTURE.md content from a library if it exists
 *
 * @param lib - The library configuration
 * @returns An object with the content and whether it exists
 */
function extractArchitecture(lib: LibraryConfig): ContentExtractionResult {
  const archPath = join(WORKSPACE_ROOT, lib.srcPath, 'ARCHITECTURE.md')

  if (!existsSync(archPath)) {
    return { content: '', exists: false }
  }

  const content = readFileSync(archPath, 'utf-8')
  const transformedContent = transformDocumentLinks(content, 'library', lib.slug)
  return { content: transformedContent, exists: true }
}

/**
 * Removes the repository link from every source entry that points outside the
 * repository.
 *
 * A handful of reflections inherit members from TypeScript's own declaration
 * files, which resolve inside `node_modules` and so exist on disk but not in
 * version control. Their `sources[].fileName` is kept, since it still names
 * where the member comes from, while the link that would 404 is dropped. Both
 * API renderers omit the "View source" anchor when the link is absent.
 *
 * @param apiJsonPath - Path to the TypeDoc JSON bundle to rewrite in place
 */
function stripExternalSourceUrls(apiJsonPath: string): void {
  const bundle = parse(readFileSync(apiJsonPath, 'utf-8')) as unknown
  let stripped = 0

  const visit = (node: unknown): void => {
    if (node === null || typeof node !== 'object') return

    if (isArray(node)) {
      node.forEach(visit)
      return
    }

    const record = node as Record<string, unknown>
    const fileName = record['fileName']

    if (typeof fileName === 'string' && fileName.includes('node_modules/') && 'url' in record) {
      delete record['url']
      stripped += 1
    }

    for (const value of values(record)) {
      visit(value)
    }
  }

  visit(bundle)

  if (stripped > 0) {
    writeFileSync(apiJsonPath, stringify(bundle, null, 2))
  }
}

/**
 * Run TypeDoc to generate API documentation JSON for a library.
 *
 * Entry points are automatically discovered from the library's package.json
 * exports field, ensuring documentation always matches the published API.
 *
 * Git detection is disabled so source links are identical in every build
 * environment: each `sources[].url` points at the file on the main branch of
 * the GitHub repository rather than the local commit.
 *
 * Both `--basePath` and `--displayBasePath` are passed. TypeDoc resolves the
 * source-link `{path}` against `displayBasePath` alone, falling back to the
 * common directory of the entry points rather than to `basePath`. Passing only
 * `basePath` roots every link at the library's own source directory, which
 * strips the `libs/<name>/src/` prefix and makes all of them 404.
 *
 * @param lib - The library configuration
 * @throws {Error} When the library has no entry points, an entry point is missing, or TypeDoc exits with an error
 */
function generateTypeDoc(lib: LibraryConfig): void {
  const libPath = join(WORKSPACE_ROOT, lib.srcPath)

  const discoveredEntryPoints = discoverEntryPointsFromPackageJson(libPath)

  if (discoveredEntryPoints.length === 0) {
    throw createError(`No entry points found for ${lib.name} in ${join(libPath, 'package.json')}`)
  }

  const entryPoints = discoveredEntryPoints.map((ep) => join(libPath, ep))

  const missingEntryPoints = entryPoints.filter((ep) => !existsSync(ep))
  if (missingEntryPoints.length > 0) {
    throw createError(`Missing entry points for ${lib.name}:\n${missingEntryPoints.map((ep) => `  - ${ep}`).join('\n')}`)
  }

  const outputPath = join(API_OUTPUT, lib.slug, 'api.json')
  ensureDir(dirname(outputPath))

  const tsconfigPath = join(libPath, 'tsconfig.json')
  const hasTsconfig = existsSync(tsconfigPath)

  try {
    const args = [
      '--json',
      outputPath,
      '--excludePrivate',
      '--excludeInternal',
      '--excludeNotDocumented',
      'false',
      // why: The library page renders the README itself; letting TypeDoc embed a copy in api.json duplicates it into the page payload, authoring comments and all
      '--readme',
      'none',
      '--disableGit',
      '--basePath',
      WORKSPACE_ROOT,
      '--displayBasePath',
      WORKSPACE_ROOT,
      '--sourceLinkTemplate',
      SOURCE_LINK_TEMPLATE,
      ...BLOCK_TAGS.flatMap((tag) => ['--blockTags', tag]),
    ]

    if (hasTsconfig) {
      args.push('--tsconfig', tsconfigPath)
    }

    args.push(...entryPoints)

    logger.log(`  → Running TypeDoc for ${lib.name} (${discoveredEntryPoints.length} entry points)`)
    execFileSync(process.execPath, [TYPEDOC_SCRIPT, ...args], { cwd: WORKSPACE_ROOT, stdio: 'pipe' })
    stripExternalSourceUrls(outputPath)
    // why: an isomorphic package documents each mirrored entry once, under its shared subpath, with each platform's declaration kept
    foldBundle(outputPath, libPath, lib.packageName)
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error)
    // why: a library whose API bundle failed must fail the whole generation; returning quietly left the previous bundle on disk and the site shipped stale API pages
    throw createError(`TypeDoc failed for ${lib.name}: ${errorMsg}`, { cause: error })
  }

  // why: an exported entry the bundle has no module for would publish a page with no reference, so the build stops instead
  assertEntryModules(outputPath, libPath, lib.name, lib.packageName)
}

/** Generated documentation for a library */
interface LibraryDoc {
  /** Display name */
  name: string
  /** npm package name */
  packageName: string
  /** URL slug */
  slug: string
  /** Library category */
  category: string
  /** README content, if present */
  readme: string | null
  /** Architecture doc content, if present */
  architecture: string | null
  /** Whether API docs were generated */
  hasApi: boolean
  /** Keywords from package.json */
  keywords: string[]
  /** Description from package.json */
  description: string
  /** Released version, empty when the package.json carries none */
  version: string
  /** Whether the package is withheld from the registry */
  isPrivate: boolean
  /** SPDX license identifier from package.json */
  license: string
  /** Declared runtime compatibility, null for a package that declares none */
  compatibility: PackageCompatibility | null
  /** Whether any of its entry points is isomorphic */
  isomorphic: boolean
  /** Formats the package's build target emits */
  outputs: PackageOutput[]
}

/** Discovery metadata extracted from a package.json */
interface PackageMetadata {
  /** Keywords from package.json */
  keywords: string[]
  /** Description from package.json */
  description: string
}

/**
 * Load the discovery fields of a library's package.json.
 *
 * Everything a page states about the package itself (version, license,
 * compatibility, outputs) comes from {@link readPackageFacts} instead, so
 * those facts have one reader and one set of rules.
 *
 * @param lib - The library configuration
 * @returns Keywords and description
 */
function extractPackageMetadata(lib: LibraryConfig): PackageMetadata {
  const packageJsonPath = join(WORKSPACE_ROOT, lib.srcPath, 'package.json')

  if (!existsSync(packageJsonPath)) {
    return { keywords: [], description: '' }
  }

  const packageJson: PackageJson = parse(readFileSync(packageJsonPath, 'utf-8'))
  return {
    keywords: packageJson.keywords ?? [],
    description: packageJson.description ?? '',
  }
}

/**
 * Main documentation generation function that processes all libraries
 */
function generateDocs() {
  logger.log('📚 Generating documentation...\n')

  ensureDir(OUTPUT_DIR)
  ensureDir(DOCS_OUTPUT)
  ensureDir(API_OUTPUT)

  const libraryDocs: LibraryDoc[] = []

  for (const lib of LIBRARIES) {
    logger.log(`📦 Processing ${lib.name}...`)

    const readme = extractReadme(lib)

    const architecture = extractArchitecture(lib)

    generateTypeDoc(lib)

    const { keywords, description } = extractPackageMetadata(lib)
    const facts = readPackageFacts(join(WORKSPACE_ROOT, lib.srcPath), lib.packageName)

    if (readme.exists) {
      const readmeOutput = join(DOCS_OUTPUT, lib.slug, 'readme.md')
      ensureDir(dirname(readmeOutput))
      writeFileSync(readmeOutput, readme.content)
    }

    if (architecture.exists) {
      const archOutput = join(DOCS_OUTPUT, lib.slug, 'architecture.md')
      ensureDir(dirname(archOutput))
      writeFileSync(archOutput, architecture.content)
    }

    const rules = ruleCatalogue(join(WORKSPACE_ROOT, lib.srcPath), lib.packageName)
    if (rules !== null) {
      const rulesOutput = join(DOCS_OUTPUT, lib.slug, 'rules.md')
      ensureDir(dirname(rulesOutput))
      writeFileSync(rulesOutput, transformDocumentLinks(rules, 'library', lib.slug))
    }

    libraryDocs.push({
      name: lib.name,
      packageName: lib.packageName,
      slug: lib.slug,
      category: lib.category,
      readme: readme.exists ? `${lib.slug}/readme.md` : null,
      architecture: architecture.exists ? `${lib.slug}/architecture.md` : null,
      // why: generateTypeDoc throws on any failure, so every library that reaches the manifest has an API bundle
      hasApi: true,
      keywords,
      description,
      version: facts.version,
      isPrivate: facts.isPrivate,
      license: facts.license,
      compatibility: facts.compatibility,
      isomorphic: facts.isomorphic,
      outputs: facts.outputs,
    })

    logger.log('')
  }

  logger.log('📐 Processing root ARCHITECTURE.md...')
  const rootArchPath = join(WORKSPACE_ROOT, 'ARCHITECTURE.md')
  if (existsSync(rootArchPath)) {
    const archContent = readFileSync(rootArchPath, 'utf-8')
    const transformedArchContent = transformDocumentLinks(archContent, 'root')
    writeFileSync(join(DOCS_OUTPUT, 'architecture.md'), transformedArchContent)
    logger.log('  ✓ Root architecture document extracted\n')
  }

  logger.log('📝 Processing CONTRIBUTING.md...')
  const contributingPath = join(WORKSPACE_ROOT, 'CONTRIBUTING.md')
  if (existsSync(contributingPath)) {
    const contributingContent = readFileSync(contributingPath, 'utf-8')
    const transformedContributingContent = transformDocumentLinks(contributingContent, 'root')
    writeFileSync(join(DOCS_OUTPUT, 'contributing.md'), transformedContributingContent)
    logger.log('  ✓ Contributing guide extracted\n')
  }

  generateGuides(LIBRARIES)

  const manifest = {
    generatedAt: createDate().toISOString(),
    libraries: libraryDocs,
    rootDocs: {
      architecture: existsSync(join(DOCS_OUTPUT, 'architecture.md')),
      contributing: existsSync(join(DOCS_OUTPUT, 'contributing.md')),
    },
  }

  writeFileSync(join(OUTPUT_DIR, 'manifest.json'), stringify(manifest, null, 2))

  // why: the markdown counterparts read the manifest, the guide corpus, and the extracted root documents, so they are published only once all three exist
  generateMachineReadableDocs()

  generateSearchIndex()

  logger.log('✅ Documentation generation complete!')
  logger.log(`   Output: ${OUTPUT_DIR}`)
}

if (require.main === module) {
  // why: --guides-only gives guide authors a seconds-fast loop by skipping TypeDoc and README extraction
  if (process.argv.includes('--guides-only')) {
    generateGuides(LIBRARIES)
  } else {
    generateDocs()
  }
}

export { generateDocs, LIBRARIES }
