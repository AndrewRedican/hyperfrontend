/**
 * What a consumer loads of a package: the files `exports` names under the conditions of loaded
 * code, the browser bundles, and every file reachable from those through relative specifiers.
 *
 * @module size/reach
 */

import type { FlatEntry } from './exports'
import { posix } from 'node:path'
import { parseAst } from 'rollup/parseAst'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { entries as entriesOf, values } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { LOADED_CONDITIONS } from './exports'

/** The specifiers one file names. */
export interface Specifiers {
  /** Every specifier given as a string literal, in the order written. */
  readonly literal: readonly string[]
  /** How many `import()` and `require()` sites name their specifier any other way. */
  readonly unfollowed: number
}

/** What a consumer loads. */
export interface Reach {
  /** The loaded files, by path. */
  readonly loaded: ReadonlySet<string>
  /** How many specifiers of loaded files could not be followed because they are not string literals. */
  readonly unfollowed: number
}

/** A node of the syntax tree, read loosely. */
type TreeNode = Readonly<Record<string, unknown>>

// note: the extensions a relative specifier written without one is tried with, in order
const TRIED = ['', '.js', '.mjs', '.cjs', '.json', '/index.js', '/index.mjs', '/index.cjs']

/**
 * The text of a string literal node, or null for any other node.
 *
 * @param node - A node.
 * @returns Its value where it is a string literal.
 */
function literalOf(node: unknown): string | null {
  const literal = node as TreeNode | null
  return literal !== null && literal['type'] === 'Literal' && typeof literal['value'] === 'string' ? literal['value'] : null
}

/**
 * Collects the specifiers a file names: the sources of static imports and `export ... from`, and the argument of `import()` and of a
 * call of `require`. A file that does not parse names none.
 *
 * @param code - The file's text.
 * @returns The literal specifiers and the count of sites with any other.
 *
 * @example A file with a literal import and a computed require
 * ```typescript
 * specifiersOf("import a from './a.mjs'; require(name)") // => { literal: ['./a.mjs'], unfollowed: 1 }
 * ```
 */
export function specifiersOf(code: string): Specifiers {
  let tree: unknown
  try {
    tree = parseAst(code, { allowReturnOutsideFunction: true })
  } catch {
    return { literal: [], unfollowed: 0 }
  }
  const literal: string[] = []
  let unfollowed = 0
  const name = (found: unknown): void => {
    const text = literalOf(found)
    if (text === null) unfollowed += 1
    else literal.push(text)
  }
  const stack: unknown[] = [tree]
  while (stack.length > 0) {
    const node = stack.pop() as TreeNode
    const type = node['type']
    if (type === 'ImportDeclaration' || type === 'ExportAllDeclaration' || (type === 'ExportNamedDeclaration' && node['source'] !== null)) {
      name(node['source'])
    } else if (type === 'ImportExpression') {
      name(node['source'])
    } else if (
      type === 'CallExpression' &&
      (node['callee'] as TreeNode)['type'] === 'Identifier' &&
      (node['callee'] as TreeNode)['name'] === 'require'
    ) {
      name((node['arguments'] as readonly unknown[])[0])
    }
    for (const child of values(node)) {
      if (isArray(child)) stack.push(...child.filter((item) => typeof item === 'object' && item !== null))
      else if (typeof child === 'object' && child !== null) stack.push(child)
    }
  }
  return { literal: literal.reverse(), unfollowed }
}

/**
 * Resolves a relative specifier against the file that names it, trying the extensions a resolver would.
 *
 * @param from - The path of the naming file.
 * @param specifier - The specifier, `./` or `../` first.
 * @param exists - Whether the package holds a path.
 * @returns The path it names, or null where the package holds none.
 *
 * @example A specifier with its extension written
 * ```typescript
 * resolveRelative('lib/index.mjs', '../_shared/a.mjs', (path) => path === '_shared/a.mjs') // => '_shared/a.mjs'
 * ```
 */
export function resolveRelative(from: string, specifier: string, exists: (path: string) => boolean): string | null {
  const base = posix.normalize(posix.join(posix.dirname(from), specifier))
  for (const tried of TRIED) if (exists(`${base}${tried}`)) return `${base}${tried}`
  return null
}

/**
 * Finds what a consumer loads: the targets of every subpath under a condition whose last segment is `import`, `require`, `browser` or
 * `default`, the browser bundles given, and every file reachable from those through relative specifiers given as string literals.
 *
 * @param entries - The manifest's `exports`, flattened.
 * @param bundles - The paths of the browser bundles.
 * @param read - The text of a JavaScript file of the package, or null for any other path.
 * @returns The loaded files and how many specifiers could not be followed.
 *
 * @example A package whose root entry imports a shared file
 * ```typescript
 * declare const read: (path: string) => string | null
 *
 * reach([{ subpath: '.', conditions: { import: './index.mjs' } }], [], read).loaded // => Set { 'index.mjs', '_shared/a.mjs' }
 * ```
 */
export function reach(entries: readonly FlatEntry[], bundles: readonly string[], read: (path: string) => string | null): Reach {
  const loaded = createSet<string>()
  let unfollowed = 0
  const targets = entries.flatMap((entry) =>
    entriesOf(entry.conditions).flatMap(([condition, target]) =>
      LOADED_CONDITIONS.includes(condition.split('/').pop() as string) ? [posix.normalize(target)] : []
    )
  )
  const pending = [...targets, ...bundles]
  while (pending.length > 0) {
    const path = pending.shift() as string
    const code = read(path)
    if (code === null || loaded.has(path)) continue
    loaded.add(path)
    const named = specifiersOf(code)
    unfollowed += named.unfollowed
    for (const specifier of named.literal) {
      if (!specifier.startsWith('./') && !specifier.startsWith('../')) continue
      const resolved = resolveRelative(path, specifier, (candidate) => read(candidate) !== null)
      if (resolved !== null) pending.push(resolved)
    }
  }
  return { loaded, unfollowed }
}
