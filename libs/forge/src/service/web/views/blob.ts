import type { TreeEntry } from '../git'
import { escapeHtml } from '../html'
import { addressOf, note } from './parts'
import { trail } from './tree'

/** What a file's page shows. */
export interface BlobView {
  /** The repository's path below the origin. */
  readonly base: string
  /** The revision as the address wrote it. */
  readonly revision: string
  /** The file's segments. */
  readonly path: readonly string[]
  /** The file's entry in its directory. */
  readonly entry: TreeEntry
  /** The file's text, or `null` for a file that is not shown. */
  readonly text: string | null
  /** For a file that is not shown, whether it is binary; otherwise it is too large. */
  readonly binary: boolean
}

/**
 * Writes a file's text with a number and an anchor `L<n>` per line, the numbers beside the text so that copying the text copies no number.
 *
 * @param text - The file's text.
 * @returns The numbers and the text.
 */
function numbered(text: string): string {
  const lines = text.split(/\r?\n/)
  // how: a file that ends with a line feed has no line after it
  const count = lines.length - (text.endsWith('\n') && lines.length > 1 ? 1 : 0)
  const numbers = lines.slice(0, count).map((_, index) => `<a id="L${index + 1}" href="#L${index + 1}">${index + 1}</a>`)
  return `<div class="blob"><pre class="lines">${numbers.join('\n')}</pre><pre class="code">${escapeHtml(text)}</pre></div>`
}

/**
 * Writes a file at a revision: where it is, its size and the link to its bytes, then its text with line numbers, or the line that says
 * it is binary or too large to show. A symbolic link is shown as the text of its target and never followed.
 *
 * @param view - The file and what is shown of it.
 * @returns The page's HTML.
 *
 * @example A file too large to show
 * ```typescript
 * blobView({ base: '/acme/widgets', revision: 'main', path: ['big.csv'], entry, text: null, binary: false })
 * ```
 */
export function blobView(view: BlobView): string {
  const raw = `<a href="${addressOf(view.base, 'raw', view.revision, view.path)}">Raw</a>`
  const size = `${view.entry.size ?? 0} bytes`
  const body =
    view.text === null
      ? note(`This file is ${view.binary ? 'binary' : 'too large to show'} (${size}). ${raw}`)
      : `${note(`${view.entry.mode === '120000' ? 'Symbolic link to the path below, ' : ''}${size} · ${raw}`)}${numbered(view.text)}`
  return `${trail(view.base, view.revision, view.path)}\n${body}`
}
