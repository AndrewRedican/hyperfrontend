import { escapeHtml } from '../html'
import { note } from './parts'

/** A directory's README as its page shows it. */
export interface ReadmeView {
  /** The file's name. */
  readonly name: string
  /** The line above it, already escaped, or `null` for none. */
  readonly line: string | null
  /** What is shown below the line, already HTML; the empty text for nothing. */
  readonly body: string
}

/**
 * Writes a README as preformatted text.
 *
 * @param text - The file's text.
 * @returns The escaped text in a `pre`.
 *
 * @example A plain README
 * ```typescript
 * readmeText('Widgets <2>') // => '<pre>Widgets &lt;2&gt;</pre>'
 * ```
 */
export function readmeText(text: string): string {
  return `<pre>${escapeHtml(text)}</pre>`
}

/**
 * Writes the README below a directory's listing: its name, the line that says how it is shown when there is one, and the README.
 *
 * @param view - The name, the line and the body; `null` for a directory without a README.
 * @returns The section's HTML, or the empty text.
 *
 * @example A README the renderer gave up on
 * ```typescript
 * readmeView({ name: 'README.md', line: 'This README could not be rendered, so it is shown as text.', body: readmeText(source) })
 * ```
 */
export function readmeView(view: ReadmeView | null): string {
  if (view === null) return ''
  return `<section class="readme"><h2>${escapeHtml(view.name)}</h2>${view.line === null ? '' : note(view.line)}${view.body}</section>`
}
