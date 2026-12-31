/**
 * The statistics service tracks every publishable library: the `packages` array in the immutable
 * section of its configuration names each one by package, once, and names nothing else. Its
 * `isomorphic` array names, the same way, each publishable library whose project.json declares
 * isomorphic entry points, which is what the isomorphic badge marks. A missing package is inserted.
 *
 * @module rules/workspace/statistics-packages
 */

import type { Fix, Node } from '@hyperfrontend/linter'
import { dirname, join, posix, relative, sep } from 'node:path'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { defineRule } from '@hyperfrontend/linter'
import { mergeEdits } from '@hyperfrontend/linter/helpers'
import { readProjectFile, workspaceRootOf } from '@hyperfrontend/workspace/lint'
import { parseGroups } from './shared/isomorphic.ts'
import { namedLibraries } from './shared/libraries.ts'

/** What reading the configuration for a list found. */
interface Reading {
  /** Whether `node` is the list, every entry of it a string literal. */
  readonly readable: boolean
  /** Whether the immutable section writes no such list. */
  readonly absent: boolean
  /** The list, or the node closest to what keeps it from being read. */
  readonly node: Node
}

/** What reading the configuration for its immutable section found. */
interface Section {
  /** The section's object literal, or null when it is none. */
  readonly section: Node | null
  /** The node closest to what keeps it from being read. */
  readonly node: Node
}

/** One list of the immutable section, and the publishable libraries it must name. */
interface TrackedList {
  /** The member of the immutable section that holds it. */
  readonly member: string
  /** The package names it must name, with each library's workspace-relative path. */
  readonly expected: ReadonlyMap<string, string>
  /** What the rule reports for an entry that is not one of them. */
  readonly unknown: (name: string) => string
  /** What the rule reports for one of them the list lacks. */
  readonly missing: (name: string, path: string) => string
}

/** The service's configuration, workspace-relative. */
const CONFIG = 'apps/statistics/service.config.ts'

/** What the rule reports for a configuration whose list it cannot read. */
const UNREADABLE: Readonly<Record<string, string>> = {
  packages: 'The default export must be an object literal whose immutable.packages is an array of string literals, one per tracked package',
  isomorphic:
    'The default export must be an object literal whose immutable.isomorphic is an array of string literals, one per isomorphic package',
}

/**
 * The expression a type assertion or a `satisfies` check wraps.
 *
 * @param node - An expression
 * @returns The expression itself once every `as` and `satisfies` around it is removed
 */
function unwrapped(node: Node): Node {
  let inner = node
  while (inner.kind === 'TSAsExpression' || inner.kind === 'TSSatisfiesExpression') inner = inner.expression as Node
  return inner
}

/**
 * The value an object literal gives a member, as the running program reads it: the last one
 * where a key is written twice.
 *
 * @param object - The object literal
 * @param name - The key the member is written under
 * @returns The value, or null when no plain key names the member
 */
function member(object: Node, name: string): Node | null {
  let value: Node | null = null
  for (const property of object.properties as readonly Node[]) {
    if (property.kind !== 'Property' || property.computed === true) continue
    const key = property.key as Node
    if ((key.kind === 'Identifier' ? key.name : key.value) === name) value = unwrapped(property.value as Node)
  }
  return value
}

/**
 * Reads the immutable section out of what the configuration exports by default.
 *
 * @param exported - The default export's expression
 * @returns The section's object literal, and the node closest to the problem when it is none
 */
function immutableOf(exported: Node): Section {
  const object = unwrapped(exported)
  const value = object.kind === 'ObjectExpression' ? member(object, 'immutable') : null
  if (value === null) return { section: null, node: object }
  return { section: value.kind === 'ObjectExpression' ? value : null, node: value }
}

/**
 * Reads a list out of the immutable section.
 *
 * @param section - The immutable section's object literal
 * @param list - The member that holds the list
 * @returns The list when every entry is a string literal, otherwise the node closest to the problem
 */
function read(section: Node, list: string): Reading {
  const node = member(section, list)
  if (node === null) return { readable: false, absent: true, node: section }
  if (node.kind !== 'ArrayExpression') return { readable: false, absent: false, node }
  const other = (node.elements as readonly (Node | null)[]).find(
    (element) => element?.kind !== 'Literal' || typeof element.value !== 'string'
  )
  // why: a hole is no node, so the array answers for it.
  return other === undefined ? { readable: true, absent: false, node } : { readable: false, absent: false, node: other ?? node }
}

/**
 * The fix inserting package names into the list: each one before the first entry that sorts
 * after it when the list is in ascending order, otherwise after the last entry.
 *
 * @param text - The file's text
 * @param list - The array of string literals
 * @param names - The names to insert, in ascending order
 * @returns The fix, or null when the brackets hold anything besides entries, commas and whitespace
 */
