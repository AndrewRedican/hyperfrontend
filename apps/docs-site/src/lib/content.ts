import { existsSync } from 'node:fs'
import { resolve, join } from 'node:path'

const WORKSPACE_ROOT = resolve(process.cwd(), '../..')

/**
 * Information about a library in the documentation system.
 */
export interface LibraryInfo {
  /** Display name of the library */
  name: string
  /** npm package name */
  packageName: string
  /** URL slug for routing */
  slug: string
  /** Path to README file */
  readmePath: string
  /** Path to architecture documentation (optional) */
  architecturePath?: string
  /** TypeScript entry point files */
  entryPoints: string[]
  /** Library category */
  category: 'core' | 'supporting' | 'utils' | 'plugin'
}

/**
 * Every published library the site documents: its package, slug, README and entry points, and the category it is listed under
 */
export const LIBRARIES: LibraryInfo[] = [
  {
    name: 'Nexus',
    packageName: '@hyperfrontend/nexus',
    slug: 'nexus',
    readmePath: 'libs/nexus/README.md',
    architecturePath: 'libs/nexus/ARCHITECTURE.md',
    entryPoints: ['libs/nexus/src/index.ts'],
    category: 'core',
  },
  {
    name: 'Network Protocol',
    packageName: '@hyperfrontend/network-protocol',
    slug: 'network-protocol',
    readmePath: 'libs/network-protocol/README.md',
    entryPoints: ['libs/network-protocol/src/index.ts'],
    category: 'core',
  },
  {
    name: 'Cryptography',
    packageName: '@hyperfrontend/cryptography',
    slug: 'cryptography',
    readmePath: 'libs/cryptography/README.md',
    entryPoints: ['libs/cryptography/src/browser/index.ts', 'libs/cryptography/src/node/index.ts', 'libs/cryptography/src/common/index.ts'],
    category: 'core',
  },
  {
    name: 'Builder',
    packageName: '@hyperfrontend/builder',
    slug: 'builder',
    readmePath: 'libs/builder/README.md',
    entryPoints: ['libs/builder/src/index.ts'],
    category: 'core',
  },
  {
    name: 'State Machine',
    packageName: '@hyperfrontend/state-machine',
    slug: 'state-machine',
    readmePath: 'libs/state-machine/README.md',
    architecturePath: 'libs/state-machine/ARCHITECTURE.md',
    entryPoints: ['libs/state-machine/src/index.ts'],
    category: 'supporting',
  },
  {
    name: 'Logging',
    packageName: '@hyperfrontend/logging',
    slug: 'logging',
    readmePath: 'libs/logging/README.md',
    entryPoints: ['libs/logging/src/index.ts'],
    category: 'supporting',
  },
  {
    name: 'Web Worker',
    packageName: '@hyperfrontend/web-worker',
    slug: 'web-worker',
    readmePath: 'libs/web-worker/README.md',
    entryPoints: ['libs/web-worker/src/index.ts'],
    category: 'supporting',
  },
  {
    name: 'Project Scope',
    packageName: '@hyperfrontend/project-scope',
    slug: 'project-scope',
    readmePath: 'libs/project-scope/README.md',
    architecturePath: 'libs/project-scope/ARCHITECTURE.md',
    entryPoints: ['libs/project-scope/src/index.ts'],
    category: 'supporting',
  },
  {
    name: 'Versioning',
    packageName: '@hyperfrontend/versioning',
    slug: 'versioning',
    readmePath: 'libs/versioning/README.md',
    entryPoints: ['libs/versioning/src/index.ts'],
    category: 'supporting',
  },
  {
    name: 'Data Utils',
    packageName: '@hyperfrontend/data-utils',
    slug: 'utils/data',
    readmePath: 'libs/utils/data/README.md',
    entryPoints: ['libs/utils/data/src/index.ts'],
    category: 'utils',
  },
  {
    name: 'Function Utils',
    packageName: '@hyperfrontend/function-utils',
    slug: 'utils/function',
    readmePath: 'libs/utils/function/README.md',
    entryPoints: ['libs/utils/function/src/index.ts'],
    category: 'utils',
  },
  {
    name: 'Immutable API Utils',
    packageName: '@hyperfrontend/immutable-api-utils',
    slug: 'utils/immutable-api',
    readmePath: 'libs/utils/immutable-api/README.md',
    entryPoints: ['libs/utils/immutable-api/src/index.ts'],
    category: 'utils',
  },
  {
    name: 'JSON Utils',
    packageName: '@hyperfrontend/json-utils',
    slug: 'utils/json',
    readmePath: 'libs/utils/json/README.md',
    entryPoints: ['libs/utils/json/src/index.ts'],
    category: 'utils',
  },
  {
    name: 'List Utils',
    packageName: '@hyperfrontend/list-utils',
    slug: 'utils/list',
    readmePath: 'libs/utils/list/README.md',
    entryPoints: ['libs/utils/list/src/index.ts'],
    category: 'utils',
  },
  {
    name: 'Random Generator Utils',
    packageName: '@hyperfrontend/random-generator-utils',
    slug: 'utils/random-generator',
    readmePath: 'libs/utils/random-generator/README.md',
    entryPoints: ['libs/utils/random-generator/src/index.ts'],
    category: 'utils',
  },
  {
    name: 'String Utils',
    packageName: '@hyperfrontend/string-utils',
    slug: 'utils/string',
    readmePath: 'libs/utils/string/README.md',
    entryPoints: ['libs/utils/string/src/index.ts'],
    category: 'utils',
  },
  {
    name: 'Time Utils',
    packageName: '@hyperfrontend/time-utils',
    slug: 'utils/time',
    readmePath: 'libs/utils/time/README.md',
    entryPoints: ['libs/utils/time/src/index.ts'],
    category: 'utils',
  },
  {
    name: 'UI Utils',
    packageName: '@hyperfrontend/ui-utils',
    slug: 'utils/ui',
    readmePath: 'libs/utils/ui/README.md',
    entryPoints: ['libs/utils/ui/src/index.ts'],
    category: 'utils',
  },
  {
    name: 'Questions',
    packageName: '@hyperfrontend/questions',
    slug: 'questions',
    readmePath: 'libs/questions/README.md',
    entryPoints: ['libs/questions/src/index.ts'],
    category: 'supporting',
  },
  {
    name: 'Features',
    packageName: '@hyperfrontend/features',
    slug: 'features',
    readmePath: 'libs/features/README.md',
    architecturePath: 'libs/features/ARCHITECTURE.md',
    entryPoints: [
      'libs/features/src/index.ts',
      'libs/features/src/host/index.ts',
      'libs/features/src/hostee/index.ts',
      'libs/features/src/cli/index.ts',
      'libs/features/src/server/index.ts',
      'libs/features/src/generators/index.ts',
      'libs/features/src/nx/generators/index.ts',
      'libs/features/src/nx/generators/feature/index.ts',
      'libs/features/src/nx/generators/init/index.ts',
      'libs/features/src/nx/executors/index.ts',
      'libs/features/src/nx/executors/build/index.ts',
      'libs/features/src/nx/executors/serve/index.ts',
    ],
    category: 'core',
  },
  {
    name: 'Testing',
    packageName: '@hyperfrontend/testing',
    slug: 'testing',
    readmePath: 'libs/testing/README.md',
    architecturePath: 'libs/testing/ARCHITECTURE.md',
    entryPoints: [
      'libs/testing/src/index.ts',
      'libs/testing/src/coverage/index.ts',
      'libs/testing/src/dom/index.ts',
      'libs/testing/src/hooks/index.ts',
      'libs/testing/src/reporter/index.ts',
      'libs/testing/src/runner/index.ts',
    ],
    category: 'core',
  },
  {
    name: 'Linter',
    packageName: '@hyperfrontend/linter',
    slug: 'linter',
    readmePath: 'libs/linter/README.md',
    architecturePath: 'libs/linter/ARCHITECTURE.md',
    entryPoints: ['libs/linter/src/index.ts', 'libs/linter/src/helpers/index.ts', 'libs/linter/src/testing/index.ts'],
    category: 'supporting',
  },
  {
    name: 'Workspace',
    packageName: '@hyperfrontend/workspace',
    slug: 'workspace',
    readmePath: 'libs/workspace/README.md',
    architecturePath: 'libs/workspace/ARCHITECTURE.md',
    entryPoints: [
      'libs/workspace/src/index.ts',
      'libs/workspace/src/cli/index.ts',
      'libs/workspace/src/executors/build/index.ts',
      'libs/workspace/src/executors/e2e/index.ts',
      'libs/workspace/src/executors/publish/index.ts',
      'libs/workspace/src/executors/service/index.ts',
      'libs/workspace/src/executors/test/index.ts',
      'libs/workspace/src/executors/typecheck/index.ts',
      'libs/workspace/src/executors/version/index.ts',
      'libs/workspace/src/executors/version-batch/index.ts',
      'libs/workspace/src/executors/version-check/index.ts',
      'libs/workspace/src/generators/index.ts',
      'libs/workspace/src/generators/application/index.ts',
      'libs/workspace/src/generators/hooks/index.ts',
      'libs/workspace/src/generators/library/index.ts',
      'libs/workspace/src/generators/make-publishable/index.ts',
      'libs/workspace/src/generators/move/index.ts',
      'libs/workspace/src/generators/rename/index.ts',
      'libs/workspace/src/generators/service/index.ts',
      'libs/workspace/src/generators/workspace/index.ts',
      'libs/workspace/src/git-hooks/index.ts',
      'libs/workspace/src/graph/index.ts',
      'libs/workspace/src/hooks/index.ts',
      'libs/workspace/src/lint/index.ts',
      'libs/workspace/src/progress/index.ts',
      'libs/workspace/src/runner/index.ts',
    ],
    category: 'supporting',
  },
  {
    name: 'Server',
    packageName: '@hyperfrontend/server',
    slug: 'server',
    readmePath: 'libs/server/README.md',
    architecturePath: 'libs/server/ARCHITECTURE.md',
    entryPoints: [
      'libs/server/src/index.ts',
      'libs/server/src/environment/index.ts',
      'libs/server/src/forward/index.ts',
      'libs/server/src/identity/index.ts',
      'libs/server/src/lines/index.ts',
      'libs/server/src/manifest/index.ts',
      'libs/server/src/policy/index.ts',
      'libs/server/src/shield/index.ts',
      'libs/server/src/store/index.ts',
      'libs/server/src/store/sqlite/index.ts',
    ],
    category: 'core',
  },
  {
    name: 'Forge',
    packageName: '@hyperfrontend/forge',
    slug: 'forge',
    readmePath: 'libs/forge/README.md',
    architecturePath: 'libs/forge/ARCHITECTURE.md',
    entryPoints: [
      'libs/forge/src/index.ts',
      'libs/forge/src/address/index.ts',
      'libs/forge/src/any-host/index.ts',
      'libs/forge/src/forge/index.ts',
      'libs/forge/src/forgejo/index.ts',
      'libs/forge/src/github/index.ts',
      'libs/forge/src/gitlab/index.ts',
      'libs/forge/src/hosts/index.ts',
      'libs/forge/src/runs/index.ts',
      'libs/forge/src/runs/client/index.ts',
      'libs/forge/src/service/index.ts',
    ],
    category: 'supporting',
  },
]

