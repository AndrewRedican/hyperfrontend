import type { DiffText } from '../git'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { escapeHtml } from '../html'
import { countsOf, note } from './parts'

/** One file's part of a diff. */
interface FilePart {
  /** The file's path as the diff names it. */
  readonly path: string
  /** The part's lines as HTML. */
  readonly lines: string[]
  /** Whether the part's first hunk has begun: before it the lines are Git's header, after it they are the file's. */
  hunks: boolean
  /** The lines added. */
  added: number
  /** The lines removed. */
  removed: number
}

/** The most lines of a diff a page shows. */
export const DIFF_SHOWN_LINES = 10000

// note: How many files of a diff are open when the page loads, and the longest part that is.
const OPEN_FILES = 25
const OPEN_LINES = 400

/**
 * Reads the path a diff's first line of a file names: both sides name the same path, so it is the first half of what follows the prefix.
 *
 * @param line - A line that starts `diff --git a/`.
 * @returns Where the file lies below the repository's root.
 */
function pathOf(line: string): string {
  const rest = line.slice('diff --git a/'.length)
  return rest.slice(0, (rest.length - 3) / 2)
}

// note: The header lines that repeat what the section's own heading says: which file, and the two sides' names.
const REPEATED = /*#__PURE__*/ freeze(['diff --git ', 'index ', '--- ', '+++ '])

/**
 * Says how a line of a file's part is marked, or `null` for a header line that only repeats the heading.
 *
 * @param part - The part the line belongs to.
 * @param line - One line of the diff's text.
 * @returns `hunk`, `meta`, `add`, `del`, the empty text for a line that did not change, or `null`.
 */
function kindOf(part: FilePart, line: string): string | null {
  if (line.startsWith('@@')) {
    part.hunks = true
    return 'hunk'
  }
  if (!part.hunks) return REPEATED.some((start) => line.startsWith(start)) ? null : 'meta'
  if (line.startsWith('+')) return 'add'
  if (line.startsWith('-')) return 'del'
  return line.startsWith('\\') ? 'meta' : ''
}

/**
 * Writes a diff as one section per file that opens and closes: its path, how many lines it added and removed, and its lines, each marked
 * by its first character as well as by colour. Git's header lines that repeat the path are left out; the ones that say more (a new file,
 * a changed mode, a binary file) stay. The first files are open; a long part and the files after the twenty-fifth are closed until asked
 * for. Past 10,000 lines the rest is left out and a line says so.
 *
 * @param diff - The diff as `diff-tree` wrote it.
 * @returns The sections.
 *
 * @example One file with one line changed
 * ```typescript
 * diffView({ text: 'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old\n+new\n', cut: false })
 * ```
 */
export function diffView(diff: DiffText): string {
  const all = diff.text.split(/\r?\n/)
  // why: a diff ends with a line feed, and what follows the last one is no line: read as one it would be written as an empty line of the last file and counted against both bounds
  if (all[all.length - 1] === '') all.pop()
  const parts: FilePart[] = []
  for (const line of all.slice(0, DIFF_SHOWN_LINES)) {
    if (line.startsWith('diff --git ')) parts.push({ path: pathOf(line), lines: [], hunks: false, added: 0, removed: 0 })
    const part = parts[parts.length - 1]
    if (part === undefined) continue
    const kind = kindOf(part, line)
    if (kind === null) continue
    if (kind === 'add') part.added += 1
    if (kind === 'del') part.removed += 1
    part.lines.push(kind === '' ? `<span>${escapeHtml(line)}</span>` : `<span class="${kind}">${escapeHtml(line)}</span>`)
  }
  const files = parts.map(
    (part, index) =>
      `<details class="diff-file"${index < OPEN_FILES && part.lines.length <= OPEN_LINES ? ' open' : ''}><summary><span>${escapeHtml(part.path)}</span><span class="counts">${countsOf(part.added, part.removed)}</span></summary><pre class="diff">${part.lines.join('')}</pre></details>`
  )
  const cut = diff.cut || all.length > DIFF_SHOWN_LINES
  return `${parts.length === 0 ? note('Nothing changed.') : files.join('')}${cut ? note('This diff is longer than what is shown: 10,000 lines or 1,048,576 bytes.') : ''}`
}
