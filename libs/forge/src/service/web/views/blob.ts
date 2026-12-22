import type { Heat } from '../changes'
import type { TreeEntry } from '../git'
import { escapeHtml } from '../html'
import { icon } from '../icons'
import { kindOf } from '../roles'
import { addressOf, heatMark, note, sizeOf } from './parts'

/** How a file is shown: its text, rendered Markdown, a picture, or a line that says why it is not shown. */
export type BlobFace = 'source' | 'rendered' | 'picture' | 'binary' | 'large'

/** A file's page. */
export interface BlobView {
  /** The repository's path below the origin. */
  readonly base: string
  /** The revision as the address wrote it. */
  readonly revision: string
  /** The file's segments. */
  readonly path: readonly string[]
  /** The file's entry in its directory. */
  readonly entry: TreeEntry
  /** How the file is shown. */
  readonly face: BlobFace
  /** The file's lines as HTML, for the source face; the first 10,000 of them. */
  readonly lines: readonly string[]
  /** Whether the file holds more lines than are shown. */
  readonly more: boolean
  /** The rendered Markdown, for the rendered face. */
  readonly rendered: string
  /** A line above what is shown, already escaped, or `null`. */
  readonly line: string | null
  /** Whether the file is Markdown, which has two faces. */
  readonly markdown: boolean
  /** How strongly the latest changeset touched the file. */
  readonly heat: Heat
}

/** The most lines of a file a page shows. */
export const PAGE_SHOWN_LINES = 10000

/**
 * Writes a file's lines with their numbers: the numbers in a column of their own that a selection leaves out, each line an element a
 * number links to.
 *
 * @param lines - The lines, already HTML.
 * @returns The two columns.
 *
 * @example One highlighted line
 * ```typescript
 * numbered(['<span class="k">const</span> a = 1'])
 * ```
 */
export function numbered(lines: readonly string[]): string {
  const numbers = lines.map((_, index) => `<a href="#L${index + 1}">${index + 1}</a>`)
  const code = lines.map((line, index) => `<span class="l" id="L${index + 1}">${line}\n</span>`)
  return `<div class="blob"><pre class="lines" aria-hidden="true">${numbers.join('')}</pre><pre class="code"><code>${code.join('')}</code></pre></div>`
}

/**
 * Writes a file's page: a head that says what the file is, how large, and whether the latest changeset touched it, with the way to its
 * raw bytes and, for Markdown, to its other face; then the file as text with line numbers, as rendered Markdown, as a picture, or as one
 * line that says why it is not shown.
 *
 * @param view - The file and how it is shown.
 * @returns The panel.
 *
 * @example A source file
 * ```typescript
 * blobView({ base: '/acme/widgets', revision: 'main', path: ['src', 'index.ts'], entry, face: 'source', lines, more: false, rendered: '', line: null, markdown: false, heat: 'none' })
 * ```
 */
export function blobView(view: BlobView): string {
  const raw = addressOf(view.base, 'raw', view.revision, view.path)
  const page = addressOf(view.base, 'blob', view.revision, view.path)
  const size = view.entry.size ?? 0
  const kind = view.entry.mode === '120000' ? 'Symbolic link' : kindOf(view.entry.name)
  const faces = view.markdown
    ? `<span class="faces"><a href="${page}?face=rendered"${view.face === 'rendered' ? ' aria-current="true"' : ''}>Rendered</a><a href="${page}?face=source"${view.face === 'source' ? ' aria-current="true"' : ''}>Source</a></span>`
    : ''
  const said = [
    kind,
    sizeOf(size),
    view.face === 'source' ? `${view.lines.length}${view.more ? '+' : ''} ${view.lines.length === 1 ? 'line' : 'lines'}` : '',
  ].filter((part) => part !== '')
  const body =
    view.face === 'source'
      ? `${view.more ? note(`This file holds more lines than the 10,000 shown. <a href="${raw}">Its raw bytes</a> hold all of them.`) : ''}${numbered(view.lines)}`
      : view.face === 'rendered'
        ? `<div class="body prose">${view.rendered}</div>`
        : view.face === 'picture'
          ? `<img class="shown" src="${raw}" alt="${escapeHtml(view.entry.name)}">`
          : `<div class="body">${note(`This file is ${view.face === 'binary' ? 'binary' : 'too large to show'} (${sizeOf(size)}). <a href="${raw}">Download it</a>.`)}</div>`
  return [
    `<section class="panel"><div class="head"><span>${said.map((part) => escapeHtml(part)).join(' · ')}</span>${heatMark(view.heat)}`,
    `<span class="end">${faces}<a href="${raw}">${icon('download')} Raw</a></span></div>`,
    view.line === null ? '' : `<div class="body">${note(view.line)}</div>`,
    `${body}</section>`,
  ].join('')
}
