import { escapeHtml } from '../html'
import { icon } from '../icons'
import { note } from './parts'

/** A README as a page shows it below a listing. */
export interface ReadmeView {
  /** The file's name. */
  readonly name: string
  /** The line above it, already escaped, or `null` for none. */
  readonly line: string | null
  /** What is shown below the line, already HTML; the empty text for nothing. */
  readonly body: string
}

/**
 * Writes a README that is shown as text.
 *
 * @param text - The file's text.
 * @returns The text, preformatted.
 *
 * @example A README that is plain text
 * ```typescript
 * readmeText('Widgets\n=======\n') // => '<pre>Widgets\n=======\n</pre>'
 * ```
 */
export function readmeText(text: string): string {
  return `<pre>${escapeHtml(text)}</pre>`
}

/**
 * Writes a directory's README as a panel under its name.
 *
 * @param view - The README, or `null` for a directory without one.
 * @returns The panel, or the empty text.
 *
 * @example A rendered README
 * ```typescript
 * readmeView({ name: 'README.md', line: null, body: '<h1>Widgets</h1>' })
 * ```
 */
export function readmeView(view: ReadmeView | null): string {
  if (view === null) return ''
  return `<section class="panel readme"><div class="head"><span>${icon('prose')} ${escapeHtml(view.name)}</span></div><div class="body prose">${view.line === null ? '' : note(view.line)}${view.body}</div></section>`
}