function insertion(text: string, list: Node, names: readonly string[]): Fix | null {
  const elements = list.elements as readonly Node[]
  const first = elements[0]
  if (first === undefined) {
    if (text.slice(list.start + 1, list.end - 1).trim() !== '') return null
    return { start: list.start + 1, end: list.start + 1, text: names.map((name) => `'${name}'`).join(', ') }
  }
  const last = elements[elements.length - 1] as Node
  const lead = text.slice(list.start + 1, first.start)
  const gaps = elements.slice(1).map((element, index) => text.slice((elements[index] as Node).end, element.start))
  const tail = text.slice(last.end, list.end - 1).trim()
  // why: a comment belongs to the entry beside it, and an insertion cannot tell which side that is.
  if (lead.trim() !== '' || gaps.some((gap) => gap.trim() !== ',') || (tail !== '' && tail !== ',')) return null
  const quote = text[first.start]
  const separator = gaps[0] ?? `,${lead === '' ? ' ' : lead}`
  const sorted = elements.every(
    (element, index) => index === 0 || ((elements[index - 1] as Node).value as string) <= (element.value as string)
  )
  return mergeEdits(
    text,
    names.map((name) => {
      const entry = `${quote}${name}${quote}`
      const next = sorted ? elements.find((element) => (element.value as string) > name) : undefined
      return next === undefined
        ? { start: last.end, end: last.end, text: `${separator}${entry}` }
        : { start: next.start, end: next.start, text: `${entry}${separator}` }
    })
  )
}

export default defineRule<undefined, Node>({
  id: 'workspace/statistics-packages',
  language: 'code',
  fixable: true,
  create(context) {
    const path = context.file.path
    const root = workspaceRootOf(dirname(path))
    if (root === null || relative(root, path).split(sep).join(posix.sep) !== CONFIG) return {}
    /**
     * Reports what keeps one list from naming exactly the libraries it must.
     *
     * @param section - The immutable section's object literal
     * @param tracked - The list and what it must name
     */
    const check = (section: Node, tracked: TrackedList): void => {
      const { readable, absent, node: list } = read(section, tracked.member)
      // why: a workspace with no library of the kind has nothing to list, so the list may be left out
      if (absent && tracked.expected.size === 0) return
      if (!readable) {
        context.report({ start: list.start, end: list.end, message: UNREADABLE[tracked.member] as string })
        return
      }
      const listed = createSet<string>()
      for (const element of list.elements as readonly Node[]) {
        const name = element.value as string
        if (listed.has(name)) {
          context.report({
            start: element.start,
            end: element.end,
            message: `'${name}' is listed more than once in immutable.${tracked.member}`,
          })
        } else if (!tracked.expected.has(name)) {
          context.report({ start: element.start, end: element.end, message: tracked.unknown(name) })
        }
        listed.add(name)
      }
      const missing = [...tracked.expected.keys()].filter((name) => !listed.has(name)).sort()
      if (missing.length === 0) return
      const fix = insertion(context.file.text, list, missing)
      for (const name of missing) {
        context.report({
          start: list.start,
          end: list.end,
          message: tracked.missing(name, tracked.expected.get(name) as string),
          ...(fix === null ? {} : { fix }),
        })
      }
    }
    return {
      Program(program) {
        const exported = (program.body as readonly Node[]).find((statement) => statement.kind === 'ExportDefaultDeclaration')
        if (exported === undefined)
          return context.report({
            start: 0,
            at: { line: 1, column: 1, endLine: 1, endColumn: 1 },
            message: UNREADABLE['packages'] as string,
          })
        const { section, node } = immutableOf(exported.declaration as Node)
        if (section === null) return context.report({ start: node.start, end: node.end, message: UNREADABLE['packages'] as string })
        const libraries = namedLibraries(root)
        check(section, {
          member: 'packages',
          expected: createMap(libraries.map((library): [string, string] => [library.packageName, library.path])),
          unknown: (name) => `'${name}' is not the package name of a publishable library of this workspace`,
          missing: (name, at) =>
            `Publishable library '${name}' (${at}) is not listed in immutable.packages, so the service would never collect its downloads`,
        })
        check(section, {
          member: 'isomorphic',
          expected: createMap(
            libraries
              .filter((library) => parseGroups(readProjectFile(join(root, library.path))?.metadata?.['isomorphic']).length > 0)
              .map((library): [string, string] => [library.packageName, library.path])
          ),
          unknown: (name) => `'${name}' is not the package name of a publishable library that declares isomorphic entry points`,
          missing: (name, at) =>
            `Publishable library '${name}' (${at}) declares isomorphic entry points but is not listed in immutable.isomorphic, so its isomorphic badge would read no`,
        })
      },
    }
  },
})
