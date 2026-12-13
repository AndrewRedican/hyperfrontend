import type { DiffText } from '../git'
import { escapeHtml } from '../html'
import { note } from './parts'

/**
 * Tells the class of one line of a diff by how it starts.
 *
 * @param line - A line as `diff-tree` wrote it.
 * @returns `meta` for a file's header, `hunk` for a hunk's, `add` and `del` for a changed line, and `null` for context.
 */
function classOf(line: string): string | null {
  if (/^(?:diff |index |--- |\+\+\+ |new file|deleted file|old mode|new mode|similarity|rename |Binary files)/.test(line)) return 'meta'
  if (line.startsWith('@@')) return 'hunk'
  if (line.startsWith('+')) return 'add'
  return line.startsWith('-') ? 'del' : null
}

/**
 * Writes a diff as preformatted text, each line of a kind in an element of its class, and a line that says so when the diff was cut at
 * its bound.
 *
 * @param diff - The diff as Git wrote it.
 * @returns The diff's HTML.
 *
 * @example A diff of one added line
 * ```typescript
 * diffView({ text: '@@ -0,0 +1 @@\n+hello\n', cut: false })
 * // => '<pre class="diff"><span class="hunk">@@ -0,0 +1 @@</span>\n<span class="add">+hello</span>\n</pre>'
 * ```
 */
export function diffView(diff: DiffText): string {
  const lines = diff.text.split(/\r?\n/).map((line) => {
    const kind = classOf(line)
    return kind === null ? escapeHtml(line) : `<span class="${kind}">${escapeHtml(line)}</span>`
  })
  return `${diff.cut ? note('This diff is longer than the 1,048,576 bytes shown.') : ''}<pre class="diff">${lines.join('\n')}</pre>`
}