/**
 * Extracted section from markdown content.
 */
export interface ExtractedSection {
  /** Section heading text */
  title: string
  /** Heading level (1-6) */
  level: number
  /** Section content (excluding heading) */
  content: string
  /** URL anchor slug */
  anchor: string
}

/**
 * Internal section builder during parsing.
 */
interface SectionBuilder {
  /** Section heading text */
  title: string
  /** Heading level (1-6) */
  level: number
  /** Lines of content being collected */
  content: string[]
  /** URL anchor slug */
  anchor: string
}

/**
 * Extract sections from markdown content
 *
 * @param content - The markdown content to extract sections from
 * @returns An array of sections with title, level, content, and anchor
 */
export function extractSections(content: string): ExtractedSection[] {
  const sections: ExtractedSection[] = []
  const lines = content.split('\n')

  let currentSection: SectionBuilder | null = null

  for (const line of lines) {
    const headerMatch = line.match(/^(#{1,6})\s+(.+)$/)

    if (headerMatch) {
      if (currentSection) {
        sections.push({
          ...currentSection,
          content: currentSection.content.join('\n').trim(),
        })
      }

      const level = headerMatch[1].length
      const title = headerMatch[2]
      const anchor = title
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-')

      currentSection = { title, level, content: [], anchor }
    } else if (currentSection) {
      currentSection.content.push(line)
    }
  }

  if (currentSection) {
    sections.push({
      ...currentSection,
      content: currentSection.content.join('\n').trim(),
    })
  }

  return sections
}

/** The hosts whose images are badges: the two services that draw the repository's own, and shields. */
const BADGE_HOSTS = ['runs.hyperfrontend.dev', 'stats.hyperfrontend.dev', 'img.shields.io']

/**
 * Whether a centered paragraph is a badge block rather than content: it shows an image of a badge host, or one under a `/badge/` path.
 *
 * @param block - The paragraph's markup
 * @returns True for a badge block
 */
function isBadgeBlock(block: string): boolean {
  const lower = block.toLowerCase()
  return BADGE_HOSTS.some((host) => lower.includes(host)) || lower.includes('/badge/')
}

/**
 * Remove badge section from README content (typically at the top)
 *
 * Only centered paragraphs that actually contain badge images are removed. A
 * README may also centre a screenshot or demo capture, and that belongs on the
 * page: stripping every centered paragraph would delete it with no trace.
 *
 * @param content - The markdown content to clean
 * @returns The content with badges removed
 */
export function removeBadges(content: string): string {
  const cleaned = content.replace(/<p align="center">[\s\S]*?<\/p>/g, (block) => (isBadgeBlock(block) ? '' : block))

  return cleaned.replace(/^\[!\[.*?\]\(.*?\)\]\(.*?\)\s*$/gm, '').trim()
}

/**
 * Context for transforming relative links in submodule content
 */
export interface TransformLinksContext {
  /** The library slug (e.g., 'network-protocol') */
  librarySlug?: string
  /** The current submodule path (e.g., 'browser') */
  submodulePath?: string
}

/**
 * Transform links from GitHub URLs to docs site URLs
 *
 * @param content - The markdown content with GitHub links
 * @param context - Optional context for resolving relative links in submodules
 * @returns The content with transformed links
 */
export function transformLinks(content: string, context?: TransformLinksContext): string {
  let transformed = content

  transformed = transformed.replace(
    /\]\(https:\/\/github\.com\/AndrewRedican\/hyperfrontend\/blob\/main\/libs\/([^/)]+)\/README\.md\)/g,
    '](/docs/libraries/$1)'
  )

  transformed = transformed.replace(
    /\]\(https:\/\/github\.com\/AndrewRedican\/hyperfrontend\/blob\/main\/libs\/utils\/([^/)]+)\/README\.md\)/g,
    '](/docs/libraries/utils/$1)'
  )

  transformed = transformed.replace(
    /\]\(https:\/\/github\.com\/AndrewRedican\/hyperfrontend\/blob\/main\/ARCHITECTURE\.md\)/g,
    '](/architecture)'
  )

  transformed = transformed.replace(
    /\]\(https:\/\/github\.com\/AndrewRedican\/hyperfrontend\/blob\/main\/libs\/([^/)]+)\/ARCHITECTURE\.md\)/g,
    '](/docs/libraries/$1/architecture)'
  )

  transformed = transformed.replace(/\[([^[\]]+)\]\(\.\.\/\.\.\/libs\/([^/]+)\/README\.md\)/g, '[$1](/docs/libraries/$2)')

  if (context?.librarySlug) {
    transformed = transformed.replace(/\[([^[\]]+)\]\(\.\.\/([^/]+)\/README\.md\)/g, `[$1](/docs/libraries/${context.librarySlug}/$2)`)

    transformed = transformed.replace(/\[([^[\]]+)\]\(\.\.\/\.\.\/README\.md\)/g, `[$1](/docs/libraries/${context.librarySlug})`)

    // why: Inside a library, `ARCHITECTURE.md` names that library's own guide, not the workspace-root overview the filename would otherwise resolve to.
    transformed = transformed.replace(
      /\[([^[\]]+)\]\((?:\.\/|\.\.\/\.\.\/)?ARCHITECTURE\.md\)/g,
      `[$1](/docs/libraries/${context.librarySlug}/architecture)`
    )
  } else {
    transformed = transformed.replace(/\[([^[\]]+)\]\(\.\/ARCHITECTURE\.md\)/g, '[$1](/architecture)')
  }

  return transformed
}

