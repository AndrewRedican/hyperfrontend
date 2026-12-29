import type { DiffLine, FileChange, FileDiff, Tree } from './types'

import { from as arrayFrom } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { createScopedLogger } from '../core/logger'

const diffLogger = /*#__PURE__*/ createScopedLogger('project-scope:vfs:diff')

/**
 * Single LCS-backtrack operation produced while diffing two arrays of lines.
 * Used as the intermediate representation before being filtered into a {@link DiffLine}.
 */
type LcsOperation = {
  /** Operation type: same, add, or remove */
  type: 'same' | 'add' | 'remove'
  /** Index in the old lines array */
  oldIdx: number
  /** Index in the new lines array */
  newIdx: number
  /** Line content, with its line ending */
  content: string
}

/**
 * Options for diff generation.
 */
export interface DiffOptions {
  /**
   * Number of context lines around changes.
   *
   * @default 3
   */
  contextLines?: number
}

const DEFAULT_CONTEXT_LINES = 3

/**
 * Compute the Longest Common Subsequence (LCS) table for two arrays of lines.
 * Uses dynamic programming for O(n*m) time complexity.
 *
 * @param oldLines - Lines from the original file version
 * @param newLines - Lines from the new file version
 * @returns Two-dimensional LCS table for backtracking
 */
function computeLcsTable(oldLines: string[], newLines: string[]): number[][] {
  const m = oldLines.length
  const n = newLines.length
  const table: number[][] = arrayFrom({ length: m + 1 }, () => Array<number>(n + 1).fill(0))

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (oldLines[i - 1] === newLines[j - 1]) {
        table[i][j] = table[i - 1][j - 1] + 1
      } else {
        table[i][j] = max(table[i - 1][j], table[i][j - 1])
      }
    }
  }

  return table
}

/**
 * Backtrack through LCS table to produce diff operations.
 *
 * @param table - Two-dimensional LCS table from computeLcsTable
 * @param oldLines - Lines from the original file version
 * @param newLines - Lines from the new file version
 * @returns Array of diff operations (unfiltered, includes all lines)
 */
function backtrackLcs(table: number[][], oldLines: string[], newLines: string[]): LcsOperation[] {
  const result: LcsOperation[] = []
  let i = oldLines.length
  let j = newLines.length

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && oldLines[i - 1] === newLines[j - 1]) {
      result.unshift({ type: 'same', oldIdx: i - 1, newIdx: j - 1, content: oldLines[i - 1] })
      i--
      j--
    } else if (j > 0 && (i === 0 || table[i][j - 1] >= table[i - 1][j])) {
      result.unshift({ type: 'add', oldIdx: i - 1, newIdx: j - 1, content: newLines[j - 1] })
      j--
    } else {
      result.unshift({ type: 'remove', oldIdx: i - 1, newIdx: -1, content: oldLines[i - 1] })
      i--
    }
  }

  return result
}

/**
 * Convert raw diff operations to DiffLine array with context filtering.
 *
 * @param operations - Raw diff operations
 * @param contextLines - Number of context lines to include
 * @returns Filtered DiffLine array
 */
function operationsToDiffLines(operations: LcsOperation[], contextLines: number): DiffLine[] {
  const include = new Array<boolean>(operations.length).fill(false)

  for (let i = 0; i < operations.length; i++) {
    if (operations[i].type !== 'same') {
      for (let j = max(0, i - contextLines); j <= min(operations.length - 1, i + contextLines); j++) {
        include[j] = true
      }
    }
  }

  const lines: DiffLine[] = []
  let oldLineNum = 1
  let newLineNum = 1

  for (let i = 0; i < operations.length; i++) {
    const op = operations[i]

    if (include[i]) {
      if (op.type === 'same') {
        lines.push(toDiffLine('context', oldLineNum, op.content))
        oldLineNum++
        newLineNum++
      } else if (op.type === 'remove') {
        lines.push(toDiffLine('remove', oldLineNum, op.content))
        oldLineNum++
      } else {
        lines.push(toDiffLine('add', newLineNum, op.content))
        newLineNum++
      }
    } else {
      if (op.type === 'same') {
        oldLineNum++
        newLineNum++
      } else if (op.type === 'remove') {
        /* istanbul ignore next -- unreachable: remove operations always have include=true */
        oldLineNum++
      } else {
        /* istanbul ignore next -- unreachable: add operations always have include=true */
        newLineNum++
      }
    }
  }

  return lines
}

