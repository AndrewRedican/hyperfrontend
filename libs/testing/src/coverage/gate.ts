import type { CoverageThresholds } from '../runner/config'
import type { FileCoverage, Metric } from './lcov'
import { fileTotals, overallTotals, percentOf, uncoveredRanges } from './lcov'

/**
 * One rendered row of the coverage table.
 */
type Row = {
  /** The file's path, or the label of the totals row. */
  file: string
  /** Percentage of lines executed. */
  lines: string
  /** Percentage of branches taken. */
  branches: string
  /** Percentage of functions entered. */
  functions: string
  /** The lines the file never ran, as ranges. */
  uncovered: string
}

/** The columns in the order they render. */
const ORDER = ['file', 'lines', 'branches', 'functions', 'uncovered'] as const

/** What each column is headed with, which is also its minimum width. */
const HEADINGS: Row = { file: 'file', lines: 'line %', branches: 'branch %', functions: 'funcs %', uncovered: 'uncovered lines' }

/** A run of backticks, which a code span's fence must outnumber. */
const BACKTICKS = /`+/g

/**
 * Renders the per-file coverage table, closing with the project's totals, as the lines of a GitHub-flavoured Markdown table
 * whose columns are padded to line up in a terminal. Each path is a code span, so no character of it is read as Markdown,
 * and the lines go into a pull-request comment or a job summary as they are, with a blank line before and after.
 *
 * @param files - The merged files, in any order.
 * @returns The table, one string per line: the header, the delimiter, one row per file sorted by path, and the totals.
 * @example Printing the table a run ends with
 * ```ts
 * console.log(renderCoverageTable([...mergeLcov(reports).values()]).join('\n'))
 * // | file            | line % | branch % | funcs % | uncovered lines |
 * // | :-------------- | -----: | -------: | ------: | --------------: |
 * // | `src/double.ts` |  66.67 |    50.00 |  100.00 |               3 |
 * // | `src/other.ts`  | 100.00 |   100.00 |  100.00 |                 |
 * // | all files       |  80.00 |    50.00 |  100.00 |                 |
 * ```
 */
export function renderCoverageTable(files: readonly FileCoverage[]): string[] {
  const rows = [...files]
    .sort((left, right) => (left.path < right.path ? -1 : 1))
    .map((file) => {
      const totals = fileTotals(file)
      return {
        file: codeSpan(file.path),
        lines: percent(totals.lines),
        branches: percent(totals.branches),
        functions: percent(totals.functions),
        uncovered: uncoveredRanges(file).join(' '),
      }
    })

  const overall = overallTotals(files)
  const summary: Row = {
    file: 'all files',
    lines: percent(overall.lines),
    branches: percent(overall.branches),
    functions: percent(overall.functions),
    uncovered: '',
  }

  const all = [...rows, summary]
  const widths: Record<(typeof ORDER)[number], number> = {
    file: widthOf(all, 'file'),
    lines: widthOf(all, 'lines'),
    branches: widthOf(all, 'branches'),
    functions: widthOf(all, 'functions'),
    uncovered: widthOf(all, 'uncovered'),
  }
  // how: the file column is left-aligned and every other column right-aligned, in the terminal by padding and in Markdown by the colons
  const delimiter = `| ${ORDER.map((key) => (key === 'file' ? `:${'-'.repeat(widths[key] - 1)}` : `${'-'.repeat(widths[key] - 1)}:`)).join(' | ')} |`

  return [line(HEADINGS, widths), delimiter, ...rows.map((row) => line(row, widths)), line(summary, widths)]
}

/**
 * Writes a path as a code span a table cell holds whole: fenced by one backtick more than its longest run of them, with a
 * space inside each fence when it starts or ends with one, and every pipe escaped, the backslashes before a pipe doubled
 * first so that they do not escape the escape.
 *
 * @param path - The file's path.
 * @returns The cell's text.
 */
function codeSpan(path: string): string {
  const fence = '`'.repeat(Math.max(0, ...(path.match(BACKTICKS) ?? []).map((run) => run.length)) + 1)
  const padding = path.startsWith('`') || path.endsWith('`') ? ' ' : ''
  return `${fence}${padding}${escapePipes(path)}${padding}${fence}`
}

/**
 * Escapes every pipe of a cell's text, doubling the backslashes right before one first so that they do not escape the escape.
 *
 * @param text - The cell's text.
 * @returns The text a table cell holds whole.
 */
function escapePipes(text: string): string {
  let escaped = ''
  let backslashes = ''
  for (const character of text) {
    if (character === '\\') {
      backslashes += character
    } else {
      escaped += character === '|' ? `${backslashes}${backslashes}\\|` : `${backslashes}${character}`
      backslashes = ''
    }
  }
  return `${escaped}${backslashes}`
}

/**
 * Measures how wide a column has to be to hold its heading and every cell.
 *
 * @param rows - Every row the table will render.
 * @param key - The column to measure.
 * @returns The column's width.
 */
function widthOf(rows: readonly Row[], key: (typeof ORDER)[number]): number {
  return Math.max(HEADINGS[key].length, ...rows.map((row) => row[key].length))
}

/**
 * Renders one row of the Markdown table, left-aligning the path and right-aligning every percentage.
 *
 * @param row - The row's cells.
 * @param widths - Each column's width.
 * @returns The rendered row.
 */
function line(row: Row, widths: Record<(typeof ORDER)[number], number>): string {
  return `| ${ORDER.map((key) => (key === 'file' ? row[key].padEnd(widths[key]) : row[key].padStart(widths[key]))).join(' | ')} |`
}

/**
 * Renders a metric to two decimal places.
 *
 * @param metric - The metric's totals.
 * @returns The percentage as text.
 */
function percent(metric: Metric): string {
  return percentOf(metric).toFixed(2)
}

/**
 * Reports which declared thresholds a report falls short of.
 *
 * The comparison is against the project as a whole, which is what a Jest `global`
 * threshold meant.
 *
 * @param files - The merged files.
 * @param thresholds - The percentages the project requires.
 * @returns One message per threshold missed, empty when all are met.
 * @example Judging the merged report against a project's thresholds
 * ```ts
 * const measured = [...mergeLcov(reports).values()]
 * findThresholdShortfalls(measured, { lines: 99, branches: 96, functions: 97 })
 * // => ['80.00% line coverage does not meet threshold of 99%', '50.00% branch coverage does not meet threshold of 96%']
 * findThresholdShortfalls(measured, undefined) // => [], nothing declared means nothing to miss
 * ```
 */
export function findThresholdShortfalls(files: readonly FileCoverage[], thresholds: CoverageThresholds | undefined): string[] {
  const overall = overallTotals(files)
  const declared = [
    { name: 'line', actual: overall.lines, required: thresholds?.lines },
    { name: 'branch', actual: overall.branches, required: thresholds?.branches },
    { name: 'function', actual: overall.functions, required: thresholds?.functions },
  ]

  return declared
    .filter((entry) => entry.required !== undefined && percentOf(entry.actual) < entry.required)
    .map((entry) => `${percentOf(entry.actual).toFixed(2)}% ${entry.name} coverage does not meet threshold of ${entry.required}%`)
}