/**
 * Mermaid diagram extracted from markdown.
 */
export interface MermaidDiagram {
  /** The diagram markup */
  diagram: string
  /** Position index in the original content */
  index: number
}

/**
 * Extract Mermaid diagram blocks from markdown
 *
 * @param content - The markdown content to extract diagrams from
 * @returns An array of diagram objects with diagram text and index
 */
export function extractMermaidDiagrams(content: string): MermaidDiagram[] {
  const diagrams: MermaidDiagram[] = []
  const regex = /```mermaid\n([\s\S]*?)```/g
  let match

  while ((match = regex.exec(content)) !== null) {
    diagrams.push({
      diagram: match[1].trim(),
      index: match.index,
    })
  }

  return diagrams
}

/**
 * Find a library by its URL slug
 *
 * @param slug - The URL slug identifier for the library
 * @returns The library info or undefined if not found
 */
export function getLibraryBySlug(slug: string): LibraryInfo | undefined {
  return LIBRARIES.find((lib) => lib.slug === slug)
}

/**
 * Filter libraries by category
 *
 * @param category - The category to filter by
 * @returns An array of libraries matching the category
 */
export function getLibrariesByCategory(category: LibraryInfo['category']): LibraryInfo[] {
  return LIBRARIES.filter((lib) => lib.category === category)
}

/**
 * Check if a file exists in the workspace
 *
 * @param relativePath - The relative path from workspace root
 * @returns True if the file exists, false otherwise
 */
export function fileExists(relativePath: string): boolean {
  return existsSync(join(WORKSPACE_ROOT, relativePath))
}