/**
 * Split buffer content into lines, each keeping its line ending.
 *
 * Keeping the ending means a trailing newline ends the last line rather than starting an empty one,
 * and a last line that gains or loses its newline compares as changed.
 *
 * @param content - File content as Buffer, or undefined for empty
 * @returns The lines, each with its line ending, the last one without when the file has none
 */
function bufferToLines(content: Buffer | undefined): string[] {
  if (!content) return []
  const text = content.toString('utf-8')
  const lines: string[] = []
  let start = 0
  for (let end = text.indexOf('\n'); end !== -1; end = text.indexOf('\n', start)) {
    lines.push(text.slice(start, end + 1))
    start = end + 1
  }
  if (start < text.length) lines.push(text.slice(start))
  return lines
}

/**
 * Build a diff line from a line that still carries its line ending.
 *
 * @param type - The kind of diff line
 * @param line - Its line number
 * @param raw - The line with its line ending
 * @returns The diff line, its content without the newline
 */
function toDiffLine(type: DiffLine['type'], line: number, raw: string): DiffLine {
  // why: only the newline goes; a carriage return before it is part of the line, as a unified diff of a CRLF file prints it, so the diff still applies.
  if (raw.endsWith('\n')) return { type, line, content: raw.slice(0, -1) }
  return { type, line, content: raw, missingNewline: true }
}

/**
 * Generate a diff for a single file change.
 *
 * @example Generating a diff for a file change
 * ```typescript
 * const change: FileChange = {
 *   path: 'src/app.ts',
 *   type: 'UPDATE',
 *   originalContent: Buffer.from('const x = 1;\n'),
 *   content: Buffer.from('const x = 2;\n'),
 * }
 * const diff = generateDiff(change)
 * // { path: 'src/app.ts', additions: 1, deletions: 1, lines: [...] }
 * ```
 *
 * @param change - File change to diff
 * @param options - Configuration for diff generation including context lines
 * @returns FileDiff object
 */
export function generateDiff(change: FileChange, options: DiffOptions = {}): FileDiff {
  const contextLines = options.contextLines ?? DEFAULT_CONTEXT_LINES
  diffLogger.debug('generateDiff', { path: change.path, type: change.type, contextLines })

  const oldLines = bufferToLines(change.originalContent)
  const newLines = bufferToLines(change.content)

  if (change.type === 'CREATE') {
    const lines = newLines.map((raw, idx) => toDiffLine('add', idx + 1, raw))
    return { path: change.path, lines, additions: lines.length, deletions: 0, type: 'CREATE' }
  }

  if (change.type === 'DELETE') {
    const lines = oldLines.map((raw, idx) => toDiffLine('remove', idx + 1, raw))
    return { path: change.path, lines, additions: 0, deletions: lines.length, type: 'DELETE' }
  }

  const table = computeLcsTable(oldLines, newLines)
  const operations = backtrackLcs(table, oldLines, newLines)
  const lines = operationsToDiffLines(operations, contextLines)

  const additions = lines.filter((l) => l.type === 'add').length
  const deletions = lines.filter((l) => l.type === 'remove').length

  return {
    path: change.path,
    lines,
    additions,
    deletions,
    type: 'UPDATE',
  }
}

/**
 * One run of contiguous diff lines, as a unified diff prints it under a single header.
 */
