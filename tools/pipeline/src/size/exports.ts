/**
 * The manifest's `exports` flattened: each subpath with its targets by condition, nested
 * conditions joined by `/` in the order the manifest nests them.
 *
 * @module size/exports
 */

import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** One subpath of `exports`, flattened. */
export interface FlatEntry {
  /** The subpath, `.` for the root. */
  readonly subpath: string
  /** Each target by its joined condition, in the manifest's order. */
  readonly conditions: Readonly<Record<string, string>>
}

// note: what joins a nested condition to the conditions above it
const JOINER = '/'

// note: the conditions under which a target is loaded code, and so counts toward what a consumer loads
export const LOADED_CONDITIONS: readonly string[] = ['import', 'require', 'browser', 'default']

/**
 * The first string of a target: itself, the first string an array falls back to, or none for `null`.
 *
 * @param target - A target as the manifest writes it.
 * @returns The string, or null.
 */
function firstString(target: unknown): string | null {
  if (typeof target === 'string') return target
  if (!isArray(target)) return null
  for (const item of target) {
    const found = firstString(item)
    if (found !== null) return found
  }
  return null
}

/**
 * Flattens one subpath's targets into `conditions`, nested conditions joined by `/`.
 *
 * @param target - The subpath's target: a string, an array, `null` or an object of conditions.
 * @param path - The conditions above it, joined.
 * @param into - Where each target is written.
 */
function flatten(target: unknown, path: string, into: Record<string, string>): void {
  if (typeof target === 'object' && target !== null && !isArray(target)) {
    for (const [condition, nested] of entries(target as Readonly<Record<string, unknown>>)) {
      flatten(nested, path === '' ? condition : [path, condition].join(JOINER), into)
    }
    return
  }
  const found = firstString(target)
  if (found !== null) into[path === '' ? 'default' : path] = found
}

/**
 * Flattens a manifest's `exports`: a string is the root's `default`; an object whose keys start with `.` holds subpaths; any other object
 * is the root's conditions. Within a subpath nested conditions are joined by `/`; `null` targets are left out and an array takes its first
 * string.
 *
 * @param exportsField - The manifest's `exports`, as parsed.
 * @returns Each subpath, in the manifest's order.
 *
 * @example Nested conditions
 * ```typescript
 * flattenExports({ '.': { node: { import: './a.mjs' }, default: './b.cjs' } })
 * // => [{ subpath: '.', conditions: { 'node/import': './a.mjs', default: './b.cjs' } }]
 * ```
 */
export function flattenExports(exportsField: unknown): FlatEntry[] {
  if (exportsField === undefined || exportsField === null) return []
  const isSubpaths =
    typeof exportsField === 'object' && !isArray(exportsField) && entries(exportsField as object).some(([key]) => key.startsWith('.'))
  const subpaths: readonly (readonly [string, unknown])[] = isSubpaths ? entries(exportsField as object) : [['.', exportsField]]
  return subpaths.map(([subpath, target]) => {
    const conditions: Record<string, string> = {}
    flatten(target, '', conditions)
    return { subpath, conditions }
  })
}

/**
 * The target a bundler takes as an entry's ESM: the first condition, in the manifest's order, whose last segment is `import`.
 *
 * @param entry - A flattened subpath.
 * @returns The target, or null without an `import` condition.
 *
 * @example An entry with an import condition
 * ```typescript
 * importTarget({ subpath: '.', conditions: { types: './index.d.ts', import: './index.mjs' } }) // => './index.mjs'
 * ```
 */
export function importTarget(entry: FlatEntry): string | null {
  const found = entries(entry.conditions).find(([condition]) => condition.split('/').pop() === 'import')
  return found === undefined ? null : found[1]
}
