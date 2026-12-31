/**
 * Reads the `_headers` file an export carries and answers the headers the edge adds to a path, so a local preview serves what production does.
 *
 * @module lib/site-preview/edge-rules
 */
import type { EdgeHeaderRule } from '../edge-headers'
import { assign, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** A rule while its file is read: its path, and its headers in the order they are written. */
interface RuleInProgress {
  /** The path, exact or ending in `*` */
  readonly path: string
  /** The headers so far, as name and value */
  readonly headers: [string, string][]
}

/**
 * Read the rules of a `_headers` file: a line that starts at the margin names a path, and each indented `Name: value` line under it a header.
 *
 * @param text - The file's text
 * @returns Its rules, in the file's order
 * @example
 * ```ts
 * parseEdgeRules('/*\n  X-Frame-Options: DENY\n')
 * // [{ path: '/*', headers: { 'X-Frame-Options': 'DENY' } }]
 * ```
 */
export function parseEdgeRules(text: string): EdgeHeaderRule[] {
  const rules: RuleInProgress[] = []
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue
    if (!line.startsWith(' ') && !line.startsWith('\t')) {
      rules.push({ path: line.trim(), headers: [] })
      continue
    }
    const cut = line.indexOf(':')
    const rule = rules.at(-1)
    if (cut !== -1 && rule !== undefined) rule.headers.push([line.slice(0, cut).trim(), line.slice(cut + 1).trim()])
  }
  return rules.map((rule) => ({ path: rule.path, headers: fromEntries(rule.headers) }))
}

/**
 * The headers the edge adds to a path's answer: those of every rule whose pattern the path matches, a later rule's value winning a name.
 *
 * A pattern is an exact path, or a prefix followed by `*`.
 *
 * @param rules - The rules, in the file's order
 * @param path - The URL path asked for, starting with `/` and without its query
 * @returns The headers, by name
 * @example
 * ```ts
 * edgeHeadersFor([{ path: '/*', headers: { A: '1' } }, { path: '/video/*', headers: { B: '2' } }], '/video/film.mp4')
 * // { A: '1', B: '2' }
 * ```
 */
export function edgeHeadersFor(rules: readonly EdgeHeaderRule[], path: string): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const rule of rules) {
    const matches = rule.path.endsWith('*') ? path.startsWith(rule.path.slice(0, -1)) : path === rule.path
    if (matches) assign(headers, rule.headers)
  }
  return headers
}
