/**
 * A publishable library's documentation claims no dependencies only when installing the package
 * installs none. The rule works out what the published manifest declares the way the build writes
 * it: the source manifest's `dependencies`, less the workspace's own packages, which the build
 * inlines and leaves out, less the third-party packages a format bundles under `bundleAllDeps`;
 * a peer the package requires counts as well. A claim such as "zero dependencies" in a package
 * that declares any of them is reported with their names.
 *
 * @module rules/workspace/lib-readme-dependency-claims
 */

import type { MarkdownNode, RuleContext } from '@hyperfrontend/linter'
import { readdirSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { defineRule } from '@hyperfrontend/linter'
import { isPublishableLibrary, projectRootOf, readPackageFile, readProjectFile, workspaceRootOf } from '@hyperfrontend/workspace/lint'

/** How a peer is declared beside its range. */
interface PeerMeta {
  /** Whether a consumer may leave the peer out. */
  readonly optional?: boolean
}

/** A format's third-party bundling, when it names packages to leave out. */
interface BundleAllDeps {
  /** Packages the format keeps external although it bundles the rest. */
  readonly exclude?: readonly string[]
}

/** The part of a project's build target the rule reads. */
interface BuildTarget {
  /** The executor's options, the ESM and CommonJS formats among them. */
  readonly options?: Record<string, unknown>
}

/** A publishable library and the workspace it sits in. */
interface Library {
  /** The library's directory. */
  readonly project: string
  /** The workspace root. */
  readonly root: string
}

/** The fields of a manifest the rule reads. */
interface Manifest {
  /** The runtime dependencies. */
  readonly dependencies?: Readonly<Record<string, string>>
  /** The peers a consumer installs beside the package. */
  readonly peerDependencies?: Readonly<Record<string, string>>
  /** Which peers are optional. */
  readonly peerDependenciesMeta?: Readonly<Record<string, PeerMeta>>
}

/** The options of one ESM or CommonJS format of the build that decide what it bundles. */
interface FormatOptions {
  /** Whether the workspace's own packages are inlined; true unless set false. */
  readonly bundleWorkspaceDeps?: boolean
  /** Whether third-party dependencies are bundled, with packages added or left out. */
  readonly bundleAllDeps?: boolean | BundleAllDeps
}

/** What a claim is matched in: prose, headings and table cells, inline code aside. */
const CLAIMS = [
  /\b(?:zero|no)[- ](?:(?:external|runtime|third[- ]party|npm|install[- ]time|production|other)[- ])*dependenc(?:y|ies)\b(?![- ](?:array|section|cycle|graph|list|injection|tracking|field|map|declaration|check|edge|order|resolution|version)s?\b|\s+(?:on|upon)\b)/gi,
  /\bdependency[- ]free\b/gi,
  /\bwithout (?:any )?(?:(?:external|runtime|third[- ]party|npm) )*dependencies\b/gi,
  /\binstalls? no (?:other )?(?:dependencies|packages)\b/gi,
  /\bdependencies\s*:\s*none\b/gi,
]

/** A heading under which a paragraph opening with "None" answers that there are no dependencies. */
const DEPENDENCY_HEADING = /^(?:runtime |external |third-party )?dependencies$/i

/** Stands in for inline code in flattened prose, so a quoted value is never read as a claim. */
const CODE_MARK = '·'

/** Packages the build never bundles, whatever its options say. */
const NEVER_BUNDLED = ['typescript']

const packagesByRoot = /*#__PURE__*/ createMap<string, ReadonlySet<string>>()
const declaredByProject = /*#__PURE__*/ createMap<string, readonly string[]>()

/**
 * The package names the workspace's own projects carry: the name in the manifest beside each
 * `project.json`, read once per workspace.
 *
 * @param root - The directory the walk starts from, the workspace's top
 * @returns The package names the workspace's projects publish under
 * @example
 * workspacePackages('/repo').has('@scope/utils') // true
 */
function workspacePackages(root: string): ReadonlySet<string> {
  const known = packagesByRoot.get(root)
  if (known !== undefined) return known
  const names = createSet<string>()
  const walk = (directory: string): void => {
    const entries = readdirSync(directory, { withFileTypes: true })
    if (entries.some((entry) => entry.name === 'project.json' && entry.isFile())) {
      const name = readPackageFile(directory)?.name
      if (typeof name === 'string') names.add(name)
    }
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== 'dist' && !entry.name.startsWith('.'))
        walk(join(directory, entry.name))
    }
  }
  walk(root)
  packagesByRoot.set(root, names)
  return names
}

/**
 * The ESM and CommonJS formats a project's build target configures.
 *
 * @param project - The library's directory
 * @returns Each format's options, none when the build configures neither
 * @example
 * formatsOf('/repo/libs/a') // [{ bundleAllDeps: true }, { bundleAllDeps: true }]
 */
function formatsOf(project: string): readonly FormatOptions[] {
  const build = readProjectFile(project)?.targets?.['build'] as BuildTarget | undefined
  const options = build?.options ?? {}
  return [options['esm'], options['cjs']].flatMap((format) =>
    format === undefined ? [] : isArray(format) ? format : [format]
  ) as FormatOptions[]
}

