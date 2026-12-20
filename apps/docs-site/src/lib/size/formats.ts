import type { Sizes } from './metrics'
import type { SizeFile, SizeReportView } from './report'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { bundledSizes, publishedSizes, sumSizes } from './metrics'

/**
 * The formats a package is published in, compared: every file of the tarball
 * falls in exactly one row, so the rows add up to the unpacked size.
 */

/** One row of the comparison. */
export interface FormatRow {
  /** A stable key. */
  readonly key: string
  /** The row's label. */
  readonly label: string
  /** Whether its files are JavaScript a consumer loads, or files that travel with it. */
  readonly group: 'code' | 'other'
  /** How many files it holds. */
  readonly files: number
  /** Its files as the tarball holds them, summed. */
  readonly published: Sizes
  /**
   * Its code minified, summed: each module file minified alone, and each browser bundle once, by its `.min.js` where the package
   * ships one beside it. Null for a row with no code a consumer loads.
   */
  readonly minified: Sizes | null
}

/** A row's rule: its label, its group, and which files it takes. */
interface FormatRule {
  /** A stable key. */
  readonly key: string
  /** The row's label. */
  readonly label: string
  /** The row's group. */
  readonly group: 'code' | 'other'
  /** Whether a file belongs to it. */
  readonly takes: (file: SizeFile) => boolean
}

/**
 * A rule for the JavaScript of one module format.
 *
 * @param format - The format as a report names it
 * @param label - The row's label
 * @returns The rule
 */
function code(format: string, label: string): FormatRule {
  return { key: format, label, group: 'code', takes: (file) => file.format === format }
}

/**
 * A rule for files that are no JavaScript, by role.
 *
 * @param key - A stable key
 * @param label - The row's label
 * @param roles - The roles it takes
 * @returns The rule
 */
function other(key: string, label: string, roles: readonly string[]): FormatRule {
  return { key, label, group: 'other', takes: (file) => file.format === null && roles.includes(file.role) }
}

/** The rows, in order; a file no earlier rule takes is one of the other files. */
const RULES: readonly FormatRule[] = [
  code('esm', 'ESM'),
  code('cjs', 'CommonJS'),
  code('iife', 'IIFE'),
  code('umd', 'UMD'),
  code('script', 'Scripts'),
  other('types', 'Declarations', ['types']),
  other('docs', 'Docs and licences', ['docs', 'licences']),
  other('binary', 'Executables', ['binary']),
  { key: 'other', label: 'Other files', group: 'other', takes: () => true },
]

/**
 * The minified sizes of a row's code. A browser bundle shipped both plain and as `.min.js` is one bundle a page loads once, so the
 * pair is counted once, by its `.min.js`.
 *
 * @param files - The row's files
 * @returns The sums, or null where no file is loaded code
 */
function minifiedOf(files: readonly SizeFile[]): Sizes | null {
  const bundles = createMap<string, Sizes>()
  for (const file of files) {
    if (file.loaded === null) continue
    const key = file.path.replace(/\.min\.js$/, '.js')
    if (!bundles.has(key) || file.minified) bundles.set(key, bundledSizes(file.loaded))
  }
  return bundles.size === 0 ? null : sumSizes([...bundles.values()])
}

/**
 * The format comparison of a report: every row that holds a file.
 *
 * @param report - The version's size analysis
 * @returns The rows, in the comparison's fixed order
 *
 * @example
 * ```typescript
 * formatRows(report).map((row) => row.label) // => ['ESM', 'CommonJS', 'IIFE', 'UMD', 'Declarations', 'Docs and licences', 'Other files']
 * ```
 */
export function formatRows(report: SizeReportView): FormatRow[] {
  const taken = createMap<string, SizeFile[]>()
  for (const file of report.files) {
    const rule = RULES.find((candidate) => candidate.takes(file)) as FormatRule
    taken.set(rule.key, [...(taken.get(rule.key) ?? []), file])
  }
  return RULES.flatMap((rule) => {
    const files = taken.get(rule.key)
    if (files === undefined) return []
    return [
      {
        key: rule.key,
        label: rule.label,
        group: rule.group,
        files: files.length,
        published: sumSizes(files.map(publishedSizes)),
        minified: rule.group === 'code' ? minifiedOf(files) : null,
      },
    ]
  })
}