type Hunk = {
  /** First line of the run in the original */
  oldStart: number
  /** First line of the run in the new file */
  newStart: number
  /** Lines of the original the run spans */
  oldCount: number
  /** Lines of the new file the run spans */
  newCount: number
  /** Line of the original that would continue the run */
  nextOld: number
  /** Line of the new file that would continue the run */
  nextNew: number
  /** The run's lines, prefixed */
  body: string[]
}

/**
 * Print a hunk under its header.
 *
 * @param hunk - The run of lines to print
 * @returns The header followed by the run's lines
 */
function hunkLines(hunk: Hunk): string[] {
  // why: a side the hunk spans no line of is numbered from the line before it, so a file created from nothing reads -0,0.
  const oldStart = hunk.oldCount === 0 ? hunk.oldStart - 1 : hunk.oldStart
  const newStart = hunk.newCount === 0 ? hunk.newStart - 1 : hunk.newStart
  return [`@@ -${oldStart},${hunk.oldCount} +${newStart},${hunk.newCount} @@`, ...hunk.body]
}

/**
 * Format a FileDiff as a unified diff string.
 *
 * @example Formatting a unified diff
 * ```typescript
 * const formatted = formatUnifiedDiff(diff)
 * console.log(formatted)
 * // --- a/src/app.ts
 * // +++ b/src/app.ts
 * // @@ -1,3 +1,3 @@
 * //  const x = 1;
 * // -const y = 2;
 * // +const y = 3;
 * //  const z = 4;
 * ```
 *
 * @param diff - FileDiff to format
 * @returns Unified diff string
 */
export function formatUnifiedDiff(diff: FileDiff): string {
  const lines: string[] = []

  lines.push(diff.type === 'CREATE' ? '--- /dev/null' : `--- a/${diff.path}`)
  lines.push(diff.type === 'DELETE' ? '+++ /dev/null' : `+++ b/${diff.path}`)

  if (diff.lines.length === 0) {
    return lines.join('\n')
  }

  let hunk: Hunk | undefined
  // why: a context line records only its line in the original; the lines added so far, less those removed, give its line in the new file, since every change is kept.
  let delta = 0

  for (const line of diff.lines) {
    const oldLine = line.type === 'add' ? line.line - delta : line.line
    const newLine = line.type === 'add' ? line.line : line.line + delta

    if (hunk === undefined || oldLine !== hunk.nextOld || newLine !== hunk.nextNew) {
      if (hunk !== undefined) lines.push(...hunkLines(hunk))
      hunk = { oldStart: oldLine, newStart: newLine, oldCount: 0, newCount: 0, nextOld: oldLine, nextNew: newLine, body: [] }
    }

    const prefix = line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' '
    hunk.body.push(`${prefix}${line.content}`)
    if (line.missingNewline) hunk.body.push('\\ No newline at end of file')

    if (line.type !== 'add') {
      hunk.oldCount++
      hunk.nextOld++
    }
    if (line.type !== 'remove') {
      hunk.newCount++
      hunk.nextNew++
    }
    if (line.type === 'add') delta++
    if (line.type === 'remove') delta--
  }

  /* istanbul ignore else -- a diff with lines always opens a hunk */
  if (hunk !== undefined) lines.push(...hunkLines(hunk))

  return lines.join('\n')
}

/**
 * Generate diffs for all changes in a tree.
 *
 * @example Generating diffs for all changes
 * ```typescript
 * const tree = createTree('/workspace')
 * tree.write('new.txt', 'hello')
 * tree.delete('old.txt')
 *
 * const diffs = generateAllDiffs(tree)
 * for (const diff of diffs) {
 *   console.log(formatUnifiedDiff(diff))
 * }
 * ```
 *
 * @param tree - Tree to generate diffs for
 * @param options - Diff options
 * @returns Array of FileDiff objects
 */
export function generateAllDiffs(tree: Tree, options: DiffOptions = {}): FileDiff[] {
  const changes = tree.listChanges()
  diffLogger.debug('generateAllDiffs', { changeCount: changes.length })
  return changes.map((change) => generateDiff(change, options))
}