/**
 * What installing a library installs: its published runtime dependencies and the peers it
 * requires, worked out once per library.
 *
 * @param project - The library's directory
 * @param root - The workspace root
 * @returns The package names, peers marked, in manifest order
 * @example
 * declaredDependencies('/repo/libs/a', '/repo') // ['tslib', 'react (peer)']
 */
function declaredDependencies(project: string, root: string): readonly string[] {
  const known = declaredByProject.get(project)
  if (known !== undefined) return known
  const manifest = (readPackageFile(project) ?? {}) as Manifest
  const peers = manifest.peerDependencies ?? {}
  const own = workspacePackages(root)
  const formats = formatsOf(project)
  const keepsWorkspace = formats.some((format) => format.bundleWorkspaceDeps === false)
  const bundling = formats.filter((format) => format.bundleAllDeps !== undefined && format.bundleAllDeps !== false)
  const exclude = bundling.flatMap((format) => (typeof format.bundleAllDeps === 'object' ? (format.bundleAllDeps.exclude ?? []) : []))
  const bundled = (name: string): boolean =>
    bundling.length > 0 && !(name in peers) && !NEVER_BUNDLED.includes(name) && !exclude.includes(name)
  const runtime = keys(manifest.dependencies ?? {}).filter((name) => (own.has(name) ? keepsWorkspace : !bundled(name)))
  const required = keys(peers)
    .filter((name) => !runtime.includes(name) && manifest.peerDependenciesMeta?.[name]?.optional !== true)
    .map((name) => `${name} (peer)`)
  const declared = [...runtime, ...required]
  declaredByProject.set(project, declared)
  return declared
}

/**
 * The text a node renders with inline code replaced by a mark, and markup and HTML dropped.
 *
 * @param node - A paragraph, heading or table cell
 * @returns What a reader sees, inline code aside
 * @example
 * flatten(paragraphOf('**Zero dependencies** - `x`')) // 'Zero dependencies - ·'
 */
function flatten(node: MarkdownNode): string {
  if (node.kind === 'inlineCode') return CODE_MARK
  if (node.kind === 'text') return node.value as string
  if (node.kind === 'break') return '\n'
  return (node.children ?? []).map(flatten).join('')
}

/**
 * The library whose documentation a file is, when it is a publishable library's Markdown other
 * than its changelog.
 *
 * @param path - The file's path
 * @returns The library's directory and the workspace root, or null
 * @example
 * libraryOf('/repo/libs/a/README.md') // { project: '/repo/libs/a', root: '/repo' }
 */
function libraryOf(path: string): Library | null {
  if (!path.endsWith('.md') || basename(path) === 'CHANGELOG.md') return null
  const project = projectRootOf(dirname(path))
  const root = workspaceRootOf(dirname(path))
  if (project === null || root === null || !isPublishableLibrary(project)) return null
  return { project, root }
}

export default defineRule<undefined, MarkdownNode>({
  id: 'workspace/lib-readme-dependency-claims',
  language: 'markdown',
  fixable: false,
  create(context: RuleContext<undefined, MarkdownNode>) {
    const library = libraryOf(context.file.path)
    if (library === null) return {}
    const declared = declaredDependencies(library.project, library.root)
    if (declared.length === 0) return {}
    const source = context.file.text
    const names = declared.map((name) => `\`${name}\``).join(', ')
    let section = ''

    /**
     * Reports a claim, over its own characters where the source spells it as the text does,
     * otherwise over the node that holds it.
     *
     * @param node - The node the claim was found in
     * @param claim - The claim as a reader sees it
     */
    const report = (node: MarkdownNode, claim: string): void => {
      const { start, end } = node.position
      const at = source.indexOf(claim, start.offset)
      const inside = at !== -1 && at + claim.length <= end.offset
      context.report({
        start: inside ? at : start.offset,
        end: inside ? at + claim.length : end.offset,
        message: `"${claim}" says the package has no dependencies, but installing it installs ${names}. Say what it depends on, or remove the claim.`,
      })
    }

    /**
     * Reads a block's text for claims, one report for overlapping phrasings of the same claim.
     *
     * @param node - A paragraph, heading or table cell
     * @returns Whether the block holds a claim
     */
    const read = (node: MarkdownNode): boolean => {
      const text = flatten(node)
      const found = CLAIMS.flatMap((claim) => [...text.matchAll(claim)]).sort((a, b) => a.index - b.index)
      let reach = -1
      for (const match of found) {
        if (match.index < reach) continue
        reach = match.index + match[0].length
        report(node, match[0])
      }
      return found.length > 0
    }

    return {
      heading(node) {
        section = flatten(node).trim()
        read(node)
      },
      tableCell(node) {
        read(node)
      },
      paragraph(node, parents) {
        if (read(node)) return
        const opening = /^none\b/i.exec(flatten(node).trimStart())
        if (opening !== null && parents.length === 1 && DEPENDENCY_HEADING.test(section)) report(node, opening[0])
      },
      tableRow(row) {
        const cells = (row.children as readonly MarkdownNode[]).map((cell) => flatten(cell).trim())
        const answer = (row.children as readonly MarkdownNode[])[1]
        if (answer !== undefined && DEPENDENCY_HEADING.test(cells[0] as string) && /^(?:none|zero|0)\.?$/i.test(cells[1] as string))
          report(answer, cells[1] as string)
      },
    }
  },
})
