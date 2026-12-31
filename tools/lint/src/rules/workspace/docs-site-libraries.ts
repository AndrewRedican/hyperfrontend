/**
 * The documentation site documents exactly the publishable libraries: the `LIBRARIES` array of
 * the site's content and documentation generator names each by package, the content's array also
 * has each one placed on a level of the ecosystem hierarchy, and no listing of the site (those
 * arrays, the hierarchy, the navigation, a library page) names a package npm does not serve.
 *
 * @module rules/workspace/docs-site-libraries
 */

import type { Node, RuleContext } from '@hyperfrontend/linter'
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join, posix, sep } from 'node:path'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { defineRule } from '@hyperfrontend/linter'
import { workspaceRootOf } from '@hyperfrontend/workspace/lint'
import { namedLibraries } from './shared/libraries.ts'

/** The file placing libraries on the ecosystem hierarchy, workspace-relative. */
const ECOSYSTEM = 'apps/docs-site/src/lib/ecosystem.ts'

/** The files whose `LIBRARIES` array is checked, by where they sit in the site. */
const LISTING_FILES: Readonly<Record<string, string>> = {
  'content.ts': 'apps/docs-site/src/lib',
  'generate-docs.ts': 'apps/docs-site/scripts',
}

/** The files that name packages without a `LIBRARIES` array, by where they sit in the site. */
const NAMING_FILES: Readonly<Record<string, string>> = {
  'ecosystem.ts': 'apps/docs-site/src/lib',
  'navigation.ts': 'apps/docs-site/src/lib',
}

/** The directory every library page sits below, workspace-relative. */
const LIBRARY_PAGES = 'apps/docs-site/src/app/docs/libraries'

/** A package name written as a string literal, and the node it is written in. */
interface NamedNode {
  /** The package name. */
  readonly packageName: string
  /** The literal, which a problem is reported on. */
  readonly node: Node
}

/**
 * The package name a literal holds.
 *
 * @param node - The value
 * @returns The name, or null when the value is not a string literal
 */
function stringOf(node: Node | null | undefined): string | null {
  return node?.kind === 'Literal' && typeof node.value === 'string' ? node.value : null
}

/**
 * The name of a property's key.
 *
 * @param property - A property of an object literal
 * @returns The key's name, or null for a computed key
 */
function keyOf(property: Node): string | null {
  const key = property.key as Node | undefined
  return key?.kind === 'Identifier' ? (key.name as string) : stringOf(key)
}

/**
 * The package names an array of library entries lists.
 *
 * @param array - The array expression
 * @returns Each name written as a string literal, with its literal
 */
function listedPackages(array: Node): NamedNode[] {
  const names: NamedNode[] = []
  for (const element of array.elements as readonly (Node | null)[]) {
    if (element?.kind !== 'ObjectExpression') continue
    for (const property of element.properties as readonly Node[]) {
      const value = property.value as Node | undefined
      const packageName = stringOf(value)
      if (keyOf(property) === 'packageName' && packageName !== null) names.push({ packageName, node: value as Node })
    }
  }
  return names
}

/**
 * Whether a file is the one of a name that sits in a given site directory.
 *
 * @param path - The linted file
 * @param files - Site directories by file name
 * @returns The file's name when it is one of them, otherwise null
 */
function siteFile(path: string, files: Readonly<Record<string, string>>): string | null {
  const name = basename(path)
  const location = files[name]
  return location !== undefined && dirname(path).split(sep).join(posix.sep).endsWith(`/${location}`) ? name : null
}

/**
 * The message for a package the site names but npm does not serve.
 *
 * @param packageName - The package the site names
 * @returns The message
 */
function unpublished(packageName: string): string {
  return `'${packageName}' is not a publishable library, and the site documents only packages npm serves. A reserved or internal package keeps its README in the repository and stays off the site.`
}

/**
 * The listeners holding the `LIBRARIES` array of the content or the generator against the
 * publishable libraries, in both directions.
 *
 * @param context - The rule context
 * @param root - The workspace root
 * @param published - Every publishable library, each with its package name
 * @param content - Whether the file is the content, which alone answers for the hierarchy
 * @returns The listener for the array's declaration
 */
function listingListeners(
  context: RuleContext<undefined, Node>,
  root: string,
  published: ReturnType<typeof namedLibraries>,
  content: boolean
): Record<string, (node: Node) => void> {
  const names = createSet(published.map((library) => library.packageName))
  return {
    VariableDeclaration(node) {
      if (node.variableKind !== 'const' || (content && (node.parent as Node).kind !== 'ExportNamedDeclaration')) return
      for (const declarator of node.declarations as readonly Node[]) {
        const init = declarator.init as Node | null
        if ((declarator.id as Node).name !== 'LIBRARIES' || init?.kind !== 'ArrayExpression') continue
        const entries = listedPackages(init)
        const listed = createSet(entries.map((entry) => entry.packageName))
        const ecosystemFile = join(root, ECOSYSTEM)
        // context: only the content drives the index page, so only it answers for a library missing from the hierarchy.
        const ecosystem = content && existsSync(ecosystemFile) ? readFileSync(ecosystemFile, 'utf8') : null
        for (const { packageName, path: libraryPath } of [...published].sort((a, b) => a.packageName.localeCompare(b.packageName))) {
          const report = (message: string): void => context.report({ start: declarator.start, end: declarator.end, message })
          if (!listed.has(packageName)) report(`Publishable library '${packageName}' (${libraryPath}) is not listed in the LIBRARIES array`)
          if (ecosystem !== null && !ecosystem.includes(`'${packageName}'`)) {
            report(
              `Publishable library '${packageName}' (${libraryPath}) is not placed on any level of ECOSYSTEM_TIERS in ${ECOSYSTEM}, so it would not appear on /docs/libraries`
            )
          }
        }
        for (const entry of entries) {
          if (!names.has(entry.packageName))
            context.report({ start: entry.node.start, end: entry.node.end, message: unpublished(entry.packageName) })
        }
      }
    },
  }
}

export default defineRule<undefined, Node>({
  id: 'workspace/docs-site-libraries',
  language: 'code',
  fixable: false,
  create(context) {
    const path = context.file.path
    const listing = siteFile(path, LISTING_FILES)
    const naming = siteFile(path, NAMING_FILES)
    const page = basename(path) === 'page.tsx' && dirname(path).split(sep).join(posix.sep).includes(`/${LIBRARY_PAGES}/`)
    if (listing === null && naming === null && !page) return {}
    const root = workspaceRootOf(dirname(path))
    if (root === null) return {}
    const published = namedLibraries(root)
    if (listing !== null) return listingListeners(context, root, published, listing === 'content.ts')
    const names = createSet(published.map((library) => library.packageName))
    const check = (node: Node | null | undefined): void => {
      const packageName = stringOf(node)
      if (packageName !== null && !names.has(packageName))
        context.report({ start: (node as Node).start, end: (node as Node).end, message: unpublished(packageName) })
    }
    if (page) {
      return {
        JSXAttribute(node) {
          if ((node.name as Node).name === 'packageName') check(node.value as Node | null)
        },
      }
    }
    return {
      Property(node) {
        const key = keyOf(node)
        const value = node.value as Node
        if (key === 'packageName') check(value)
        else if (key === 'packages' && value.kind === 'ArrayExpression')
          for (const element of value.elements as readonly (Node | null)[]) check(element)
      },
    }
  },
})
