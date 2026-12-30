/**
 * A publishable library's isomorphic groups are well formed, and its manifest exports every
 * platform's entry point of every mirrored entry they make.
 *
 * @module rules/workspace/lib-isomorphic-entries
 */

import type { JsonNode, JsonObjectNode, JsonPropertyNode } from '@hyperfrontend/json-utils'
import type { JsonTreeNode, RuleModule } from '@hyperfrontend/linter'
import { existsSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { propertyOf, rootObject } from '@hyperfrontend/linter/helpers'
import { isPublishableLibrary, readPackageFile } from '@hyperfrontend/workspace/lint'
import { PARITY_FILE, RUNTIME_NAMES, RUNTIMES, isRoot, isomorphicGroups, parentOf, parityText, restBelow } from './shared/isomorphic.ts'

/** What the rule reports for a declaration that is not an array of groups. */
export const NOT_AN_ARRAY =
  'metadata.isomorphic is an array of groups, each naming two or more runtimes and the root of their entry points: [{ "browser": "./browser", "node": "./node" }].'

/** What the rule reports for a group that is not an object of two or more platforms. */
export const NOT_A_GROUP =
  'An isomorphic group names two or more runtimes, each with the root of its entry points, such as { "browser": "./browser", "node": "./node" }.'

/** What the rule reports for a root that is not an export key below the package root. */
export const NOT_A_ROOT =
  'A platform root is an export key below the package root, such as "./browser", with no pattern and no trailing slash.'

/** What the rule reports for a group whose roots are not distinct siblings. */
export const NOT_SIBLINGS =
  "An isomorphic group's roots are distinct siblings, such as ./browser and ./node, so each mirrored entry has one shared subpath to be documented under."

/**
 * What the rule reports for a runtime a group cannot name.
 *
 * @param runtime - The key the group gives
 * @returns The message
 */
export function unknownRuntime(runtime: string): string {
  return `'${runtime}' is not a runtime an isomorphic group can name; use ${RUNTIMES.join(', ')}, as metadata.compatibility names them.`
}

/**
 * What the rule reports for a root no export key sits at or below.
 *
 * @param root - The export key the group gives the platform
 * @returns The message
 */
export function emptyRoot(root: string): string {
  return `No export key is '${root}' or sits below it, so this platform of the group has no entry points.`
}

/**
 * What the rule reports for a root inside another group's root.
 *
 * @param root - The export key the group gives the platform
 * @param other - The other group's root it sits at or below
 * @returns The message
 */
export function overlappingRoot(root: string, other: string): string {
  return `'${root}' sits within '${other}', the root of another isomorphic group, so its entry points would mirror twice.`
}

/**
 * What the rule reports when the library has no parity file.
 *
 * @returns The message
 */
export function missingParityFile(): string {
  return `A library with isomorphic groups keeps the compiler's proof of their types in ${PARITY_FILE}: create the file empty and run lint with --fix to write it.`
}

/**
 * What the rule reports for an entry point whose mirror the manifest does not export.
 *
 * @param key - The entry point exported
 * @param roots - The group's roots
 * @param missing - The mirror's export key
 * @param runtime - The runtime whose entry point is missing
 * @returns The message
 */
export function missingMirror(key: string, roots: readonly string[], missing: string, runtime: string): string {
  return `'${key}' is in the isomorphic group of ${roots.join(' and ')}, but no '${missing}' is exported. Export the ${RUNTIME_NAMES[runtime]} mirror, or move the entry point out of the group's roots.`
}

/**
 * What the rule reports for an entry point at the shared subpath of mirrored entries.
 *
 * @param key - The entry point
 * @param mirrors - The mirrored entry's export keys
 * @returns The message
 */
export function takenSharedSubpath(key: string, mirrors: readonly string[]): string {
  return `'${key}' is the shared subpath of the isomorphic entries ${mirrors.join(' and ')}, where they are documented, so it cannot be an entry point of its own.`
}

/**
 * The string a node holds.
 *
 * @param node - A JSON value
 * @returns The string, or null
 */
function stringOf(node: JsonNode): string | null {
  return node.kind === 'string' ? (node.value as string) : null
}

/**
 * Checks project.json: each group, each root, and the parity file.
 *
 * @param root - The manifest's root object
 * @param libraryRoot - The library's absolute root
 * @param report - Reports a problem on a node
 */
function checkDeclaration(
  root: JsonObjectNode,
  libraryRoot: string,
  report: (node: JsonNode | JsonPropertyNode, message: string) => void
): void {
  const metadata = propertyOf(root, 'metadata')
  const declaration = metadata?.value.kind === 'object' ? propertyOf(metadata.value, 'isomorphic') : null
  if (declaration === null) return
  if (declaration.value.kind !== 'array') {
    report(declaration, NOT_AN_ARRAY)
    return
  }
  const exportsMap = readPackageFile(libraryRoot)?.exports
  const exportKeys = exportsMap !== null && typeof exportsMap === 'object' ? keys(exportsMap as Readonly<Record<string, unknown>>) : []
  const claimed: string[] = []
  for (const group of declaration.value.elements) {
    if (group.kind !== 'object' || group.properties.length < 2) {
      report(group, NOT_A_GROUP)
      continue
    }
    const roots: string[] = []
    for (const property of group.properties) {
      const runtime = property.key.value as string
      const value = stringOf(property.value)
      if (!RUNTIMES.includes(runtime)) report(property.key, unknownRuntime(runtime))
      if (!isRoot(value)) {
        report(property.value, NOT_A_ROOT)
        continue
      }
      roots.push(value)
      const other = claimed.find((known) => restBelow(value, known) !== null || restBelow(known, value) !== null)
      if (other !== undefined) report(property.value, overlappingRoot(value, other))
      if (!exportKeys.some((key) => restBelow(key, value) !== null)) report(property.value, emptyRoot(value))
    }
    if (roots.length === group.properties.length && (createSet(roots).size !== roots.length || createSet(roots.map(parentOf)).size !== 1))
      report(group, NOT_SIBLINGS)
    claimed.push(...roots)
  }
  if (parityText(libraryRoot) !== null && !existsSync(join(libraryRoot, PARITY_FILE))) report(declaration.key, missingParityFile())
}

/**
 * Checks package.json: every mirror of every exported entry point, and the shared subpaths.
 *
 * @param root - The manifest's root object
 * @param libraryRoot - The library's absolute root
 * @param report - Reports a problem on a node
 */
function checkExports(
  root: JsonObjectNode,
  libraryRoot: string,
  report: (node: JsonNode | JsonPropertyNode, message: string) => void
): void {
  const exportsMap = propertyOf(root, 'exports')
  if (exportsMap?.value.kind !== 'object') return
  const properties = exportsMap.value.properties
  for (const group of isomorphicGroups(libraryRoot)) {
    const roots = group.platforms.map(({ root: platformRoot }) => platformRoot)
    for (const entry of group.entries) {
      const present = entry.mirrors.map(({ subpath }) => subpath)
      for (const mirror of entry.mirrors) {
        const property = properties.find(({ key }) => key.value === mirror.subpath) as JsonPropertyNode
        for (const missing of entry.missing) {
          const runtime = group.platforms.find(({ root: platformRoot }) => restBelow(missing, platformRoot) !== null)?.runtime as string
          report(property.key, missingMirror(mirror.subpath, roots, missing, runtime))
        }
      }
      const shared = properties.find(({ key }) => key.value === entry.shared)
      if (shared !== undefined) report(shared.key, takenSharedSubpath(entry.shared, present))
    }
  }
}

const rule: RuleModule<undefined, JsonTreeNode> = {
  id: 'workspace/lib-isomorphic-entries',
  language: 'json',
  fixable: false,
  create(context) {
    const name = basename(context.file.path)
    const libraryRoot = dirname(context.file.path)
    if ((name !== 'project.json' && name !== 'package.json') || !isPublishableLibrary(libraryRoot)) return {}
    const report = (node: JsonNode | JsonPropertyNode, message: string): void =>
      context.report({ start: node.start, end: node.end, message })
    return {
      document(node) {
        const root = rootObject(node)
        if (root === null) return
        if (name === 'project.json') checkDeclaration(root, libraryRoot, report)
        else checkExports(root, libraryRoot, report)
      },
    }
  },
}

export default rule
